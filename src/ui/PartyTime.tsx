import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Roller } from '../App'
import { absDay, dateText, fromAbs, SECONDS_PER_DAY, timeText } from '../engine/calendar'
import type { Computed } from '../engine/compute'
import { clockAt, restToAnswer, sitOut, type PartyRest } from '../engine/partyTime'
import { settingsOf } from '../engine/settings'
import { restLength } from '../engine/timed'
import type { Character, Registry } from '../engine/types'
import { campaignRegistry, type Campaign } from '../online/campaigns'
import { carryOn, moveTime, savePartyTime } from '../online/party'
import { may, stashOf, whoMay } from '../online/stash'
import { newCharacter } from '../state'
import { DateInputs, type GameDate } from './DateInputs'
import { RestPanel, type RestKind } from './RestPanel'
import { ask } from './Ask'
import { useTask } from './useTask'

const STEPS: [string, number][] = [['1 rd', 6], ['1 min', 60], ['10 min', 600], ['1 hr', 3600], ['8 hr', 8 * 3600], ['1 day', SECONDS_PER_DAY]]
const REST: Record<RestKind, string> = { short: 'Short Rest', long: 'Long Rest', full: 'Full Rest' }
const hoursText = (h: number) => `${h} hour${h === 1 ? '' : 's'}`
const withTime = (v: string) => { const [h, m] = v.split(':').map(Number); return Number.isFinite(h) ? (h * 60 + (m || 0)) * 60 : null }

/** Somebody with no choices of their own, for reading the campaign's rules and calendar. */
export function campaignRules(c: Campaign) {
  const reg = campaignRegistry(c), char: Character = { ...newCharacter([]), id: `time-${c.id}`, name: c.name, ownRules: true, settings: c.full?.rules.values ?? {} }
  return { reg, char, st: settingsOf(char, reg) }
}
/** Who moves party time, in words. */
export function timekeepers(c: Campaign) {
  const w = whoMay(stashOf(c), 'time')
  return w === 'all' ? 'everyone' : w === 'dm' ? c.dm : `${w.map((x) => c.members.find((m) => m.character === x)?.name ?? 'Someone').join(', ')} and ${c.dm}`
}

/** Let party time pass, or start a rest for everyone. */
export function PartyClockButtons({ campaign: c }: { campaign: Campaign }) {
  const t = useTask(), [custom, setCustom] = useState({ n: 1, unit: 3600 }), [resting, setResting] = useState(false)
  if (!may(c, 'time')) return <p className="muted small">Party time is moved by {timekeepers(c)}.</p>
  const pass = async (s: number, what: string) => {
    if (s >= 8 * 3600 && !await ask({ title: `Let ${what} pass for the whole party?`, yes: 'Let it pass', danger: true, body: <p>Effects run out, and going without food or rest counts. It can't be undone.</p> })) return
    void t.run(() => moveTime(c.id, 'pass', s))
  }
  const unit = { 6: 'round', 60: 'minute', 3600: 'hour', [SECONDS_PER_DAY]: 'day' }[custom.unit]
  return (
    <>
      <div className="tl-steps">{STEPS.map(([l, s]) => <button key={l} disabled={t.busy} onClick={() => void pass(s, l.replace('hr', 'hours'))}>+{l}</button>)}</div>
      <div className="tl-custom">
        <input type="number" aria-label="How many" min={1} max={3650} value={custom.n} onChange={(e) => setCustom({ ...custom, n: Math.min(3650, Math.max(1, Math.floor(+e.target.value || 1))) })} />
        <select aria-label="Unit" value={custom.unit} onChange={(e) => setCustom({ ...custom, unit: +e.target.value })}>
          <option value={6}>rounds</option><option value={60}>minutes</option><option value={3600}>hours</option><option value={SECONDS_PER_DAY}>days</option>
        </select>
        <button disabled={t.busy} onClick={() => void pass(custom.n * custom.unit, `${custom.n} ${unit}${custom.n === 1 ? '' : 's'}`)}>Pass</button>
      </div>
      <button className="tl-rest" disabled={t.busy} onClick={() => setResting(true)}>Party rest…</button>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      {resting && <RestDialog campaign={c} onClose={() => setResting(false)} />}
    </>
  )
}

function RestDialog({ campaign: c, onClose }: { campaign: Campaign; onClose: () => void }) {
  const opts = campaignRules(c).st.options, t = useTask()
  const [kind, setKind] = useState<RestKind>('long'), [broken, setBroken] = useState(false), [after, setAfter] = useState(1)
  const hours = restLength(kind, opts), stopped = Math.min(after, hours - 1)
  const start = () => t.run(() => moveTime(c.id, 'rest', 0, { kind, hours, ...(broken && hours > 1 ? { stopped } : {}) } satisfies PartyRest)).then((ok) => { if (ok) onClose() })
  return createPortal(
    <div className="trig-back" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className="trig-card cast-card" role="dialog" aria-label="Party rest" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); void start() }}>
        <h3>Party rest</h3>
        <div className="cast-kinds">{(['short', 'long', ...(opts.fullRests === true ? ['full'] : [])] as RestKind[]).map((k) => <button type="button" key={k} className={`role-chip ${kind === k ? 'on' : ''}`} aria-pressed={kind === k} onClick={() => { setKind(k); setBroken(false) }}>{REST[k]}</button>)}</div>
        <p>Party time moves on {hoursText(broken && hours > 1 ? stopped : hours)}. {broken ? 'A rest that was broken off gives nothing back, unless a player\'s rules give it back hour by hour.' : 'Each player is then asked how they spend it, such as which Hit Dice to use. Anyone who isn\'t here is asked when they next open their sheet.'}</p>
        {hours > 1 && <label className="cast-line"><span>Broken off</span><input type="checkbox" checked={broken} onChange={(e) => setBroken(e.target.checked)} />{broken && <><span className="muted small">after</span><input type="number" aria-label="Hours rested" min={1} max={hours - 1} value={stopped} onChange={(e) => setAfter(Math.max(1, Math.floor(+e.target.value || 1)))} /><span className="muted small">hours</span></>}</label>}
        {t.error && <p className="err small" role="alert">{t.error}</p>}
        <div className="row"><button className="on" disabled={t.busy}>{t.busy ? 'One moment…' : `Take the ${REST[kind]}`}</button><button type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </div>, document.body)
}

