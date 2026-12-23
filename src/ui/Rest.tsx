import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Roller } from '../App'
import { absDay, SECONDS_PER_DAY } from '../engine/calendar'
import { itemOf, type Computed } from '../engine/compute'
import { logOf, planDays } from '../engine/downtime'
import { settingsOf } from '../engine/settings'
import { restLength } from '../engine/timed'
import type { Character, DowntimePlan, Registry } from '../engine/types'
import { useCampaigns, type Campaign, type PartyRestNow, type SentPlan } from '../online/campaigns'
import { answerRest, extendRest, goOnRest, readyRest, splitOff, startRest, stopRest } from '../online/party'
import { elsewhere, inReach, isMine, isOurs, may, mayTime, placeName, stashOf } from '../online/stash'
import { dismissNews, useRestNews } from '../online/time'
import { ask } from './Ask'
import { DayButtons, DaysPicker, daysOk, daysText, DowntimeChoices, DowntimeNotes } from './Downtime'
import { RestPanel, type PartyFood, type RestKind } from './RestPanel'
import { campaignRules, clockText, groupOf, hoursText, REST, useClockInput } from './PartyTime'
import { useTask } from './useTask'

// Resting, alone or together. One button opens a menu; asking the others puts a card in front of them, and a bar on the
// sheet and the campaign's page shows who is resting, who is ready and how far it is.

interface Sheet { char: Character; comp: Computed; reg: Registry; roller: Roller; update: (fn: (c: Character) => Character) => void }

const inGroup = (c: Campaign, group: string | null) => c.members.filter((m) => (m.group ?? null) === group)
const kindsOf = (o: Record<string, unknown>): RestKind[] => ['short', 'long', ...(o.fullRests === true ? ['full' as const] : [])]
/** Whether food is asked for on such a rest, by the campaign's rules. */
const takesFood = (o: Record<string, unknown>, kind: RestKind) => o.foodRule === true && (kind !== 'short' || o.shortRestFood === true)
export const restIn = (c: Campaign, group: string | null) => c.rests?.find((r) => r.group === group)
/** Resting with nobody else there needs no role. */
const mayRest = (c: Campaign, group: string | null, perm: 'rest_start' | 'downtime_start' = 'rest_start') => mayTime(c, group, perm) || (inGroup(c, group).some((m) => m.mine) && inGroup(c, group).every((m) => m.mine))

/** The sheet's Rest button. `campaign`: only on the player's own sheet, as someone else's rest is theirs to take. */
export function RestButton({ campaign: c, ...sheet }: Sheet & { campaign?: Campaign }) {
  const { char, reg } = sheet, [menu, setMenu] = useState(false), [solo, setSolo] = useState<RestKind>()
  const me = useCampaigns().ids[char.id], rp = char.restProgress, led = c?.rests?.find((r) => r.id === rp?.party)
  const group = c?.members.find((m) => m.character === me)?.group ?? null, party = c?.rests && me ? c : undefined, now = party && restIn(party, group)
  return <>
    {rp ? <button className="resting-btn" onClick={() => setSolo(rp.kind)}>{REST[rp.kind]}: {rp.hours}/{rp.total} h{rp.paused ? ' (interrupted)' : ''}</button>
      : <button disabled={!!now} title={now ? 'A rest is being taken: see the top of the page' : undefined} onClick={() => setMenu(true)}>Rest…</button>}
    {menu && (party ? <RestMenu campaign={party} group={group} character={me} alone={(k) => { setMenu(false); if (k !== 'downtime') setSolo(k) }} onClose={() => setMenu(false)} />
      : <KindMenu options={settingsOf(char, reg).options} pick={(k) => { setMenu(false); setSolo(k) }} onClose={() => setMenu(false)} />)}
    {solo && <RestPanel kind={solo} {...sheet} led={led && (led.mine ? 'You or the DM' : `${led.by} or the DM`)} onClose={() => setSolo(undefined)} />}
  </>
}

