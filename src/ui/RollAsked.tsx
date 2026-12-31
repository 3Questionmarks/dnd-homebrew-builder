import { because } from '../engine/why'
import type { Part } from '../engine/explain'
import { rollTip } from './calcTip'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Roller } from '../App'
import type { Computed } from '../engine/compute'
import { roll, signed, type RollMode } from '../engine/dice'
import type { Character, Registry } from '../engine/types'
import type { Campaign, RollAnswer, RollAsk } from '../online/campaigns'
import { charsHere } from '../online/casts'
import { answerRoll, settleRoll } from '../online/party'
import { useOwnCampaigns } from '../online/view'
import type { TabProps } from './common'
import { DamageMenu, type Cause } from './DamageMenu'
import { NumBox } from './Fight'
import { NoticeCard } from './Notices'
import { d20Test, K, short } from './rolls'
import { toolInfo } from './tools'
import { useDamage, type SheetHistory } from './useDamage'
import { useTask } from './useTask'
import { afterRoll, signedDice, useTestRoll } from './useTestRoll'
import { inBody } from './InBody'

// A roll the DM asked for, for the player: a card on every page, and its result in a menu on the character's sheet,
// which is where everything that can change the roll and the damage is.

/** What's open on a sheet. `roll`: to be rolled as it opens, instead of asking what goes with it. */
interface Opened { ask: RollAsk; /** online id */ character: string; what: string; roll?: boolean }
let opened: Opened | null = null
const subs = new Set<() => void>()
const show = (o: Opened | null) => { opened = o; subs.forEach((f) => f()) }
const useOpened = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => opened)

/** "Athletics or Acrobatics check" */
export const askName = (k: Pick<RollAsk, 'what'>) => k.what.map((w, i) => (i < k.what.length - 1 ? w.name.replace(/ (check|save)$/, '') : w.name)).join(' or ')
export const DamageText = ({ damage, half }: { damage: { amount: number; type?: string; magical?: boolean }[]; half?: boolean }) =>
  <>{damage.map((d, i) => <span key={i}>{i > 0 && ' + '}{d.amount}{d.magical && ' magical'}{d.type && <> <span className={`dmg-${d.type}`}>{d.type}</span></>}</span>)}{half && ', halved'}</>

/** What a character rolls for a key: the bonus, the roll keys effects look at, and Advantage of its own. */
export function testFor(key: string, char: Character, comp: Computed, reg: Registry, /** for a skill: another ability than its own */ ability?: string): { mod: number; parts: Part[]; keys: string[]; adv: string[] } {
  const kind = key.slice(0, key.indexOf('.')), id = key.slice(kind.length + 1)
  if (kind === 'save') return { mod: comp.stat(key), parts: comp.explain(key), keys: K.save(id), adv: [] }
  if (kind === 'check') return { mod: comp.stat(`check.${id}`), parts: comp.explain(`check.${id}`), keys: K.check(id), adv: [] }
  if (kind === 'skill') { const s = comp.skills.find((x) => x.id === id), k = ability ? `${key}.${ability}` : key; return { mod: comp.stat(k), parts: comp.explain(k), keys: s ? K.skill(id, ability ?? s.ability) : ['d20', 'check', key], adv: [] } }
  const t = toolInfo(id, char, reg, comp)
  return { mod: t.bonus, parts: t.parts, keys: K.tool(id, t.ability), adv: t.advantage ? [`${t.advSkills.map((s) => comp.skills.find((x) => x.id === s)?.name).join(', ')} proficiency`] : [] }
}

/** The abilities a skill check can be made with: its own first, then others the rules or a feature allow. */
export function abilitiesFor(key: string, comp: Computed): string[] {
  const s = key.startsWith('skill.') ? comp.skills.find((x) => x.id === key.slice(6)) : undefined
  return s ? [...new Set([s.ability, ...s.abilities, ...comp.rollHelp.flatMap((h) => (h.ability && h.on.includes(key) ? [h.ability] : []))])] : []
}

/** What a roll brings that hasn't been dealt with yet. */
const waits = (a: RollAnswer) => a.state === 'rolled' && a.took === null && !!(a.due || a.conditions)
/** "28 fire, halved, and Poisoned" */
const Brings = ({ a }: { a: RollAnswer }) => <>{a.due && <DamageText damage={a.due} half={a.passed && a.half} />}{a.due && a.conditions && ', and '}{a.conditions?.map((x) => x.name).join(', ')}</>

