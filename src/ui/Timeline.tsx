import { createPortal } from 'react-dom'
import { CalendarView } from './CalendarView'
import { questMarks } from './Quests'
import { nightRecovery } from '../engine/nightRest'
import { exhRestLevels } from '../engine/exhaustion'
import { eatFood, eatNow, markRest } from '../engine/daily'
import { autoPickFood, foodsOf } from './RestPanel'
import { endNotices, tickTimed } from '../engine/timed'
import { useEffect, useRef, useState } from 'react'
import type { Character, Registry } from '../engine/types'
import { settingsOf } from '../engine/settings'
import { absDay, dateText, fromAbs, SECONDS_PER_DAY, timeText } from '../engine/calendar'
import { clockOf, nowOf, passTime } from '../engine/clock'

const STEPS: [string, number][] = [['1 rd', 6], ['1 min', 60], ['10 min', 600], ['1 hr', 3600], ['8 hr', 8 * 3600], ['1 day', SECONDS_PER_DAY]]

/** An in-game moment (seconds since day 1 began) as text: Day N, the date and the time with seconds. */
export function gameTimeText(char: Character, reg: Registry, sec: number) {
  const st = settingsOf(char, reg), cal = st.calendar
  const day = Math.floor(sec / SECONDS_PER_DAY), s = sec - day * SECONDS_PER_DAY
  const date = fromAbs(cal, absDay(cal, st.startDate.year, st.startDate.month, st.startDate.day) + day)
  return `Day ${day + 1} · ${dateText(cal, date)} · ${timeText(s)}:${String(s % 60).padStart(2, '0')}`
}

/** The adventuring day down the right side: time of day, the date and day count, and quick ways to let time pass. */
export function Timeline({ char, update, reg }: { char: Character; update: (fn: (c: Character) => Character) => void; reg: Registry }) {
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
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  const dt = char.downtime ?? {}
  // time since your last Long or Full Rest finished (the missed-rest check counts from the same point)
  const awake = Math.max(0, nowOf(char) - (char.lastRestEnd ?? 8 * 3600))
  const awakeText = (() => { const d = Math.floor(awake / 86400), h = Math.floor((awake % 86400) / 3600), m = Math.floor((awake % 3600) / 60); return [d && `${d} d`, h && `${h} h`, `${m} min`].filter(Boolean).join(' ') })()
  const pass = (s: number) => update((c0) => {
    const days = Math.floor(s / SECONDS_PER_DAY)
    if (!days) return passTime(c0, s, reg)
    // whole days: eat and rest each day as chosen, so downtime doesn't need a rest per day
    let c = c0, shortDay = 0
    const o = settingsOf(c0, reg).options, need = typeof o.foodPerRest === 'number' && o.foodPerRest > 0 ? o.foodPerRest : 10
    const dtc = c0.downtime ?? {}
    for (let d = 1; d <= days; d++) {
      if (o.foodRule === true && dtc.food === 'provided') c = eatFood(c, Math.max(0, need - (c.foodBank ?? 0)))
      else if (o.foodRule === true && dtc.food === 'supplies') {
        const want = Math.max(0, need - (c.foodBank ?? 0))
        const foods = foodsOf(c, reg)
        const pick = want ? autoPickFood(foods, want) : {}
        const got = foods.reduce((n, f) => n + f.food * Math.min(f.qty, pick[f.uid] ?? 0), 0)
        if (got < want && !shortDay) shortDay = d
        c = eatFood({ ...c, inventory: c.inventory.map((e) => (pick[e.uid] ? { ...e, qty: e.qty - Math.min(e.qty, pick[e.uid]) } : e)).filter((e) => e.qty > 0) }, got)
      }
      // a night's rest: counts as rested, and takes a day off durations in days (as a Long Rest does)
      const fed = o.foodRule !== true || (c.foodBank ?? 0) >= need
      const share = o.foodRule !== true ? 1 : Math.min(1, (c.foodBank ?? 0) / need)
      // the night's rest: a Long Rest's recovery (a share of it when short on food), and the day counts as rested
      if (dtc.rest) c = tickTimed(markRest(nightRecovery(c, reg, share), nowOf(c) + SECONDS_PER_DAY), { days: 1 }).char
      c = passTime(c, SECONDS_PER_DAY, reg)
      // and, with the day's food, it lowers Exhaustion as a Long Rest does
      if (dtc.rest && fed && (c.exhaustion ?? 0) > 0) c = { ...c, exhaustion: Math.max(0, c.exhaustion! - exhRestLevels(o, 'long')) || undefined }
    }
    if (shortDay) endNotices.say.add(`Your food ran out on day ${shortDay} of the ${days} skipped: from then on you went hungry`)
    return passTime(c, s - days * SECONDS_PER_DAY, reg)
  })
  const setDt = (p: Partial<NonNullable<Character['downtime']>>) => update((c) => ({ ...c, downtime: { ...c.downtime, ...p } }))
  const frac = k.sec / SECONDS_PER_DAY
  const h = Math.floor(k.sec / 3600)
  const part = h < 5 ? 'Night' : h < 7 ? 'Dawn' : h < 12 ? 'Morning' : h < 14 ? 'Midday' : h < 18 ? 'Afternoon' : h < 20 ? 'Dusk' : 'Night'
  const setTime = (v: string) => {
    const m = v.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/)
    if (!m) return
    const sec = Math.min(23, +m[1]) * 3600 + Math.min(59, +m[2]) * 60 + Math.min(59, +(m[3] ?? 0))
    update((c) => ({ ...c, clock: { day: clockOf(c).day, sec } }))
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
        <div className="tl-steps">{STEPS.map(([l, s]) => <button key={l} onClick={() => pass(s)}>+{l}</button>)}</div>
        <div className="tl-custom">
          <input type="number" min={1} value={custom.n} onChange={(e) => setCustom({ ...custom, n: Math.max(1, +e.target.value || 1) })} />
          <select value={custom.unit} onChange={(e) => setCustom({ ...custom, unit: +e.target.value })}>
            <option value={6}>rounds</option><option value={60}>minutes</option><option value={3600}>hours</option><option value={SECONDS_PER_DAY}>days</option>
          </select>
          <button onClick={() => pass(custom.n * custom.unit)}>Pass</button>
        </div>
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
        <label className="tl-set"><span className="muted small">Set the time</span>
          <input type="time" step={1} value={`${timeText(k.sec)}:${String(k.sec % 60).padStart(2, '0')}`} onChange={(e) => setTime(e.target.value)} /></label>
        <p className="muted small">Time passing counts down effects and modifiers with a duration. Rests and New turn move the clock too. Calendar and start date: Build → Rules.</p>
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