/** Put the clock right without letting time pass. */
export function SetPartyClock({ campaign: c }: { campaign: Campaign }) {
  const t = c.time!, { st } = campaignRules(c), cal = st.calendar, first = absDay(cal, t.start.year, t.start.month, t.start.day), now = clockAt(t.clock)
  const today = fromAbs(cal, first + now.day), task = useTask()
  const [date, setDate] = useState<GameDate>({ year: today.year, month: today.month, day: today.day }), [time, setTime] = useState(timeText(now.sec))
  const day = absDay(cal, date.year, date.month, date.day) - first, sec = withTime(time)
  return (
    <form className="set-clock" onSubmit={(e) => { e.preventDefault(); if (sec !== null) void task.run(() => moveTime(c.id, 'set', day * SECONDS_PER_DAY + sec)) }}>
      <DateInputs cal={cal} date={date} set={setDate} />
      <div className="row wrap"><input type="time" aria-label="Time" value={time} onChange={(e) => setTime(e.target.value)} />
        <button disabled={task.busy || day < 0 || sec === null}>Set</button>
        <span className="muted small">{day < 0 ? "That's before the adventure's first day." : `Day ${day + 1}. No time passes: this only puts the clock right.`}</span></div>
      {task.error && <p className="err small" role="alert">{task.error}</p>}
    </form>
  )
}

/** The campaign page's Time part. */
export function PartyTimePage({ campaign: c }: { campaign: Campaign }) {
  const t = c.time, { st } = campaignRules(c), cal = st.calendar, task = useTask()
  if (!t) return (
    <section className="card"><h2>Party time</h2>
      <p>One clock for the whole party. When it moves, everyone's effects count down and the food and rest rules apply, and anyone who's away catches up when they next open their sheet.</p>
      {c.is_dm ? <StartTime campaign={c} /> : <p className="muted">It isn't on, so each character keeps its own clock. {c.dm} can start it.</p>}
    </section>
  )
  const first = absDay(cal, t.start.year, t.start.month, t.start.day), now = clockAt(t.clock)
  const behind = c.members.filter((m) => (m.step ?? -1) < t.step)
  const switchOff = async () => {
    if (await ask({ title: 'Switch party time off?', yes: 'Switch it off', danger: true, body: <p>Each character keeps its own clock from there. Anyone who hasn't caught up misses the time they haven't been through.</p> })) void task.run(() => savePartyTime(c.id, false, 0, null))
  }
  return (
    <section className="card party-time"><h2>Party time</h2>
      <p className="pt-now"><b>{timeText(now.sec)}</b> <span>{dateText(cal, fromAbs(cal, first + now.day))}</span> <span className="muted">Day {now.day + 1}</span></p>
      <PartyClockButtons campaign={c} />
      {behind.length > 0 && <p className="muted small">Not caught up yet: {behind.map((m) => m.name).join(', ')}. That happens when they open their sheet, and answer any rest.</p>}
      {may(c, 'time') && <details><summary>Put the clock right</summary><SetPartyClock key={t.step} campaign={c} /></details>}
      {c.is_dm && <details><summary>First day and switching off</summary>
        <p className="muted small">The adventure's first day. Changing it changes every date, but not how many days have gone by.</p>
        <DateInputs cal={cal} date={t.start} set={(d) => void task.run(() => savePartyTime(c.id, true, t.clock, d))} />
        <p><button className="danger" disabled={task.busy} onClick={() => void switchOff()}>Switch party time off</button></p>
        {task.error && <p className="err small" role="alert">{task.error}</p>}</details>}
      <p className="muted small">In combat, each player's New turn counts down their own effects and leaves this clock alone. Once the fight is over, let the time it took pass here: what was counted in turns isn't counted again.</p>
    </section>
  )
}

function StartTime({ campaign: c }: { campaign: Campaign }) {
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
  const [open, setOpen] = useState(false), step = restToAnswer(char, c.time, reg)
  if (!step) return null
  const r = step.rest!, later = c.time!.step > step.n
  return (
    <div className="party-casts">
      <div className="cast-row cast-ask" role="alert"><span>The party took a <b>{REST[r.kind]}</b> ({hoursText(r.stopped ?? r.hours)}{r.stopped !== undefined ? ', then it was broken off' : ''}). How do you spend it?{later && <span className="muted"> More time has passed since. It catches up once you've answered.</span>}</span>
        <button className="on" onClick={() => setOpen(true)}>Choose</button>
        <button onClick={() => { update((x) => { const s = restToAnswer(x, c.time, reg); return s ? sitOut(x, s, reg) : x }); setTimeout(() => void carryOn(), 0) }} title="The hours pass for you, but you get nothing back">I didn't rest</button></div>
      {open && <RestPanel key={step.n} kind={r.kind} party={step} {...{ char, update, comp, reg, roller }} onClose={() => { setOpen(false); setTimeout(() => void carryOn(), 0) }} />}
    </div>
  )
}
