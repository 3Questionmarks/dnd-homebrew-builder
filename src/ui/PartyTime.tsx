import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Roller } from '../App'
import { absDay, dateText, fromAbs, SECONDS_PER_DAY, timeText } from '../engine/calendar'
import type { Computed } from '../engine/compute'
import { clockAt, restsIn, restToAnswer, sitOut, spendOn, type PartyRest, type PartyStep } from '../engine/partyTime'
import { settingsOf } from '../engine/settings'
import { restLength } from '../engine/timed'
import type { Character, Registry } from '../engine/types'
import { campaignRegistry, timeOf, useCampaigns, type Campaign } from '../online/campaigns'
import { carryOn, moveTime, savePartyTime } from '../online/party'
import { mayTime, whoMay } from '../online/stash'
import { newCharacter } from '../state'
import { DateInputs, type GameDate } from './DateInputs'
import { RestPanel, type RestKind } from './RestPanel'
import { ask } from './Ask'
import { Link } from './Link'
import { PartyGroups } from './PartyGroups'
import { useTask } from './useTask'

const STEPS: [string, number][] = [['1 rd', 6], ['1 min', 60], ['10 min', 600], ['1 hr', 3600], ['8 hr', 8 * 3600], ['1 day', SECONDS_PER_DAY]]
const REST: Record<RestKind, string> = { short: 'Short Rest', long: 'Long Rest', full: 'Full Rest' }
const hoursText = (h: number) => `${h} hour${h === 1 ? '' : 's'}`
export const withTime = (v: string) => { const [h, m] = v.split(':').map(Number); return Number.isFinite(h) ? (h * 60 + (m || 0)) * 60 : null }

/** Somebody with no choices of their own, for reading the campaign's rules and calendar. */
export function campaignRules(c: Campaign) {
  const reg = campaignRegistry(c), char: Character = { ...newCharacter([]), id: `time-${c.id}`, name: c.name, ownRules: true, settings: c.full?.rules.values ?? {} }
  return { reg, char, st: settingsOf(char, reg) }
}
/** An amount of time in words. */
export function spanText(s: number) {
  const parts = ([[Math.floor(s / SECONDS_PER_DAY), 'day'], [Math.floor((s % SECONDS_PER_DAY) / 3600), 'hour'], [Math.floor((s % 3600) / 60), 'minute'], [s % 60, 'second']] as [number, string][]).filter(([n]) => n > 0).slice(0, 2)
  return parts.map(([n, u]) => `${n} ${u}${n === 1 ? '' : 's'}`).join(' and ') || 'no time'
}
/** Who moves party time, in words. */
export const timekeepers = (c: Campaign) => whoMay(c, 'time_pass')

/** The date and time somewhere in the campaign's time, in words. */
export function clockText(c: Campaign, clock: number) {
  const { st } = campaignRules(c), s = c.time!.start, now = clockAt(clock)
  return `${timeText(now.sec)}, ${dateText(st.calendar, fromAbs(st.calendar, absDay(st.calendar, s.year, s.month, s.day) + now.day))}`
}
export const groupOf = (c: Campaign, group: string | null) => c.time?.groups?.find((g) => g.id === group)
const clockIn = (c: Campaign, group: string | null) => groupOf(c, group)?.clock ?? c.time!.clock

