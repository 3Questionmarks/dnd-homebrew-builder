import { useState } from 'react'
import type { Roller } from '../App'
import { absDay, dateText, dayLength, dayOf, fromAbs, timeText } from '../engine/calendar'
import type { Computed } from '../engine/compute'
import { NO_PLAN } from '../engine/downtime'
import { clockAt } from '../engine/clock'
import { downtimeWith, restsIn, restToAnswer, sitOut, spendOn, type PartyStep } from '../engine/partyTime'
import { settingsOf } from '../engine/settings'
import type { Character, DowntimePlan, Registry } from '../engine/types'
import { campaignRegistry, restsOf, useCampaigns, type Campaign } from '../online/campaigns'
import { carryOn, moveTime, readyRest, savePartyTime } from '../online/party'
import { mayTime, whoMay } from '../online/stash'
import { newCharacter } from '../state'
import { ClockInput } from './ClockInput'
import { DateInputs, type GameDate } from './DateInputs'
import { daysText, DowntimeChoices } from './Downtime'
import { restIn, RestMenu } from './Rest'
import { RestPanel, type RestKind } from './RestPanel'
import { ask } from './Ask'
import { Link } from './Link'
import { PartyGroups } from './PartyGroups'
import { TimeAskList } from './TimeAsks'
import { useTask } from './useTask'

const STEPS: [string, number][] = [['1 rd', 6], ['1 min', 60], ['10 min', 600], ['1 hr', 3600], ['8 hr', 8 * 3600]]
/** The most of a unit that time can pass by at once: anything from a day up is downtime. */
export const mostOf = (unit: number, len: number) => Math.ceil(len / unit) - 1
export const REST: Record<RestKind | 'downtime', string> = { short: 'Short Rest', long: 'Long Rest', full: 'Full Rest', downtime: 'Downtime' }
export const hoursText = (h: number) => `${h} hour${h === 1 ? '' : 's'}`

/** Somebody with no choices of their own, for reading the campaign's rules and calendar. */
export function campaignRules(c: Campaign) {
  const reg = campaignRegistry(c), char: Character = { ...newCharacter([]), id: `time-${c.id}`, name: c.name, ownRules: true, settings: c.full?.rules.values ?? {} }
  return { reg, char, st: settingsOf(char, reg) }
}
/** Seconds in one of the campaign's days. */
export const dayIn = (c: Campaign) => dayLength(campaignRules(c).st.calendar)
/** An amount of time in words. `len`: seconds in a day. */
export function spanText(s: number, len: number) {
  const parts = ([[Math.floor(s / len), 'day'], [Math.floor((s % len) / 3600), 'hour'], [Math.floor((s % 3600) / 60), 'minute'], [s % 60, 'second']] as [number, string][]).filter(([n]) => n > 0).slice(0, 2)
  return parts.map(([n, u]) => `${n} ${u}${n === 1 ? '' : 's'}`).join(' and ') || 'no time'
}
/** Who moves party time, in words. */
export const timekeepers = (c: Campaign) => whoMay(c, 'time_pass')

/** The date and time somewhere in the campaign's time, in words. */
export function clockText(c: Campaign, clock: number) {
  const { st } = campaignRules(c), s = c.time!.start, now = clockAt(clock, dayLength(st.calendar))
  return `${timeText(now.sec)}, ${dateText(st.calendar, fromAbs(st.calendar, absDay(st.calendar, s.year, s.month, s.day) + now.day))}`
}
export const groupOf = (c: Campaign, group: string | null) => c.time?.groups?.find((g) => g.id === group)
const clockIn = (c: Campaign, group: string | null) => groupOf(c, group)?.clock ?? c.time!.clock

