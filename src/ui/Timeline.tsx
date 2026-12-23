import { createPortal } from 'react-dom'
import { CalendarView } from './CalendarView'
import { questMarks } from './Quests'
import { eatNow } from '../engine/daily'
import { skipTime } from '../engine/skipTime'
import { useEffect, useRef, useState } from 'react'
import type { Character, Registry } from '../engine/types'
import { timeOf, useCampaigns, type Campaign } from '../online/campaigns'
import { mayTime } from '../online/stash'
import { isLate } from '../engine/partyTime'
import { Link } from './Link'
import { groupOf, PartyClockButtons, SetPartyClock } from './PartyTime'
import { settingsOf } from '../engine/settings'
import { absDay, dateText, fromAbs, SECONDS_PER_DAY, timeText } from '../engine/calendar'
import { clockOf, nowOf, putClock } from '../engine/clock'

const STEPS: [string, number][] = [['1 rd', 6], ['1 min', 60], ['10 min', 600], ['1 hr', 3600], ['8 hr', 8 * 3600], ['1 day', SECONDS_PER_DAY]]

/** An in-game moment (seconds since day 1 began) as text: Day N, the date and the time with seconds. */
export function gameTimeText(char: Character, reg: Registry, sec: number) {
  const st = settingsOf(char, reg), cal = st.calendar
  const day = Math.floor(sec / SECONDS_PER_DAY), s = sec - day * SECONDS_PER_DAY
  const date = fromAbs(cal, absDay(cal, st.startDate.year, st.startDate.month, st.startDate.day) + day)
  return `Day ${day + 1} · ${dateText(cal, date)} · ${timeText(s)}:${String(s % 60).padStart(2, '0')}`
}