/** Let time pass, or start a rest, for a group or the main party (null). */
export function PartyClockButtons({ campaign: c, group }: { campaign: Campaign; group: string | null }) {
  const t = useTask(), [custom, setCustom] = useState({ n: 1, unit: 3600 }), [resting, setResting] = useState(false)
  const passes = mayTime(c, group, 'time_pass'), rests = mayTime(c, group, 'rest_start'), who = groupOf(c, group)?.name ?? 'the whole party'
  const pass = async (s: number, what: string) => {
    if (s >= 8 * 3600 && !await ask({ title: `Let ${what} pass for ${who}?`, yes: 'Let it pass', danger: true, body: <p>Effects run out, and going without food or rest counts. It can't be undone.</p> })) return
    void t.run(() => moveTime(c.id, group, 'pass', s))
  }
  const unit = { 6: 'round', 60: 'minute', 3600: 'hour', [SECONDS_PER_DAY]: 'day' }[custom.unit]
  return (
    <>
      {!passes && <p className="muted small">{group ? `Only ${who} can move their own clock, and ${c.dm}.` : `Party time is moved by ${timekeepers(c)}.`}</p>}
      {passes && <><div className="tl-steps">{STEPS.map(([l, s]) => <button key={l} disabled={t.busy} onClick={() => void pass(s, l.replace('hr', 'hours'))}>+{l}</button>)}</div>
      <div className="tl-custom">
        <input type="number" aria-label="How many" min={1} max={3650} value={custom.n} onChange={(e) => setCustom({ ...custom, n: Math.min(3650, Math.max(1, Math.floor(+e.target.value || 1))) })} />
        <select aria-label="Unit" value={custom.unit} onChange={(e) => setCustom({ ...custom, unit: +e.target.value })}>
          <option value={6}>rounds</option><option value={60}>minutes</option><option value={3600}>hours</option><option value={SECONDS_PER_DAY}>days</option>
        </select>
        <button disabled={t.busy} onClick={() => void pass(custom.n * custom.unit, `${custom.n} ${unit}${custom.n === 1 ? '' : 's'}`)}>Pass</button>
      </div></>}
      {rests && <button className="tl-rest" disabled={t.busy} onClick={() => setResting(true)}>{group ? 'Rest together…' : 'Party rest…'}</button>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      {resting && <RestDialog campaign={c} group={group} onClose={() => setResting(false)} />}
    </>
  )
}

function RestDialog({ campaign: c, group, onClose }: { campaign: Campaign; group: string | null; onClose: () => void }) {
  const opts = campaignRules(c).st.options, t = useTask()
  const [kind, setKind] = useState<RestKind>('long'), [broken, setBroken] = useState(false), [after, setAfter] = useState(1)
  const hours = restLength(kind, opts), stopped = Math.min(after, hours - 1)
  const start = () => t.run(() => moveTime(c.id, group, 'rest', 0, { kind, hours, ...(broken && hours > 1 ? { stopped } : {}) } satisfies PartyRest)).then((ok) => { if (ok) onClose() })
  return createPortal(
    <div className="trig-back" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className="trig-card cast-card" role="dialog" aria-label={group ? 'Rest together' : 'Party rest'} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void start() }}>
        <h3>{groupOf(c, group)?.name ?? 'Party'} rest</h3>
        <div className="cast-kinds">{(['short', 'long', ...(opts.fullRests === true ? ['full'] : [])] as RestKind[]).map((k) => <button type="button" key={k} className={`role-chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => { setKind(k); setBroken(false) }}>{REST[k]}</button>)}</div>
        <p>{group ? 'Your group\'s clock' : 'Party time'} moves on {hoursText(broken && hours > 1 ? stopped : hours)}. {broken ? 'A rest that was broken off gives nothing back, unless a player\'s rules give it back hour by hour.' : 'Each player is then asked how they spend it, such as which Hit Dice to use. Anyone who isn\'t here is asked when they next open their sheet.'}</p>
        {hours > 1 && <label className="cast-line"><span>Broken off</span><input type="checkbox" checked={broken} onChange={(e) => setBroken(e.target.checked)} />{broken && <><span className="muted small">after</span><input type="number" aria-label="Hours rested" min={1} max={hours - 1} value={stopped} onChange={(e) => setAfter(Math.max(1, Math.floor(+e.target.value || 1)))} /><span className="muted small">hours</span></>}</label>}
        {t.error && <p className="err small" role="alert">{t.error}</p>}
        <div className="row"><button className="on" disabled={t.busy}>{t.busy ? 'One moment…' : `Take the ${REST[kind]}`}</button><button type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </div>, document.body)
}

/** A date and time to type in, starting at `clock`. `value` is null while it isn't one the campaign can be at. */
export function useClockInput(c: Campaign, clock: number) {
  const t = c.time!, { st } = campaignRules(c), cal = st.calendar, first = absDay(cal, t.start.year, t.start.month, t.start.day)
  const at = (x: number) => { const k = clockAt(x), d = fromAbs(cal, first + k.day); return { date: { year: d.year, month: d.month, day: d.day } as GameDate, time: timeText(k.sec), exact: x } }
  const [v, setV] = useState(() => at(clock)), day = absDay(cal, v.date.year, v.date.month, v.date.day) - first, sec = withTime(v.time)
  // the seconds aren't shown, so a clock that wasn't touched keeps them
  const same = at(v.exact), value = same.time === v.time && JSON.stringify(same.date) === JSON.stringify(v.date) ? v.exact : day < 0 || sec === null ? null : day * SECONDS_PER_DAY + sec
  const inputs = <><DateInputs cal={cal} date={v.date} set={(date) => setV({ ...v, date })} /><input type="time" aria-label="Time" value={v.time} onChange={(e) => setV({ ...v, time: e.target.value })} /></>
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
  const [picked, setPicked] = useState<string | null>(), groups = t?.groups ?? []
  if (!t) return (
    <section className="card"><h2>Party time</h2>
      <p>One clock for the whole party. When it moves, everyone's effects count down and the food and rest rules apply, and anyone who's away catches up when they next open their sheet.</p>
      <p className="muted">It isn't on, so each character keeps its own clock. {c.is_dm ? <>You can start it under <Link to={['campaigns', c.id, 'settings']}>Settings</Link>.</> : `${c.dm} can start it.`}</p>
    </section>
  )
  const first = absDay(cal, t.start.year, t.start.month, t.start.day)
  // the player's own clock to begin with; the DM's is the main party's
  const start = !c.is_dm && mine.length && mine.every((m) => m.group) ? mine[0].group! : null, group = groupOf(c, picked === undefined ? start : picked)?.id ?? null, now = clockAt(clockIn(c, group))
  const behind = c.members.filter((m) => (m.group ?? null) === group && (m.behind ?? (m.step ?? -1) < t.step))
  return (
    <>
    <section className="card party-time"><h2>Party time</h2>
      {groups.length > 0 && <div className="seg group-tabs" role="group" aria-label="Whose clock">{[{ id: null, name: 'Main party' }, ...groups].map((g) => <button key={g.id ?? ''} className={group === g.id ? 'on' : ''} aria-pressed={group === g.id} onClick={() => setPicked(g.id)}>{g.name}</button>)}</div>}
      <p className="pt-now"><b>{timeText(now.sec)}</b> <span>{dateText(cal, fromAbs(cal, first + now.day))}</span> <span className="muted">Day {now.day + 1}</span></p>
      <PartyClockButtons key={group} campaign={c} group={group} />
      {behind.length > 0 && <p className="muted small">Not caught up yet: {behind.map((m) => m.name).join(', ')}. That happens when they open their sheet, and answer any rest.</p>}
      {mayTime(c, group, 'time_set') && <details><summary>Put the clock right</summary><SetPartyClock key={`${group} ${clockIn(c, group)}`} campaign={c} group={group} /></details>}
      <p className="muted small">In combat, each player's New turn counts down their own effects and leaves this clock alone. Once the fight is over, let the time it took pass here: what was counted in turns isn't counted again.</p>
    </section>
    <PartyGroups campaign={c} />
    </>
  )
}

/** For the DM: what the clock says when party time starts. */
export function StartTime({ campaign: c }: { campaign: Campaign }) {
  const { st } = campaignRules(c), cal = st.calendar, t = useTask()
  const [date, setDate] = useState<GameDate>({ year: st.startDate.year, month: st.startDate.month, day: st.startDate.day }), [time, setTime] = useState('08:00'), [day, setDay] = useState(1)
  const sec = withTime(time)
  const start = () => {
    const f = fromAbs(cal, absDay(cal, date.year, date.month, date.day) - (day - 1))
    return savePartyTime(c.id, true, (day - 1) * SECONDS_PER_DAY + sec!, { year: f.year, month: f.month, day: f.day })
  }
  return (
    <form className="set-clock" onSubmit={(e) => { e.preventDefault(); if (sec !== null) void t.run(start) }}>
      <strong>What is it now in your game?</strong>
      <DateInputs cal={cal} date={date} set={setDate} />
      <div className="row wrap"><label className="row tight">Time <input type="time" value={time} onChange={(e) => setTime(e.target.value)} /></label>
        <label className="row tight">Day of the adventure <input type="number" min={1} max={100000} value={day} onChange={(e) => setDay(Math.min(100000, Math.max(1, Math.floor(+e.target.value || 1))))} /></label></div>
      <p className="muted small">Every character in the campaign moves to this date and this calendar (set under Rules). No time passes for them, and deadlines on their own quests stay as far away as they were.</p>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      <p><button className="on" disabled={t.busy || sec === null}>{t.busy ? 'Starting…' : 'Start party time'}</button></p>
    </form>
  )
}

/** A party rest the character has come to: the player chooses what it does for them, then time goes on. */
export function PartyRestPrompt({ campaign: c, char, comp, reg, roller, update }: { campaign: Campaign; char: Character; comp: Computed; reg: Registry; roller: Roller; update: (fn: (c: Character) => Character) => void }) {
  const [open, setOpen] = useState(false), me = useCampaigns().ids[char.id], time = timeOf(c, me), step = restToAnswer(char, time, reg)
  if (!step) return null
  const later = time!.steps.some((s) => s.n > step.n), r = step.rest
  const answer = (fn: (x: Character, s: PartyStep) => Character) => update((x) => { const s = restToAnswer(x, time, reg); return s?.n === step.n ? fn(x, s) : x })
  const letPass = () => { answer((x, s) => sitOut(x, s, reg)); setTimeout(() => void carryOn(), 0) }
  if (!r) return (
    <div className="party-casts">
      <div className="cast-row cast-ask" role="alert"><span><b>{spanText(step.seconds)}</b> went by for you to catch up with the others. Did you rest in that time?{later && <span className="muted"> More time has passed since. It catches up once you've answered.</span>}</span>
        {restsIn(char, step, reg).map((x) => <button key={x.kind} className="on" onClick={() => { answer((ch, s) => (s.rest ? ch : spendOn(ch, s, x, reg))); setOpen(true) }}>{REST[x.kind]} ({hoursText(x.hours)})</button>)}
        <button onClick={letPass}>No, let it pass</button></div>
    </div>
  )
  return (
    <div className="party-casts">
      <div className="cast-row cast-ask" role="alert"><span>{char.partyTime?.spend?.n === step.n ? 'You' : groupOf(c, c.members.find((m) => m.character === me)?.group ?? null)?.name ?? 'The party'} took a <b>{REST[r.kind]}</b> ({hoursText(r.stopped ?? r.hours)}{r.stopped !== undefined ? ', then it was broken off' : ''}). How do you spend it?{later && <span className="muted"> More time has passed since. It catches up once you've answered.</span>}</span>
        <button className="on" onClick={() => setOpen(true)}>Choose</button>
        <button onClick={letPass} title="The hours pass for you, but you get nothing back">I didn't rest</button></div>
      {open && <RestPanel key={step.n} kind={r.kind} party={step} {...{ char, update, comp, reg, roller }} onClose={() => { setOpen(false); setTimeout(() => void carryOn(), 0) }} />}
    </div>
  )
}
