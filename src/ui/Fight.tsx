import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { Roller } from '../App'
import { compute, type Computed } from '../engine/compute'
import { roll } from '../engine/dice'
import { settingsOf, viewFor } from '../engine/settings'
import { usedBetween } from '../engine/turns'
import type { Character } from '../engine/types'
import { campaignOf, registryFor, type Campaign } from '../online/campaigns'
import { change, charsHere, localOf } from '../online/casts'
import { entryName, entryOf, fightAt, fightIn, isFoe, type Fight, type FightEntry } from '../online/fights'
import { addCreatures, beginOrder, editEntry, endFight, joinFight, leaveFight, nextTurn, orderFight, startFight, takeTurn, undoTurn } from '../online/party'
import { may, stashOf, storageData } from '../online/stash'
import { useOwnCampaigns } from '../online/view'
import { ask } from './Ask'
import { slotLeft, spendSlot } from '../engine/actions'
import { d20Test, K } from './rolls'
import { useTask } from './useTask'

const isMine = (c: Campaign, e: FightEntry) => !!e.character && c.members.some((m) => m.mine && m.character === e.character)
const compOf = (char: Character): Computed => { const reg = registryFor(char.id); return compute(char, viewFor(reg, settingsOf(char, reg))) }
const charOf = (e: FightEntry) => { const id = e.character && localOf(e.character); return id ? charsHere().find((x) => x.id === id) : undefined }
const list = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '')
const signed = (n: number) => (n < 0 ? `${n}` : `+${n}`)

/** The fight a character here (by its id in this browser) is in. */
export function useFight(char: string) {
  const s = useOwnCampaigns(), c = campaignOf(char, s), online = s.ids[char]
  return { campaign: c?.fights ? c : undefined, online, ...entryOf(c, online) }
}

/** Turn-based mode on or off, for the sheet's own buttons. In a campaign it's with the others, unless there's no connection. */
export function useTurnMode(char: Character, update: (fn: (c: Character) => Character) => void) {
  const { campaign, online, e } = useFight(char.id), t = useTask()
  const alone = (on: boolean) => update((c) => (on ? { ...c, turnUsed: {}, turnBased: true } : { ...c, turnBased: undefined, turnUsed: {} }))
  const toggle = () => {
    if (e) return void t.run(() => leaveFight(e.id))
    if (char.turnBased || !campaign || !online) return alone(!char.turnBased)
    void t.run(async () => { try { await joinFight(online) } catch (x) { if (navigator.onLine) throw x; alone(true) } })
  }
  return { toggle, busy: t.busy, error: t.error, locked: !!e?.locked }
}

/** Roll initiative for someone and send it: a player's own character with everything on its sheet, others by their bonus. */
export async function rollInitiative(c: Campaign, e: FightEntry, roller: Roller) {
  const char = charOf(e), comp = char && compOf(char), bonus = c.members.find((m) => m.character === e.character)?.card?.init ?? 0
  const test = comp ? d20Test(comp, roller.mode, comp.stat('initiative'), K.initiative) : { expr: `1d20${signed(bonus)}`, suffix: '' }
  const r = roll(test.expr, `${comp ? '' : `${entryName(c, e)}: `}Initiative${test.suffix}`)
  roller.push(r)
  await editEntry(e.id, { init: r.total })
}

/** Step into the order again. In an enemy's turn that takes a Reaction. */
async function stepIn(c: Campaign, f: Fight, e: FightEntry) {
  const enemies = fightAt(f).at === 'acting' ? fightAt(f).who.filter(isFoe) : [], char = charOf(e)
  if (enemies.length && e.character) {
    const left = !char || slotLeft(char, compOf(char), 'reaction')
    if (!await ask({ title: 'Use your Reaction?', yes: 'Step in', body: <p>It's {list(enemies.map((x) => entryName(c, x)))}'s turn, so stepping in now takes a Reaction.{!left && ' Yours is already used.'}</p> })) return
    if (char) change(char.id, (x) => spendSlot(x, compOf(x), 'reaction'))
  }
  await takeTurn(e.id, 'in')
}