interface Waiting { c: Campaign; k: RollAsk; a: RollAnswer; name: string; /** the character's id in this browser */ local: string }
/** What waits for this player: rolls to make, and damage from them to take. Characters kept in another browser wait there. */
function useWaiting(): Waiting[] {
  const { campaigns, ids } = useOwnCampaigns()
  return campaigns.flatMap((c) => (c.checks ?? []).flatMap((k) => k.answers.flatMap((a) => {
    const m = c.members.find((x) => x.mine && x.character === a.character), local = m && Object.keys(ids).find((id) => ids[id] === a.character)
    return local && charsHere().some((x) => x.id === local) && (a.state === 'asked' || waits(a)) ? [{ c, k, a, name: m.name, local }] : []
  })))
}

export function RollCards({ open, openSheet }: { /** the character whose sheet is on screen, by its id here */ open?: string; openSheet: (local: string) => void }) {
  const list = useWaiting(), now = useOpened()
  return <>{list.filter((w) => now?.ask.id !== w.k.id || now.character !== w.a.character).map((w) => <RollCard key={`${w.k.id} ${w.a.character}`} w={w} several={w.c.members.filter((m) => m.mine).length > 1} openSheet={() => { if (open !== w.local) openSheet(w.local) }} />)}</>
}
function RollCard({ w: { c, k, a, name }, several, openSheet }: { w: Waiting; several: boolean; openSheet: () => void }) {
  const t = useTask(), go = (what: string, roll?: boolean) => { show({ ask: k, character: a.character, what, roll }); openSheet() }
  const dc = k.show_dc && k.dc ? ` (DC ${k.dc})` : ''
  return (
    <NoticeCard kind="ask" head={<>{c.dm} asks for a roll{several && ` from ${name}`}</>}>
      <span className="notice-text"><b>{askName(k)}</b>{dc}{k.mode !== 'normal' && ` with ${k.mode === 'advantage' ? 'Advantage' : 'Disadvantage'}`}{k.note && <span className="block muted">{k.note}</span>}</span>
      {a.state === 'asked' ? <>
        {k.what.map((w) => <span key={w.key} className="roll-ask-row">
          <button className="on" data-d20 disabled={t.busy} onClick={() => go(w.key, true)}>Roll{k.what.length > 1 && ` ${w.name}`}</button>
          <NumBox label={`${w.name} total`} placeholder="or type it" value={null} set={(total) => { if (total !== null) void t.run(() => answerRoll(k.id, a.character, { state: 'rolled', what: w.key, total })) }} />
        </span>)}
        <span className="roll-ask-row"><button disabled={t.busy} onClick={() => go(k.what[0].key)}>Roll with bonuses</button><button disabled={t.busy} onClick={() => void t.run(() => answerRoll(k.id, a.character, { state: 'skipped' }))}>Don't roll</button></span>
      </> : <span className="roll-ask-row"><span>{a.total}, {a.passed ? 'success' : 'failed'}: <Brings a={a} /></span><button className="ask-danger" onClick={() => go(a.what!)}>Apply it</button></span>}
      {t.error && <span className="err small" role="alert">{t.error}</span>}
    </NoticeCard>
  )
}

type Props = TabProps & { roller: Roller; history: SheetHistory; campaign?: Campaign; /** the character's online id */ online?: string }
/** On a sheet: the roll that was opened from its card. */
export function RollAsked(props: Props) {
  const now = useOpened(), dmg = useDamage(props)
  // what's rolled or taken is worked out when it happens, not when the menu was drawn
  const damage = useRef(dmg.damage)
  useEffect(() => { damage.current = dmg.damage })
  return <>{dmg.dialogs}{now && now.character === props.online && <Result key={now.ask.id} {...props} now={now} take={(d, why) => damage.current(d, why)} />}</>
}