/** Let time pass for a group or the main party (null). A long while is asked about first. */
export function usePass(c: Campaign) {
  const t = useTask()
  const pass = async (group: string | null, s: number, what: string) => {
    if (s >= 8 * 3600 && !await ask({ title: `Let ${what} pass for ${groupOf(c, group)?.name ?? 'the whole party'}?`, yes: 'Let it pass', danger: true, body: <p>Effects run out, and going without food or rest counts. It can't be undone.</p> })) return
    void t.run(() => moveTime(c.id, group, 'pass', s))
  }
  return { ...t, pass }
}

/** Let time pass, or start a rest, for a group or the main party (null). */
export function PartyClockButtons({ campaign: c, group, character }: { campaign: Campaign; group: string | null; /** on a sheet, whose it is: they can also go off on their own */ character?: string }) {
  const { pass: letPass, ...t } = usePass(c), len = dayIn(c), [custom, setCustom] = useState({ n: 1, unit: 3600 }), [resting, setResting] = useState<'rest' | 'downtime'>()
  const passes = mayTime(c, group, 'time_pass'), rests = mayTime(c, group, 'rest_start'), who = groupOf(c, group)?.name ?? 'the whole party'
  const pass = (s: number, what: string) => letPass(group, s, what)
  const unit = { 6: 'round', 60: 'minute', 3600: 'hour' }[custom.unit]
  return (
    <>
      {!passes && <p className="muted small">{group ? `Only ${who} can move their own clock, and ${c.dm}.` : `Party time is moved by ${timekeepers(c)}.`}</p>}
      {passes && <><div className="tl-steps">{STEPS.map(([l, s]) => <button key={l} disabled={t.busy} onClick={() => void pass(s, l.replace('hr', 'hours'))}>+{l}</button>)}</div>
      <div className="tl-custom">
        <input type="number" aria-label="How many" min={1} max={mostOf(custom.unit, len)} value={custom.n} onChange={(e) => setCustom({ ...custom, n: Math.min(mostOf(custom.unit, len), Math.max(1, Math.floor(+e.target.value || 1))) })} />
        <select aria-label="Unit" value={custom.unit} onChange={(e) => setCustom({ unit: +e.target.value, n: Math.min(mostOf(+e.target.value, len), custom.n) })}>
          <option value={6}>rounds</option><option value={60}>minutes</option><option value={3600}>hours</option>
        </select>
        <button disabled={t.busy} onClick={() => void pass(custom.n * custom.unit, `${custom.n} ${unit}${custom.n === 1 ? '' : 's'}`)}>Pass</button>
      </div></>}
      {rests && c.rests && <button className="tl-rest" disabled={t.busy || !!restIn(c, group)} title={restIn(c, group) ? 'A rest is being taken: see the top of the page' : undefined} onClick={() => setResting('rest')}>{group ? 'Rest together' : 'Party rest'}</button>}
      {(character || mayTime(c, group, 'downtime_start')) && c.rests && <button className="tl-rest" disabled={t.busy || !!restIn(c, group)} title={restIn(c, group) ? 'See the top of the page' : undefined} onClick={() => setResting('downtime')}>Downtime</button>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      {resting && <RestMenu campaign={c} group={group} downtime={resting === 'downtime'} character={resting === 'downtime' ? character : undefined} onClose={() => setResting(undefined)} />}
    </>
  )
}

/** A date and time to type in, starting at `clock`. `value` is null while it isn't one the campaign can be at. */
export function useClockInput(c: Campaign, clock: number) {
  const t = c.time!, { st } = campaignRules(c), cal = st.calendar, len = dayLength(cal), first = absDay(cal, t.start.year, t.start.month, t.start.day)
  const at = (x: number) => { const k = clockAt(x, len), d = fromAbs(cal, first + k.day); return { date: { year: d.year, month: d.month, day: d.day } as GameDate, time: k.sec - (k.sec % 60), exact: x } }
  const [v, setV] = useState(() => at(clock)), day = absDay(cal, v.date.year, v.date.month, v.date.day) - first
  // the seconds aren't shown, so a clock that wasn't touched keeps them
  const same = at(v.exact), value = same.time === v.time && JSON.stringify(same.date) === JSON.stringify(v.date) ? v.exact : day < 0 ? null : day * len + v.time
  const inputs = <><DateInputs cal={cal} date={v.date} set={(date) => setV({ ...v, date })} /><ClockInput label="Time" value={v.time} len={len} set={(time) => setV({ ...v, time })} /></>
  return { value, day, inputs, set: (x: number) => setV(at(x)) }
}

/** Put the clock right without letting time pass. */
export function SetPartyClock({ campaign: c, group }: { campaign: Campaign; group: string | null }) {
  const { value, day, inputs } = useClockInput(c, clockIn(c, group)), task = useTask()
  return (
    <form className="set-clock" onSubmit={(e) => { e.preventDefault(); if (value !== null) void task.run(() => moveTime(c.id, group, 'set', value)) }}>
      <div className="row wrap">{inputs}
        <button disabled={task.busy || value === null}>Set</button>
        <span className="muted small">{day < 0 ? "That's before the adventure's first day." : `Day ${day + 1}. No time passes: this only puts the clock right.`}</span></div>
      {task.error && <p className="err small" role="alert">{task.error}</p>}
    </form>
  )
}

/** The campaign page's Time part. */
export function PartyTimePage({ campaign: c }: { campaign: Campaign }) {
  const t = c.time, { st } = campaignRules(c), cal = st.calendar, mine = c.members.filter((m) => m.mine)
  const [picked, setPicked] = useState<string | null>(), groups = t?.groups ?? [], [resting, setResting] = useState<'rest' | 'downtime'>()
  if (!t) return (
    <section className="card"><h2>Party time</h2>
      <p>One clock for the whole party. When it moves, everyone's effects count down and the food and rest rules apply, and anyone who's away catches up when they next open their sheet.</p>
      <p className="muted">It isn't on, so each character keeps its own clock. {c.is_dm ? <>You can start it under <Link to={['campaigns', c.id, 'settings']}>Settings</Link>.</> : `${c.dm} can start it.`}</p>
      {c.rests && c.members.length > 0 && mayTime(c, null, 'rest_start') && <button disabled={!!restIn(c, null)} title={restIn(c, null) ? 'A rest is being taken: see the top of the page' : undefined} onClick={() => setResting('rest')}>Party rest</button>}
      {c.rests && c.members.length > 0 && mayTime(c, null, 'downtime_start') && <> <button disabled={!!restIn(c, null)} onClick={() => setResting('downtime')}>Party downtime</button></>}
      {resting && <RestMenu campaign={c} group={null} downtime={resting === 'downtime'} onClose={() => setResting(undefined)} />}
    </section>
  )
  const first = absDay(cal, t.start.year, t.start.month, t.start.day)
  // the player's own clock to begin with; the DM's is the main party's
  const start = !c.is_dm && mine.length && mine.every((m) => m.group) ? mine[0].group! : null, group = groupOf(c, picked === undefined ? start : picked)?.id ?? null, now = clockAt(clockIn(c, group), dayLength(cal))
  const behind = c.members.filter((m) => (m.group ?? null) === group && (m.behind ?? (m.step ?? -1) < t.step))
  return (
    <>
    <section className="card party-time"><h2>Party time</h2>
      {groups.length > 0 && <div className="seg group-tabs" role="group" aria-label="Whose clock">{[{ id: null, name: 'Main party' }, ...groups].map((g) => <button key={g.id ?? ''} className={group === g.id ? 'on' : ''} aria-pressed={group === g.id} onClick={() => setPicked(g.id)}>{g.name}</button>)}</div>}
      <p className="pt-now"><b>{timeText(now.sec)}</b> <span>{dateText(cal, fromAbs(cal, first + now.day))}</span> <span className="muted">Day {now.day + 1}</span></p>
      <PartyClockButtons key={group} campaign={c} group={group} />
      <TimeAskList campaign={c} group={group} />
      {behind.length > 0 && <p className="muted small">Not caught up yet: {behind.map((m) => m.name).join(', ')}</p>}
      {mayTime(c, group, 'time_set') && <details><summary>Put the clock right</summary><SetPartyClock key={`${group} ${clockIn(c, group)}`} campaign={c} group={group} /></details>}
      {!c.fights && <p className="muted small">New turns in combat don't move this clock. Let the time pass here after the fight; nothing is counted twice.</p>}
    </section>
    <PartyGroups campaign={c} />
    </>
  )
}

/** For the DM: what the clock says when party time starts. */
export function StartTime({ campaign: c }: { campaign: Campaign }) {
  const { st } = campaignRules(c), cal = st.calendar, t = useTask()
  const [date, setDate] = useState<GameDate>({ year: st.startDate.year, month: st.startDate.month, day: st.startDate.day }), [time, setTime] = useState(8 * 3600), [day, setDay] = useState(1)
  const len = dayLength(cal), sec = Math.min(time, len - 1)
  const start = () => {
    const f = fromAbs(cal, absDay(cal, date.year, date.month, date.day) - (day - 1))
    return savePartyTime(c.id, true, (day - 1) * len + sec, { year: f.year, month: f.month, day: f.day })
  }
  return (
    <form className="set-clock" onSubmit={(e) => { e.preventDefault(); void t.run(start) }}>
      <strong>What is it now in your game?</strong>
      <DateInputs cal={cal} date={date} set={setDate} />
      <div className="row wrap"><label className="row tight">Time <ClockInput value={sec} len={len} set={setTime} /></label>
        <label className="row tight">Day of the adventure <input type="number" min={1} max={100000} value={day} onChange={(e) => setDay(Math.min(100000, Math.max(1, Math.floor(+e.target.value || 1))))} /></label></div>
      <p className="muted small">Every character moves to this date. No time passes for them.</p>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      <p><button className="on" disabled={t.busy}>{t.busy ? 'Starting…' : 'Start party time'}</button></p>
    </form>
  )
}

/** A party rest the character has come to: the player chooses what it does for them, then time goes on. */
export function PartyRestPrompt({ campaign: c, char, comp, reg, roller, update }: { campaign: Campaign; char: Character; comp: Computed; reg: Registry; roller: Roller; update: (fn: (c: Character) => Character) => void }) {
  const [open, setOpen] = useState(false), me = useCampaigns().ids[char.id], time = restsOf(c, me), step = restToAnswer(char, time, reg)
  if (!step) return null
  const later = time!.steps.some((s) => s.n > step.n), r = step.rest
  const answer = (fn: (x: Character, s: PartyStep) => Character) => update((x) => { const s = restToAnswer(x, time, reg); return s?.n === step.n ? fn(x, s) : x })
  const letPass = () => { answer((x, s) => sitOut(x, s, reg, time?.own)); setTimeout(() => void carryOn(), 0) }
  if (!r) return (
    <div className="party-casts">
      <div className="cast-row cast-ask" role="alert"><span><b>{spanText(step.seconds, dayOf(char))}</b> went by for you to catch up with the others. Did you rest in that time?{later && <span className="muted"> More time has passed since. It catches up once you've answered.</span>}</span>
        {restsIn(char, step, reg).map((x) => <button key={x.kind} className="on" onClick={() => { answer((ch, s) => (s.rest ? ch : spendOn(ch, s, x, reg))); setOpen(true) }}>{REST[x.kind]} ({x.kind === 'downtime' ? daysText(x.hours / 24) : hoursText(x.hours)})</button>)}
        <button onClick={letPass}>No, let it pass</button></div>
    </div>
  )
  if (r.kind === 'downtime') {
    // what's picked here is for the days that went by, and for the rest of it when the others are still at it
    const now = c.rests?.find((x) => x.id === r.part?.id), total = r.hours / 24, choose = (plan: DowntimePlan) => { answer((x, s) => downtimeWith(x, s, plan, reg, time?.own)); setTimeout(() => void carryOn(), 0) }
    return (
      <div className="party-casts">
        <div className="cast-row cast-ask" role="alert"><span>{r.part ? <>The others {now ? 'are spending' : 'spent'} <b>{daysText(total)}</b> in downtime, and some of it has gone by. How do you spend it?</> : <>How do you spend the <b>{daysText(total)}</b>?</>}</span>
          <button className="on" onClick={() => setOpen(true)}>Choose your plans</button>
          <button onClick={() => choose(NO_PLAN)} title="Without resting or eating">Just let the days pass</button></div>
        {open && <DowntimeChoices key={step.n} char={char} update={update} reg={reg} total={total} done={0} fed={r.fed} onClose={() => setOpen(false)}
          ready={async (plan) => { if (now && me) await readyRest(now.id, me, plan); choose(plan) }} />}
      </div>
    )
  }
  return (
    <div className="party-casts">
      <div className="cast-row cast-ask" role="alert"><span>{char.partyTime?.spend?.n === step.n ? 'You' : groupOf(c, c.members.find((m) => m.character === me)?.group ?? null)?.name ?? 'The party'} took a <b>{REST[r.kind]}</b> ({hoursText(r.stopped ?? r.hours)}{r.stopped !== undefined ? ', then it was broken off' : ''}). How do you spend it?{later && <span className="muted"> More time has passed since. It catches up once you've answered.</span>}</span>
        <button className="on" onClick={() => setOpen(true)}>Choose</button>
        <button onClick={letPass} title="The hours pass for you, but you get nothing back">I didn't rest</button></div>
      {open && <RestPanel key={step.n} kind={r.kind} party={step} {...{ char, update, comp, reg, roller }} onClose={() => { setOpen(false); setTimeout(() => void carryOn(), 0) }} />}
    </div>
  )
}