/** What a player can do with one character's turn. */
export function TurnButtons({ campaign: c, fight: f, entry: e, roller, name }: { campaign: Campaign; fight: Fight; entry: FightEntry; roller?: Roller; /** said on the buttons when there are more */ name?: string }) {
  const t = useTask(), who = name ? ` (${name})` : '', go = (fn: () => Promise<unknown>) => void t.run(fn)
  return <span className="rest-acts">
    {e.init === null && roller && <button className="on" disabled={t.busy} onClick={() => go(() => rollInitiative(c, e, roller))}>Roll initiative{who}</button>}
    {e.init === null && roller && <NumBox label={`Initiative${who}`} placeholder="or type it" value={null} set={(init) => void t.run(() => editEntry(e.id, { init }))} />}
    {e.state === 'acting' && <button className={e.init === null && !f.ordered ? '' : 'on'} disabled={t.busy} onClick={() => go(() => takeTurn(e.id, 'end'))}>End turn{who}</button>}
    {e.state === 'acting' && f.ordered && <button disabled={t.busy} onClick={() => go(() => takeTurn(e.id, 'hold'))}>Hold{who}</button>}
    {e.state === 'holding' && <button className="on" disabled={t.busy} onClick={() => go(() => stepIn(c, f, e))}>Take your turn{who}</button>}
    {e.state === 'holding' && <button disabled={t.busy} onClick={() => go(() => takeTurn(e.id, 'end'))}>Let it go{who}</button>}
    {e.undo && e.state !== 'acting' && <button disabled={t.busy} onClick={() => go(() => takeTurn(e.id, 'undo'))}>{e.state === 'holding' ? 'Undo hold' : 'Undo end turn'}{who}</button>}
    {t.error && <span className="err small" role="alert">{t.error}</span>}
  </span>
}

/** Move the fight on, and back, for those who may. */
function MoveOn({ campaign: c, fight: f }: { campaign: Campaign; fight: Fight }) {
  const t = useTask(), { at, who } = fightAt(f), names = list(who.map((e) => entryName(c, e))), empty = !f.entries.some((e) => !e.hidden)
  const rolling = f.runs && !f.ordered && f.entries.some((e) => e.init !== null)
  const text = at === 'acting' ? (f.ordered ? `End ${names}'s turn${who.length > 1 ? 's' : ''}` : "End everyone's turn") : at === 'next' ? `Next: ${names}` : 'Next round'
  const shown = f.runs ? !empty : at !== 'acting' && at !== 'holding' && f.can && f.entries.some((e) => isMine(c, e))
  return <>
    {rolling && <button className="on" disabled={t.busy} onClick={() => void t.run(() => beginOrder(f.id))}>Start in initiative order</button>}
    {shown && <button className={f.runs && !rolling ? 'on' : ''} disabled={t.busy} onClick={() => void t.run(() => nextTurn(f))}>{text}</button>}
    {f.undo && <button disabled={t.busy} onClick={() => void t.run(() => undoTurn(f))}>Undo</button>}
    {t.error && <span className="err small" role="alert">{t.error}</span>}
  </>
}

const stateOf = (f: Fight, e: FightEntry) => (e.hidden ? 'hidden' : e.state === 'waiting' || (!f.ordered && e.state === 'acting') ? '' : e.state)
/** Before there's an order, everyone acts, so nobody stands out. */
const look = (f: Fight, e: FightEntry) => `${!f.ordered && e.state === 'acting' ? 'together' : e.state} ${e.hidden ? 'hidden-one' : ''}`
/** Beside the party: the round, the order and whose turn it is, with what this player can do. */
export function FightBar({ campaign: c, fight: f, roller, sheet }: { campaign: Campaign; fight: Fight; roller?: Roller; /** whose sheet is open */ sheet?: Character }) {
  const mine = f.entries.filter((e) => isMine(c, e)), { at, who } = fightAt(f), t = useTask(), group = c.time?.groups?.find((g) => g.id === f.group)
  const out = c.members.filter((m) => m.mine && (m.group ?? null) === f.group && !mine.some((e) => e.character === m.character))
  const waits = !f.runs && !(f.can && mine.length) && at !== 'acting'
  return (
    <section className={`card fight-bar ${who.some((e) => at === 'acting' && isMine(c, e)) ? 'my-turn' : ''}`} aria-label="Turn-based mode">
      {sheet && <Reports key={sheet.id} char={sheet} entry={f.entries.find((e) => localOf(e.character ?? '') === sheet.id)} />}
      <div className="fight-order"><strong>Round {f.round}</strong>{group && <small className="muted">{group.name}</small>}
        {f.entries.map((e) => <span key={e.id} className={`fight-chip ${look(f, e)} ${isFoe(e) ? 'foe' : ''}`} aria-current={e.state === 'acting' || undefined}>{e.init !== null && <small>{e.init}</small>}{entryName(c, e)}{e.state === 'holding' && <small>holding</small>}{e.hidden && <small>hidden</small>}</span>)}
      </div>
      <div className="rest-acts">
        {mine.map((e) => <TurnButtons key={e.id} campaign={c} fight={f} entry={e} roller={roller} name={mine.length > 1 ? entryName(c, e) : undefined} />)}
        <MoveOn campaign={c} fight={f} />
        {at === 'holding' && mine.some((e) => e.state === 'holding') && <span className="warn-text small">Everyone else is done.</span>}
        {waits && <span className="muted small">{at === 'holding' ? `Waiting for ${list(who.map((e) => entryName(c, e)))}` : `Waiting for ${c.dm}`}</span>}
        {out.map((m) => <button key={m.character} disabled={t.busy} onClick={() => void t.run(() => joinFight(m.character))}>Join turn-based mode{c.members.filter((x) => x.mine).length > 1 ? ` (${m.name})` : ''}</button>)}
        {mine.filter((e) => !e.locked).map((e) => <button key={e.id} disabled={t.busy} onClick={() => void t.run(() => leaveFight(e.id))}>Leave{mine.length > 1 ? ` (${entryName(c, e)})` : ''}</button>)}
        {t.error && <span className="err small" role="alert">{t.error}</span>}
      </div>
    </section>
  )
}
/** Tells the others once the character has used something in its turn, as the turn before can't be undone from then. */
function Reports({ char, entry: e }: { char: Character; entry?: FightEntry }) {
  const was = useRef(char)
  useEffect(() => {
    const a = was.current
    was.current = char
    if (e?.state === 'acting' && !e.used && a !== char && a.fight?.round === char.fight?.round && usedBetween(a, char)) void editEntry(e.id, { used: true }).catch(() => {})
  }, [char, e])
  return null
}