function Result({ now, take, char, comp, reg, update, roller, history, campaign }: Props & { now: Opened; take: (damage: number, why: Cause) => void }) {
  const live = campaign?.checks?.find((x) => x.id === now.ask.id), k = live ?? now.ask, a = k.answers.find((x) => x.character === now.character)
  const [picked, setPicked] = useState(now.what), [ability, setAbility] = useState<string>(), [mode, setMode] = useState<RollMode>(roller.mode)
  const what = k.what.find((w) => w.key === picked)!, dc = k.show_dc ? k.dc ?? undefined : undefined
  const [fails, setFails] = useState(false), [byType, setByType] = useState(false), t = useTask()
  const abilities = abilitiesFor(what.key, comp), ab = ability && abilities.includes(ability) && ability !== abilities[0] ? ability : undefined
  const x = testFor(what.key, char, comp, reg, ab), dms = k.mode === 'normal' ? [] : ['the DM']
  const adv = [...x.adv, ...(k.mode === 'advantage' ? dms : [])], dis = k.mode === 'disadvantage' ? dms : []
  // the DC decides when it's shown, otherwise what comes back for this total; a request without one never says
  const answered = (n: number) => !!a && a.state === 'rolled' && a.total === n && !t.busy
  const passes = (n: number, rolled = true) => (dc !== undefined && rolled ? n >= dc && !fails : answered(n) ? a!.passed ?? null : undefined)
  const test = useTestRoll(what.name, undefined, { char, comp, update, roller, keys: x.keys, passed: passes }), { res, total } = test
  const box = useRef<HTMLElement>(null)
  useEffect(() => { box.current?.focus() }, [res])

  const abilityName = (id: string) => reg.rules.abilities.find((y) => y.id === id)?.name ?? id
  // rolled a moment after the sheet has opened, so it counts as this character's
  const go = (withMode: RollMode, extra = '') => {
    const r = d20Test(comp, withMode, x.mod, x.keys, adv, dis)
    setFails(r.autoFail)
    test.put(roll(extra ? `${r.expr} + ${extra}` : r.expr, `${what.name}${ab ? ` with ${abilityName(ab)}` : ''}${dc ? ` (DC ${dc})` : ''}${r.suffix}`))
    history.onRoll(x.keys, `your ${what.name}`)
  }
  const later = useRef(go)
  useEffect(() => { later.current = go })
  useEffect(() => {
    if (!now.roll) return
    const timer = setTimeout(() => { if (now.roll) { now.roll = false; later.current(roller.mode) } }, 0)
    return () => clearTimeout(timer)
  }, [now]) // eslint-disable-line react-hooks/exhaustive-deps

  // each total is sent after the one before it
  const line = useRef<Promise<unknown>>(Promise.resolve()), gone = !live, natural = res?.natural
  const send = () => void t.run(() => (line.current = line.current.catch(() => {}).then(() => answerRoll(k.id, now.character, { state: 'rolled', what: what.key, total, natural, fails }))))
  useEffect(() => { if (res && !gone) send() }, [res, total]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = res ? total : a?.total, sent = typeof shown === 'number' && answered(shown)
  const passed = typeof shown === 'number' ? passes(shown, !!res) ?? undefined : undefined
  const brings = sent && a && waits(a) ? a : undefined, due = brings?.due
  // an immunity on the sheet keeps a condition off
  const immune = (id: string) => comp.defenses.some((d) => !d.suppressed && d.key === `conditionImmune.${id}`)
  const conds = brings?.conditions?.filter((x) => !immune(x.id)) ?? [], safe = brings?.conditions?.filter((x) => immune(x.id)) ?? []
  // what the history says it came from
  const cause = `${k.note ? `${k.note}: ` : ''}${what.name}${a?.passed === true ? ' (succeeded)' : a?.passed === false ? ' (failed)' : ''}`
  const getConds = () => { if (conds.length) update((c) => { const had = (c.conditions ?? []).map((x) => x.replace(/^condition:/, '')); return because(c, { ...c, conditions: [...had, ...conds.map((x) => x.id).filter((id) => !had.includes(id))] }, cause, { by: 'The DM' }) }) }
  const names = conds.map((x) => x.name).join(', ')
  const close = () => show(null)
  const settle = (took: number, got = '', then?: () => void) => void t.run(async () => {
    if (await settleRoll(k.id, now.character, took, got)) then?.()
    close()
  })
  if (now.roll) return null
  if (!res && a?.state === 'asked') {
    const m = comp.rollMods(x.keys), after = afterRoll(char, comp, x.keys)
    const seg = <T extends string>(label: string, value: T, options: [T, string, string?][], pick: (v: T) => void) => (
      <div className="atk-opt"><span className="atk-opt-name">{label}</span>
        <div className="seg">{options.map(([v, n, cls]) => <button type="button" key={v} className={`${value === v ? 'on' : ''} ${cls ?? ''}`} aria-pressed={value === v} onClick={() => pick(v)}>{n}</button>)}</div></div>
    )
    return inBody(
      <div className="trig-back" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') close() }}>
        <form className="trig-card conc-card" role="dialog" aria-modal="true" aria-label={askName(k)} tabIndex={-1} ref={(el) => { box.current = el }} onSubmit={(e) => { e.preventDefault(); if (!test.bad) go(mode, test.extra) }}>
          <h3>{askName(k)}</h3>
          {(dc || k.note) && <div className="conc-dc">{dc && <b>DC {dc}</b>}{k.note && <span className="muted">{k.note}</span>}</div>}
          {k.what.length > 1 && seg('Roll', what.key, k.what.map((w) => [w.key, w.name.replace(/ (check|save)$/, '')]), setPicked)}
          {abilities.length > 1 && seg('Ability', ab ?? abilities[0], abilities.map((y) => [y, abilityName(y)]), setAbility)}
          <div className="atk-opt"><span className="atk-opt-name">Bonus</span><span className="conc-mods" {...rollTip(comp, what.name, x.mod, x.parts, x.keys, { mode, adv, dis })}>{signed(x.mod)}</span></div>
          {m.adv.length + m.dis.length + m.bonus.length + m.autoFail.length + adv.length + dis.length > 0 && <div className="atk-opt"><span className="atk-opt-name">Applied</span><span className="roll-counts">
            {m.bonus.map((b, i) => <span key={`b${i}`}><b className="adv-tag bonus">{signedDice(b.expr)}</b> {short(b.source)}</span>)}
            {[...m.adv.map(short), ...adv].map((s) => <span key={`a${s}`}><b className="adv-tag">ADV</b> {s}</span>)}
            {[...m.dis.map(short), ...dis].map((s) => <span key={`d${s}`}><b className="adv-tag dis">DIS</b> {s}</span>)}
            {m.autoFail.map((s) => <span key={`f${s}`}><b className="adv-tag fail">FAIL</b> {short(s)}</span>)}
          </span></div>}
          {seg<RollMode>('Add', mode, [['disadvantage', 'Disadvantage', 'dis'], ['normal', 'Neither'], ['advantage', 'Advantage', 'adv']], setMode)}
          <label className="atk-opt"><span className="atk-opt-name">Other bonus</span>{test.bonusBox}</label>
          {after.length > 0 && <div className="atk-opt"><span className="atk-opt-name">After the roll</span><span>{after.join(', ')}</span></div>}
          <div className="row"><button className="on" data-d20 disabled={test.bad}>Roll</button><button type="button" onClick={close}>Cancel</button></div>
        </form>
      </div>)
  }
  if (shown === null || shown === undefined) return null
  return inBody(
    <div className="trig-back" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' && !byType) close() }}>
      <div className="trig-card conc-card" role="dialog" aria-modal="true" aria-label={what.name} tabIndex={-1} ref={(el) => { box.current = el }}>
        <h3>{what.name}</h3>
        {(dc || k.note) && <div className="conc-dc">{dc && <b>DC {dc}</b>}{k.note && <span className="muted">{k.note}</span>}</div>}
        <div className={`atk-num conc-res ${passed === undefined ? '' : passed ? 'pass' : 'fail'}`} role="status">
          <span className="s2-label">{passed === undefined ? 'Total' : passed ? 'Success' : 'Failed'}</span><b>{shown}</b>{test.detail}
        </div>
        {!gone && !passed && a?.took === null && test.tweaks}
        {t.error && <p className="err small" role="alert">{t.error}{!sent && !gone && <> <button className="linkish" onClick={send}>Try again</button></>}</p>}
        {brings && <div className="roll-due"><Brings a={brings} /></div>}
        {safe.length > 0 && <p className="small">You're immune to {safe.map((x) => x.name).join(', ')}.</p>}
        <div className="row">
          {due && <button className="ask-danger" disabled={t.busy} onClick={() => setByType(true)}>Take damage{names && ` and ${names}`}</button>}
          {!due && names && <button className="ask-danger" disabled={t.busy} onClick={() => settle(0, names, getConds)}>Apply {names}</button>}
          {brings && <button disabled={t.busy} onClick={() => settle(0)}>Take nothing</button>}
          <button className={brings ? '' : 'on'} onClick={close}>{brings ? 'Later' : 'Close'}</button>
        </div>
      </div>
      {byType && due && <DamageMenu start={due} from={k.kind === 'save' ? { from: 'save', save: what.key.slice(5), half: !!a!.half, saved: !!a!.passed } : { from: 'other' }}
        {...{ char, comp, reg, roller }} onClose={() => setByType(false)} name={cause} onTake={(d, spend, why) => { setByType(false); settle(d, names, () => { update(spend); take(d, { ...why, by: 'The DM' }); getConds() }) }} />}
    </div>)
}