/** The adventuring day down the right side: time of day, the date and day count, and quick ways to let time pass. */
export function Timeline({ char, update, reg, campaign }: { campaign?: Campaign; char: Character; update: (fn: (c: Character) => Character) => void; reg: Registry }) {
  const st = settingsOf(char, reg)
  const cal = st.calendar
  const k = clockOf(char)
  const start = absDay(cal, st.startDate.year, st.startDate.month, st.startDate.day)
  const date = fromAbs(cal, start + k.day)
  const [open, setOpen] = useState(false)
  const [calOpen, setCalOpen] = useState(false)
  const [custom, setCustom] = useState({ n: 1, unit: 3600 })
  const [food, setFood] = useState(5)
  const foodOn = st.options.foodRule === true
  const needDay = typeof st.options.foodPerRest === 'number' && st.options.foodPerRest > 0 ? st.options.foodPerRest : 10
  const bank = char.foodBank ?? 0
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { const at = e.target as HTMLElement; if (!ref.current?.contains(at) && !at.closest?.('.trig-back')) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const dt = char.downtime ?? {}
  // time since your last Long or Full Rest finished (the missed-rest check counts from the same point)
  const awake = Math.max(0, nowOf(char) - (char.lastRestEnd ?? 8 * 3600))
  const awakeText = (() => { const d = Math.floor(awake / 86400), h = Math.floor((awake % 86400) / 3600), m = Math.floor((awake % 3600) / 60); return [d && `${d} d`, h && `${h} h`, `${m} min`].filter(Boolean).join(' ') })()
  const pass = (s: number) => update((c) => skipTime(c, s, reg))
  // in a campaign with party time, this is the party's clock, or that of the group it has split off with
  const me = useCampaigns().ids[char.id], party = campaign?.time ? campaign : undefined, group = party?.members.find((m) => m.character === me)?.group ?? null
  const away = party && groupOf(party, group), waiting = party && char.partyTime && isLate(char, timeOf(party, me))
  const setDt = (p: Partial<NonNullable<Character['downtime']>>) => update((c) => ({ ...c, downtime: { ...c.downtime, ...p } }))
  const frac = k.sec / SECONDS_PER_DAY
  const h = Math.floor(k.sec / 3600)
  const part = h < 5 ? 'Night' : h < 7 ? 'Dawn' : h < 12 ? 'Morning' : h < 14 ? 'Midday' : h < 18 ? 'Afternoon' : h < 20 ? 'Dusk' : 'Night'
  const setTime = (v: string) => {
    const m = v.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
    if (!m) return
    const sec = Math.min(23, +m[1]) * 3600 + Math.min(59, +m[2]) * 60 + Math.min(59, +(m[3] ?? 0))
    update((c) => putClock(c, clockOf(c).day * SECONDS_PER_DAY + sec))
  }
  return (
    <div className={`timeline ${open ? 'open' : ''}`} ref={ref}>
      <button className="tl-strip" onClick={() => setOpen(!open)} title={`${dateText(cal, date)} · ${timeText(k.sec)} · Day ${k.day + 1}`} aria-expanded={open}>
        <span className="tl-day">Day {k.day + 1}</span>
        {awake >= 3600 && <span className={`tl-awake ${awake >= 16 * 3600 ? 'late' : ''}`} title={`Awake ${awakeText} since your last Long Rest`}>{Math.floor(awake / 3600)}h</span>}
        <b className="tl-time">{timeText(k.sec)}</b>
        <span className="tl-track">
          {[6, 12, 18].map((x) => <i key={x} className="tl-tick" style={{ top: `${(x / 24) * 100}%` }} />)}
          <span className="tl-now" style={{ top: `${frac * 100}%` }} />
        </span>
        {foodOn && <span className={`tl-food-bar ${bank >= needDay ? 'full' : ''}`} title={`Food for today: ${bank} of ${needDay}`}><i style={{ width: `${Math.min(1, bank / needDay) * 100}%` }} /></span>}
        <span className="tl-date">{date.month < 0 ? (cal.leapDayName || "Leap day") : <>{date.day}<br />{(cal.months[date.month]?.name ?? "").slice(0, 3)}</>}</span>
      </button>
      {open && <div className="tl-pop">
        <div className="tl-head"><b>{timeText(k.sec)}<small className="tl-sec">:{String(k.sec % 60).padStart(2, '0')}</small></b> <span className="muted">{part}</span></div>
        <div>{dateText(cal, date)}</div>
        <div className="muted small">Day {k.day + 1} of the adventure</div>
        <div className="small">Awake <b>{awakeText}</b> <span className="muted">since your last Long Rest</span></div>
        <button className="tl-calbtn" onClick={() => setCalOpen(true)}>📅 Calendar</button>
        {party ? <>
          {waiting && <p className="small warn-text">Party time is further on than you. Answer the question at the top of the page to catch up.</p>}
          {away && <p className="small">You've split off: <b>{away.name}</b>.</p>}
          <PartyClockButtons campaign={party} group={group} />
          <Link to={['campaigns', party.id, 'time']}>{away ? 'Rejoin the main party' : 'Split off from the party'}</Link>
        </> : <>
        <div className="tl-steps">{STEPS.map(([l, s]) => <button key={l} onClick={() => pass(s)}>+{l}</button>)}</div>
        <div className="tl-custom">
          <input type="number" min={1} value={custom.n} onChange={(e) => setCustom({ ...custom, n: Math.max(1, +e.target.value || 1) })} />
          <select value={custom.unit} onChange={(e) => setCustom({ ...custom, unit: +e.target.value })}>
            <option value={6}>rounds</option><option value={60}>minutes</option><option value={3600}>hours</option><option value={SECONDS_PER_DAY}>days</option>
          </select>
          <button onClick={() => pass(custom.n * custom.unit)}>Pass</button>
        </div>
        </>}
        <div className="tl-downtime">
          <span className="muted small">When skipping whole days</span>
          {st.options.foodRule === true && <span className="seg">
            {([['supplies', 'Eat supplies'], ['provided', 'Food provided'], ['none', 'No food']] as const).map(([id, l]) => (
              <button key={id} className={(dt.food ?? 'none') === id ? 'on' : ''} onClick={() => setDt({ food: id })}>{l}</button>))}
          </span>}
          <span className="row tight small"><button className={`act-box ${dt.rest ? 'on' : ''}`} aria-pressed={!!dt.rest} onClick={() => setDt({ rest: !dt.rest })} /><span onClick={() => setDt({ rest: !dt.rest })}>Rest each night</span>
            <span className="muted rtip">ⓘ<span className="tip">Each night counts as a Long Rest: you get its recovery (Hit Points, Hit Point Dice, uses, 1 Exhaustion with the day's food) without using one of your limited Long Rests. Short on food, you get that share of it.</span></span></span>
        </div>
        {st.options.foodRule === true && <div className="tl-food">
          <span className="small">Food for today: <b>{bank}</b> / {needDay}</span>
          <span className={`tl-food-bar wide ${bank >= needDay ? 'full' : ''}`}><i style={{ width: `${Math.min(1, bank / needDay) * 100}%` }} /></span>
          <span className="small">Food eaten since your last rest: <b>{char.foodSinceRest ?? 0}</b> <span className="muted">(of {needDay} a day)</span></span>
          <span className="row tight"><input type="number" min={1} value={food} onChange={(e) => setFood(Math.max(1, +e.target.value || 1))} />
            <button onClick={() => update((c) => eatNow(c, food))} title="Food from somewhere other than your supplies (eat an item from your inventory with its Eat button)">Eat</button></span>
        </div>}
        {party ? <>
          {mayTime(party, group, 'time_set') && <details><summary className="small">Put the clock right</summary><SetPartyClock key={away?.clock ?? party.time!.clock} campaign={party} group={group} /></details>}
          <p className="muted small">This is {away ? `${away.name}'s clock, the same for everyone who split off with you` : `${party.name}'s clock, the same for everyone${party.time!.groups?.length ? ' in the main party' : ''}`}. Your New turn counts down your effects without moving it.</p>
        </> : <>
        <label className="tl-set"><span className="muted small">Set the time</span>
          <input type="time" step={1} value={`${timeText(k.sec)}:${String(k.sec % 60).padStart(2, '0')}`} onChange={(e) => setTime(e.target.value)} /></label>
        <p className="muted small">Setting the time only puts the clock right: no time passes, for effects or since your last rest. Time passing counts down effects and modifiers with a duration. Rests and New turn move the clock too. Calendar and start date: Build → Rules.</p>
          {campaign && <p className="muted small">Party time isn't on in {campaign.name}, so this clock is yours alone.</p>}
        </>}
      </div>}
      {calOpen && createPortal(
        <div className="sd-backdrop" onClick={() => setCalOpen(false)}>
          <div className="paint cal-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Calendar">
            <div className="row" style={{ alignItems: 'center' }}><h3 style={{ margin: 0, flex: 1 }}>Calendar</h3><button className="linkish" onClick={() => setCalOpen(false)} aria-label="Close">✕</button></div>
            <p className="muted small">Today is outlined; dots are quest deadlines (hover a day for them).</p>
            <CalendarView char={char} reg={reg} marks={questMarks(char)} />
          </div>
        </div>, document.body)}
    </div>
  )
}