/** For the top of the campaign's pages: the fights this player is in, or all of them for the DM. */
export function FightBars({ campaign: c, roller }: { campaign: Campaign; roller: Roller }) {
  return <>{c.fights?.filter((f) => f.runs || c.members.some((m) => m.mine && (m.group ?? null) === f.group)).map((f) => <FightBar key={f.id} campaign={c} fight={f} roller={roller} />)}</>
}
/** For the top of a sheet. */
export function SheetFight({ campaign: c, char, character, roller }: { campaign: Campaign; char: Character; /** its online id */ character: string | undefined; roller: Roller }) {
  const m = c.members.find((x) => x.character === character), f = m && fightIn(c, m.group)
  return f ? <FightBar campaign={c} fight={f} roller={roller} sheet={char} /> : null
}

// ---------- the tracker ----------

export function NumBox({ value, set, label, placeholder, min }: { value: number | null | undefined; set: (n: number | null) => void; label: string; placeholder?: string; min?: number }) {
  const [text, setText] = useState<string>(), shown = text ?? (value ?? '').toString()
  const save = () => {
    if (text === undefined) return
    setText(undefined)
    const n = text.trim() === '' ? null : Math.round(+text)
    if (n !== (value ?? null) && (n === null || (Number.isFinite(n) && n >= (min ?? -100)))) set(n)
  }
  return <input className="num-box" type="number" min={min} aria-label={label} title={label} placeholder={placeholder} value={shown} onChange={(e) => setText(e.target.value)} onBlur={save}
    onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur() } }} />
}

/** The campaign's Combat part: the order, and for whoever runs it, everything about it. */
export function FightPage({ campaign: c, roller }: { campaign: Campaign; roller: Roller }) {
  const groups = c.time?.groups ?? [], mine = c.members.filter((m) => m.mine), own = !c.is_dm && mine.length && mine.every((m) => m.group) ? mine[0].group! : null
  const [picked, setPicked] = useState<string | null>(), group = groups.find((g) => g.id === (picked === undefined ? own : picked))?.id ?? null
  const f = fightIn(c, group), here = c.members.filter((m) => (m.group ?? null) === group), runs = c.is_dm || may(c, 'fights_run')
  return (
    <section className="card"><h2>Combat</h2>
      {groups.length > 0 && <div className="seg group-tabs" role="group" aria-label="Which group">{[{ id: null, name: 'Main party' }, ...groups].map((g) => <button key={g.id ?? ''} className={group === g.id ? 'on' : ''} aria-pressed={group === g.id} onClick={() => setPicked(g.id)}>{g.name}</button>)}</div>}
      {f ? <Tracker key={f.id} campaign={c} fight={f} roller={roller} /> : runs ? <StartFight key={group} campaign={c} group={group} /> : <Alone campaign={c} here={here.filter((m) => m.mine).map((m) => m.character)} group={group} />}
    </section>
  )
}
function Alone({ campaign: c, here, group }: { campaign: Campaign; here: string[]; group: string | null }) {
  const t = useTask()
  return <><p className="muted">Nobody is in turn-based mode.</p>
    {here.length > 0 && (group || may(c, 'turns_start')) && <button disabled={t.busy} onClick={() => void t.run(async () => { for (const id of here) await joinFight(id) })}>Start turn-based mode</button>}
    {t.error && <p className="err small" role="alert">{t.error}</p>}</>
}
function StartFight({ campaign: c, group }: { campaign: Campaign; group: string | null }) {
  const here = c.members.filter((m) => (m.group ?? null) === group), [out, setOut] = useState<string[]>([]), t = useTask()
  return <>
    <div className="cast-line"><span>Who is in it</span><div className="cast-kinds">{here.map((m) => { const on = !out.includes(m.character); return <button key={m.character} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setOut(on ? [...out, m.character] : out.filter((x) => x !== m.character))}>{m.name}</button> })}</div></div>
    <p><button className="on" disabled={t.busy} onClick={() => void t.run(() => startFight(c.id, group, here.map((m) => m.character).filter((x) => !out.includes(x))))}>Start combat</button></p>
    {t.error && <p className="err small" role="alert">{t.error}</p>}
  </>
}