export function Card({ title, wide, onClose, onSubmit, children }: { title: string; wide?: boolean; onClose: () => void; onSubmit: () => void; children: React.ReactNode }) {
  return createPortal(
    <div className="trig-back" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className={`trig-card cast-card ${wide ? 'dt-wide' : ''}`} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); onSubmit() }}><h3>{title}</h3>{children}</form>
    </div>, document.body)
}
function Kinds({ options: o, kind, set }: { options: Record<string, unknown>; kind: RestKind; set: (k: RestKind) => void }) {
  return <div className="cast-kinds">{kindsOf(o).map((k) => <button type="button" key={k} className={`role-chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => set(k)}>{REST[k]} <small>({hoursText(restLength(k, o))})</small></button>)}</div>
}

/** Outside a campaign there's only what kind of rest it is. */
function KindMenu({ options, pick, onClose }: { options: Record<string, unknown>; pick: (k: RestKind) => void; onClose: () => void }) {
  const [kind, setKind] = useState<RestKind>('short')
  return (
    <Card title="Rest" onClose={onClose} onSubmit={() => pick(kind)}>
      <Kinds options={options} kind={kind} set={setKind} />
      <div className="row"><button className="on" autoFocus>Next</button><button type="button" onClick={onClose}>Cancel</button></div>
    </Card>
  )
}

/** What rest, and who for. On the campaign's Time page (no `character`) it's always for the whole group. */
export function RestMenu({ campaign: c, group, character, alone, onClose, downtime = false }: { /** days of downtime rather than a rest */ downtime?: boolean; campaign: Campaign; group: string | null; character?: string; /** rest on the player's own clock, with party time off */ alone?: (k: RestKind | 'downtime') => void; onClose: () => void }) {
  const o = campaignRules(c).st.options, t = useTask(), here = inGroup(c, group), me = c.members.find((m) => m.character === character)
  const single = !!me && here.length === 1, perm = downtime ? 'downtime_start' : 'rest_start', together = !me || single || mayRest(c, group, perm), name = groupOf(c, group)?.name
  const [rest, setKind] = useState<RestKind>('short'), kind = downtime ? 'downtime' : rest, [days, setDays] = useState(7), [mine, setMine] = useState(!together), [fed, setFed] = useState(false)
  const others = !group && c.time && kind !== 'short' && !mine && mayTime(c, null, perm) ? (c.time.groups ?? []).filter((g) => !restIn(c, g.id)) : []
  const [left, setLeft] = useState<string[]>([]), back = others.filter((g) => !left.includes(g.id))
  const [at, setAt] = useState<{ clock: number | null; count: boolean }>({ clock: null, count: true })
  const hours = downtime ? days * 24 : restLength(rest, o), hourly = downtime || (o.restHourly === true && kind !== 'short'), food = takesFood(o, downtime ? 'long' : rest), what = downtime ? 'downtime' : 'rest'
  // resting alone with party time on means splitting off, so the others' clock is left alone
  const splits = mine && !!c.time && !single, stuck = splits && !group && !c.is_dm && !may(c, 'split')
  const go = async () => {
    if (mine && !c.time) { alone?.(kind); return }
    // their choices open once the rest is there
    if (me) setUp.add(character!)
    const ok = await t.run(async () => {
      let to = group
      if (splits) to = await splitOff(c.id, [character!], `${me!.name.slice(0, 32)}'s group`, [])
      const clock = Math.max(c.time?.clock ?? 0, ...back.map((g) => g.clock))
      await startRest(c.id, to, { kind, hours, hourly, fed: fed && food, ...(back.length ? { groups: back.map((g) => g.id), clock: at.clock ?? clock, count: at.count } : {}) })
    })
    if (ok) onClose(); else setUp.delete(character ?? '')
  }
  return (
    <Card title={downtime ? (me || !name ? 'Downtime' : `Downtime for ${name}`) : me ? 'Rest' : `${name ?? 'Party'} rest`} onClose={onClose} onSubmit={() => void go()}>
      {downtime ? <DaysPicker when={whenIn(c, group)} days={days} setDays={setDays} /> : <Kinds options={o} kind={rest} set={setKind} />}
      {me && !single && <div className="seg"><button type="button" className={mine ? '' : 'on'} aria-pressed={!mine} disabled={!together} title={together ? undefined : `Your roles don't let you start party ${downtime ? 'downtime' : 'rests'}`} onClick={() => setMine(false)}>{name ?? 'Whole party'}</button>
        <button type="button" className={mine ? 'on' : ''} aria-pressed={mine} onClick={() => setMine(true)}>Just me</button></div>}
      {food && !(mine && !c.time) && <label className="cast-line"><input type="checkbox" checked={fed} onChange={(e) => setFed(e.target.checked)} /> Food is provided <small className="muted">by an inn or a host</small></label>}
      {downtime ? null : mine ? <p className="muted small">{!c.time ? 'Only your own clock moves.' : `You split off into a group of your own first, with your own clock. You're back with the others when the group rejoins, or at the party's next Long Rest.`}</p>
        : <p className="muted small">{single ? 'Nobody else is here, so nobody is asked.' : `Everyone ${name ? `in ${name}` : 'in the party'} is asked, and has ${c.settings?.restWait ?? 60} seconds to answer.`} {hourly ? 'Once everyone is ready, you move it on hour by hour, or finish it at once.' : 'It happens once everyone who accepts is ready.'}{!c.time && !single && " Party time is off, so each character's own clock moves."}</p>}
      {stuck && <p className="warn-text small">Your roles don't let you split off from the party.</p>}
      {others.length > 0 && <Regroup campaign={c} groups={others.map((g) => g.id)} left={left} setLeft={setLeft} set={setAt} what={what} />}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      <div className="row"><button className="on" disabled={t.busy || stuck || (downtime && !daysOk(days)) || (back.length > 0 && at.clock === null)}>{t.busy ? 'One moment…' : mine && !c.time ? 'Next' : splits ? `Split off and ${downtime ? 'start' : 'rest'}` : single ? 'Start' : 'Ask everyone'}</button><button type="button" onClick={onClose}>Cancel</button></div>
    </Card>
  )
}

/** What day it is for a group, for picking a date. Without party time there isn't one day for everyone. */
function whenIn(c: Campaign, group: string | null) {
  const t = c.time, cal = campaignRules(c).st.calendar
  return t ? { cal, first: absDay(cal, t.start.year, t.start.month, t.start.day), day: Math.floor((groupOf(c, group)?.clock ?? t.clock) / SECONDS_PER_DAY) } : undefined
}

/** Longer rests bring split groups back: which ones, and what time it is for everyone then. */
function Regroup({ campaign: c, groups, left, setLeft, set, what }: { what: string; campaign: Campaign; groups: string[]; left: string[]; setLeft: (ids: string[]) => void; set: (x: { clock: number | null; count: boolean }) => void }) {
  const main = c.time!.clock, all = groups.map((id) => groupOf(c, id)!).filter(Boolean), back = all.filter((g) => !left.includes(g.id)), differ = back.some((g) => g.clock !== main)
  const { value, inputs, set: jump } = useClockInput(c, Math.max(main, ...all.map((g) => g.clock))), [count, setCount] = useState(true)
  const clock = differ ? value : main
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { set({ clock, count }) }, [clock, count])
  return (
    <div className="rest-back">
      <p className="small"><b>Asked to come back for it</b> <span className="muted">Those who decline stay in their group.</span></p>
      <div className="cast-kinds">{all.map((g) => { const on = !left.includes(g.id); return <button type="button" key={g.id} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setLeft(on ? [...left, g.id] : left.filter((x) => x !== g.id))}>{g.name}</button> })}</div>
      {differ && <>
        <p className="small"><b>What time is it when you're all together?</b> <span className="muted">The {what} starts then.</span></p>
        <div className="cast-kinds">{[{ id: '', name: 'Main party', clock: main }, ...back].map((g) => <button type="button" key={g.id} className={`role-chip ${value === g.clock ? 'on' : ''}`} onClick={() => jump(g.clock)}>{g.name}: {clockText(c, g.clock)}</button>)}</div>
        <div className="set-clock">{inputs}</div>
        <div className="seg"><button type="button" className={count ? 'on' : ''} aria-pressed={count} onClick={() => setCount(true)}>The time between goes by</button><button type="button" className={count ? '' : 'on'} aria-pressed={!count} onClick={() => setCount(false)}>Just set the clocks</button></div>
        {value === null && <p className="warn-text small">That's before the adventure's first day.</p>}
      </>}
    </div>
  )
}