function Tracker({ campaign: c, fight: f, roller }: { campaign: Campaign; fight: Fight; roller: Roller }) {
  const t = useTask(), [drag, setDrag] = useState<string>(), [over, setOver] = useState<string>(), ids = f.entries.map((e) => e.id)
  const out = c.members.filter((m) => (m.group ?? null) === f.group && !f.entries.some((e) => e.character === m.character))
  const own = stashOf(c).bases.filter((b) => storageData(b).sheet?.type === 'creature' && !c.fights?.some((x) => x.entries.some((e) => e.base === b.id)))
  const put = (id: string, at: number) => { const order = ids.filter((x) => x !== id); order.splice(at, 0, id); if (order.join() !== ids.join()) void t.run(() => orderFight(f.id, id, order)) }
  const end = async () => { if (await ask({ title: 'End combat?', yes: 'End combat', danger: true, body: <p>Everyone leaves turn-based mode, and the tracker is cleared.</p> })) void t.run(() => endFight(f.id)) }
  const edit = (e: FightEntry, set: Parameters<typeof editEntry>[1]) => void t.run(() => editEntry(e.id, set))
  return <>
    {!f.runs && f.entries.length > 0 && <table className="fight-table"><tbody>{f.entries.map((e) => <tr key={e.id} className={look(f, e)}><td>{e.init ?? '–'}</td><td>{entryName(c, e)}</td><td className="muted small">{stateOf(f, e)}</td></tr>)}</tbody></table>}
    {f.runs && <>
      {f.entries.length > 0 && <div className="fight-scroll"><table className="fight-table"><thead><tr><th /><th>Initiative</th><th>Name</th><th>Hit Points</th><th>AC</th><th /></tr></thead>
        <tbody>{f.entries.map((e, i) => {
          const name = entryName(c, e), card = c.members.find((m) => m.character === e.character)?.card
          return (
            <tr key={e.id} className={`${look(f, e)} ${over === e.id && drag !== e.id ? 'drop' : ''}`} onDragOver={(ev) => { if (drag) { ev.preventDefault(); setOver(e.id) } }} onDrop={(ev) => { ev.preventDefault(); if (drag) put(drag, i); setDrag(undefined); setOver(undefined) }}>
              <td className="fight-move"><span draggable className="fight-grip" title="Drag to reorder" onDragStart={(ev) => { ev.dataTransfer.setData('text/plain', e.id); ev.dataTransfer.effectAllowed = 'move'; setDrag(e.id) }} onDragEnd={() => { setDrag(undefined); setOver(undefined) }}>⠿</span>
                <button aria-label={`Move ${name} up`} disabled={t.busy || !i} onClick={() => put(e.id, i - 1)}>↑</button><button aria-label={`Move ${name} down`} disabled={t.busy || i === ids.length - 1} onClick={() => put(e.id, i + 1)}>↓</button></td>
              <td><NumBox label={`${name}'s initiative`} value={e.init} set={(init) => edit(e, { init })} />{e.init === null && <button disabled={t.busy} onClick={() => void t.run(() => rollInitiative(c, e, roller))}>Roll</button>}</td>
              <td><b>{name}</b> <small className="muted">{stateOf(f, e)}</small></td>
              <td>{e.character ? card && `${card.hp}/${card.max}` : <><NumBox label={`${name}'s Hit Points`} min={0} value={e.hp} set={(hp) => edit(e, { hp })} /> / <NumBox label={`${name}'s Hit Point maximum`} min={0} value={e.max} set={(max) => edit(e, { max })} /></>}</td>
              <td>{e.character ? card?.ac : <NumBox label={`${name}'s AC`} min={0} value={e.ac} set={(ac) => edit(e, { ac })} />}</td>
              <td className="fight-acts">
                {e.state === 'acting' && f.ordered && <><button disabled={t.busy} onClick={() => void t.run(() => takeTurn(e.id, 'end'))}>End turn</button><button disabled={t.busy} onClick={() => void t.run(() => takeTurn(e.id, 'hold'))}>Hold</button></>}
                {e.state === 'holding' && <><button disabled={t.busy} onClick={() => void t.run(() => takeTurn(e.id, 'in'))}>Step in</button><button disabled={t.busy} onClick={() => void t.run(() => takeTurn(e.id, 'end'))}>Let it go</button></>}
                {!e.character && e.state === 'acting' && f.ordered && <button className={e.used ? 'on' : ''} aria-pressed={!!e.used} disabled={t.busy} title="Once it has, the player before can't undo their turn" onClick={() => edit(e, { used: !e.used })}>Has acted</button>}
                {isFoe(e) && c.is_dm && <button className={e.hidden ? 'on' : ''} aria-pressed={!!e.hidden} disabled={t.busy} onClick={() => edit(e, { hidden: !e.hidden })}>{e.hidden ? 'Show' : 'Hide'}</button>}
                <button className="danger" disabled={t.busy} onClick={() => void t.run(() => leaveFight(e.id))}>{e.character ? 'Let out' : 'Remove'}</button></td>
            </tr>
          )
        })}</tbody></table></div>}
      {(out.length > 0 || own.length > 0) && <div className="rest-acts">{out.map((m) => <button key={m.character} disabled={t.busy} onClick={() => void t.run(() => startFight(c.id, f.group, [m.character]))}>Put {m.name} in</button>)}
        {own.map((b) => <button key={b.id} disabled={t.busy} onClick={() => void t.run(() => addCreatures(f.id, [{ base: b.id, init: roll('1d20').total + Math.floor(((storageData(b).sheet!.abilities?.dex ?? 10) - 10) / 2) }]))}>Put {b.name} in</button>)}</div>}
      <AddCreatures fight={f} dm={c.is_dm} />
      <p><button className="danger" disabled={t.busy} onClick={() => void end()}>End combat</button></p>
    </>}
    {t.error && <p className="err small" role="alert">{t.error}</p>}
  </>
}

const NEW = { name: '', count: '1', init: '', hp: '', ac: '', hidden: false }
/** Several of a kind share an initiative, and are numbered after those already there. */
export function creatures(v: typeof NEW, had: string[], d20 = () => roll('1d20').total) {
  const name = v.name.trim(), n = Math.min(30, Math.max(1, Math.floor(+v.count) || 1)), num = (s: string) => (s.trim() === '' || !Number.isFinite(+s) ? null : Math.round(+s)), init = num(v.init) ?? d20()
  const used = had.flatMap((h) => (h === name ? [0] : h.startsWith(`${name} `) && /^\d+$/.test(h.slice(name.length + 1)) ? [+h.slice(name.length + 1)] : [])), from = Math.max(0, ...used)
  return Array.from({ length: n }, (_, i) => ({ name: n > 1 || used.length ? `${name.slice(0, 55)} ${from + i + (used.length === 1 && used[0] === 0 ? 2 : 1)}` : name, init, hp: num(v.hp), ac: num(v.ac), hidden: v.hidden }))
}
function AddCreatures({ fight: f, dm }: { fight: Fight; dm: boolean }) {
  const [v, setV] = useState(NEW), t = useTask(), box = (k: 'count' | 'init' | 'hp' | 'ac', label: string, placeholder?: string) => <label>{label}<input type="number" min={k === 'init' ? undefined : k === 'count' ? 1 : 0} placeholder={placeholder} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
  return (
    <form className="fight-add" onSubmit={(e) => { e.preventDefault(); if (v.name.trim()) void t.run(() => addCreatures(f.id, creatures(v, f.entries.map((x) => x.name ?? '')))).then((ok) => { if (ok) setV({ ...NEW, hidden: v.hidden }) }) }}>
      <label className="fight-name">Enemy or NPC<input value={v.name} maxLength={55} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
      {box('count', 'How many')}{box('init', 'Initiative', 'Rolls d20')}{box('hp', 'Hit Points')}{box('ac', 'AC')}
      {dm && <button type="button" className={v.hidden ? 'on' : ''} aria-pressed={v.hidden} onClick={() => setV({ ...v, hidden: !v.hidden })}>Hidden from players</button>}
      <button className="on" disabled={t.busy || !v.name.trim()}>Add</button>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </form>
  )
}