/** Characters (by online id) whose player just accepted or started a rest: their choices open by themselves. */
const setUp = new Set<string>()

/** Seconds left until a time, counted down on screen. */
function useLeft(until: number | undefined) {
  const [now, setNow] = useState(() => Date.now()), left = until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0
  useEffect(() => { if (!left) return; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t) }, [left > 0])
  return left
}
const leftText = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

/** Put in front of a player when a rest is asked for, on whatever page they are. */
export function RestAsked({ openSheet }: { openSheet: (local: string) => void }) {
  const { campaigns, ids } = useCampaigns(), [seen, setSeen] = useState<string[]>([])
  const list = campaigns.flatMap((c) => (c.rests ?? []).flatMap((r) => r.answers.flatMap((a) => { const m = c.members.find((x) => x.mine && x.character === a.character); return m && a.state === 'asked' && !r.done ? [{ c, r, m, key: `${r.id} ${a.character}` }] : [] })))
  const at = list.find((x) => !seen.includes(x.key) && (x.r.until ?? 0) > Date.now())
  if (!at) return null
  const local = Object.keys(ids).find((k) => ids[k] === at.m.character), drop = () => setSeen((s) => [...s, at.key])
  return <AskCard key={at.key} c={at.c} r={at.r} m={at.m} drop={drop} open={() => { if (local) openSheet(local) }} />
}
function AskCard({ c, r, m, drop, open }: { c: Campaign; r: PartyRestNow; m: Campaign['members'][number]; drop: () => void; open: () => void }) {
  const t = useTask(), left = useLeft(r.until), several = c.members.filter((x) => x.mine).length > 1
  useEffect(() => { if (!left) drop() })
  const say = (yes: boolean) => { if (yes) setUp.add(m.character); void t.run(() => answerRest(r.id, m.character, yes)).then((ok) => { if (!ok) { setUp.delete(m.character); return } if (yes) open(); drop() }) }
  const from = r.groups.includes(m.group ?? '') && groupOf(c, m.group ?? null)
  return (
    <Card title={`${REST[r.kind]}${several ? ` for ${m.name}` : ''}?`} onClose={drop} onSubmit={() => say(true)}>
      <p><b>{r.by}</b> asks {groupOf(c, r.group)?.name ?? 'the party'} to {r.kind === 'downtime' ? <>spend {daysText(r.hours / 24)} in downtime</> : <>take a {REST[r.kind]} ({hoursText(r.hours)})</>}.{r.fed ? ' Food is provided.' : ''}</p>
      {from && <p>If you accept, you leave {from.name} and are back with the main party. If you decline, you stay in {from.name}.</p>}
      {r.kind !== 'downtime' && <p className="muted small">{from ? '' : 'If you decline, the time still passes for you, but you get nothing back and nothing is used up. '}Without an answer you count as away, and choose when you're back.</p>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      <div className="row"><button className="on" disabled={t.busy}>Accept</button><button type="button" disabled={t.busy} onClick={() => say(false)}>Decline</button><span className="rest-left" role="timer">{leftText(left)}</span></div>
    </Card>
  )
}

const STATE = { asked: 'no answer yet', yes: 'choosing', no: 'not resting' }

/** Rests being taken: on a sheet, those it's part of, and on the campaign's page all of them. */
export function RestBars({ campaign: c, sheet, openSheet }: { campaign: Campaign; sheet?: Sheet; openSheet?: (character: string) => void }) {
  const me = useCampaigns().ids[sheet?.char.id ?? '']
  const list = (c.rests ?? []).filter((r) => c.is_dm || r.mine || r.answers.some((a) => isMine(c, a.character))).filter((r) => !sheet || r.mine || r.answers.some((a) => a.character === me))
  if (!list.length) return null
  return <div className="party-casts">{list.map((r) => <RestBar key={r.id} campaign={c} rest={r} me={sheet ? me : undefined} sheet={sheet} openSheet={openSheet} />)}</div>
}
function RestBar({ campaign: c, rest: r, me, sheet, openSheet }: { campaign: Campaign; rest: PartyRestNow; me?: string; sheet?: Sheet; openSheet?: (character: string) => void }) {
  const t = useTask(), left = useLeft(r.done ? undefined : r.until), [open, setOpen] = useState(false), [notes, setNotes] = useState(false), days = r.kind === 'downtime'
  const total = r.hours + r.extra, runs = r.mine || c.is_dm, name = groupOf(c, r.group)?.name
  const mine = r.answers.filter((a) => (me ? a.character === me : isMine(c, a.character))), my = me ? mine[0] : undefined
  const waiting = r.answers.filter((a) => (a.state === 'yes' && !a.ready) || (a.state === 'asked' && left > 0)), someone = r.answers.some((a) => a.state === 'yes')
  const nameOf = (id: string) => c.members.find((m) => m.character === id)?.name ?? 'Someone'
  // just accepted, or started it: straight on to choosing
  useEffect(() => { if (me && my?.state === 'yes' && !my.ready && (!r.done || days) && setUp.delete(me)) setOpen(true) }, [me, my?.state, my?.ready, r.done, days])
  const run = (fn: () => Promise<unknown>) => void t.run(fn)
  const on = async (hours: number | null) => {
    if (!r.done && waiting.length && !await ask({ title: 'Go ahead without them?', yes: 'Go ahead', body: <p>{waiting.map((a) => nameOf(a.character)).join(', ')} {waiting.length > 1 ? "aren't" : "isn't"} ready. They count as away, and choose {days ? 'how they rest and eat' : 'what they recover'} when they next look at their sheet.</p> })) return
    run(() => goOnRest(r.id, r.done, hours))
  }
  // choices for downtime can change on the way, so they stand until there are others
  const change = () => days ? setOpen(true) : void t.run(() => readyRest(r.id, me!, null)).then((ok) => { if (ok) setOpen(true) })
  const settings = campaignRules(c).st.options, out = r.done || days ? r.answers.filter((a) => typeof a.lasts === 'number' && a.lasts * 24 <= r.done) : []
  return (
    <div className="cast-row cast-ask rest-bar" role="status">
      <div className="rest-bar-top"><b>{name ? `${name}: ` : ''}{REST[r.kind]}</b> <span>{days ? (r.done ? `day ${r.done / 24 + 1} of ${total / 24}` : daysText(total / 24)) : r.done ? `${r.done} of ${hoursText(total)}` : hoursText(total)}</span>
        {days && c.time && <span className="muted">{clockText(c, groupOf(c, r.group)?.clock ?? c.time.clock)}</span>}
        {!r.done && left > 0 && r.answers.some((a) => a.state === 'asked') && <span className="rest-left" role="timer">{leftText(left)} to answer</span>}
        <span className="muted">started by {r.mine ? 'you' : r.by}</span></div>
      <div className="rest-who">{r.answers.map((a) => {
        const s = r.done ? (a.state === 'no' ? (days ? 'not taking part' : 'not resting') : a.ready ? (days ? 'taking part' : 'resting') : a.state === 'yes' ? 'choosing' : 'away') : a.ready ? 'ready' : a.state === 'asked' && !left ? 'away' : days && a.state === 'no' ? 'not taking part' : STATE[a.state]
        return <span key={a.character} className={`rest-member ${s.replace(/ /g, '-')}`}>{nameOf(a.character)} <small>{s}</small></span>
      })}</div>
      {out.length > 0 && <p className="warn-text small">{out.map((a) => nameOf(a.character)).join(', ')} {out.length > 1 ? 'have' : 'has'} run out of food or money.</p>}
      {(!r.done || days) && mine.length > 0 && <div className="rest-acts">{mine.map((a) => {
        const who = mine.length > 1 ? ` ${nameOf(a.character)}` : '', choose = me ? () => setOpen(true) : () => { setUp.add(a.character); openSheet?.(a.character) }
        return <span key={a.character} className="rest-acts">
          {a.state !== 'yes' && <button className="on" disabled={t.busy} onClick={() => { setUp.add(a.character); void t.run(() => answerRest(r.id, a.character, true)).then((ok) => { if (ok && !me) openSheet?.(a.character) }) }}>{a.state === 'no' ? (days ? 'Take part after all' : 'Rest after all') : r.done ? 'Take part' : 'Accept'}{who}</button>}
          {a.state === 'yes' && !a.ready && <button className="on" disabled={t.busy} onClick={choose}>{days ? 'Choose rest and food' : 'Choose what you recover'}{who && `:${who}`}</button>}
          {a.state === 'yes' && a.ready && me && <button disabled={t.busy} onClick={change}>{days ? 'Change rest or food' : 'Change'}</button>}
          {days && sheet && logOf(sheet.char, r.id) && <button onClick={() => setNotes(true)}>Notes</button>}
          {a.state !== 'no' && <button disabled={t.busy} onClick={() => run(() => answerRest(r.id, a.character, false))}>{a.state === 'asked' ? 'Decline' : days ? 'Leave it' : "Don't rest"}{who}</button>}</span>
      })}</div>}
      {runs && <div className="rest-acts">
        {days ? <DayButtons left={(total - r.done) / 24} busy={t.busy || (!r.done && !someone)} go={(n) => void on(n === null ? null : n * 24)} /> : !r.hourly ? <button disabled={t.busy || !someone} onClick={() => void on(null)}>Go ahead now</button>
          : <>{[1, 8].filter((h) => h < total - r.done).map((h) => <button key={h} disabled={t.busy || !someone} onClick={() => void on(h)}>+{hoursText(h)}</button>)}
            <button disabled={t.busy || !someone} onClick={() => void on(null)}>Finish</button>
            {r.done > 0 && settings.restInterruptHour !== false && <button disabled={t.busy} title="The rest takes an hour longer" onClick={() => run(() => extendRest(r.id, r.extra + 1))}>Interrupted (+1 hour)</button>}</>}
        <button className="danger" disabled={t.busy} onClick={() => run(() => stopRest(r.id))}>{r.done ? 'Stop here' : 'Call it off'}</button></div>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      {open && sheet && me && days && <DowntimeChoices key={r.id} char={sheet.char} reg={sheet.reg} campaign={c} total={total / 24} done={r.done / 24} fed={r.fed} foods={partyFood(c, sheet.reg)} plan={my?.plan as DowntimePlan | undefined} onClose={() => setOpen(false)}
        ready={async (plan, food) => { await readyRest(r.id, me, plan, food); sheet.update((x) => (logOf(x, r.id)?.over ? x : planDays(x, r.id, total / 24, plan, sheet.reg, true))) }} />}
      {notes && sheet && <DowntimeNotes char={sheet.char} id={r.id} update={sheet.update} reg={sheet.reg} onClose={() => setNotes(false)} />}
      {open && sheet && me && r.kind !== 'downtime' && !r.done && <RestPanel key={r.id} kind={r.kind} {...sheet} onClose={() => setOpen(false)}
        together={{ id: r.id, hours: r.hours, hourly: r.hourly, fed: r.fed, foods: partyFood(c, sheet.reg), plan: my?.plan as SentPlan | undefined, ready: (plan, food, n) => readyRest(r.id, me, plan, food.map((f) => ({ item: f.item, uid: f.uid, n: n[f.key] }))) }} />}
    </div>
  )
}

/** Food of the party's this player can eat: within reach, and theirs to use. */
export function partyFood(c: Campaign, reg: Registry): PartyFood[] {
  return stashOf(c).items.flatMap((i) => {
    if (!inReach(c, i) || elsewhere(c, i.carrier) || !(may(c, 'food') || isMine(c, i.carrier) || isOurs(c, i.carrier))) return []
    return i.items.flatMap((e, n) => { const it = itemOf(reg, e); return it?.food && e.qty > 0 && !(n === 0 && i.items.length > 1) ? [{ key: `${i.id}/${e.uid}`, item: i.id, uid: e.uid, name: it.name, food: it.food, qty: e.qty, where: i.carrier || i.base ? `the party's, ${i.base ? 'at' : 'with'} ${placeName(c, i)}` : "the party's" }] : [] })
  })
}

/** What a rest taken together gave back, once it's over. It stays until the player closes it. */
export function RestDone({ char }: { char: Character }) {
  const n = useRestNews()[char.id]
  // downtime says so along with its notes
  if (!n || n.kind === 'downtime') return null
  const close = () => dismissNews(char.id)
  return (
    <Card title={`${REST[n.kind]} ${n.stopped ? 'broken off' : 'finished'}`} onClose={close} onSubmit={close}>
      {n.lines.length ? <ul className="join-notes">{n.lines.map((l) => <li key={l}>{l}</li>)}</ul> : <p>There was nothing to recover.</p>}
      <div className="row"><button className="on" autoFocus>Close</button></div>
    </Card>
  )
}
