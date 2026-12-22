import { eatNow } from '../engine/daily'
import { useEffect, useRef, useState } from 'react'
import type { Character, Registry } from '../engine/types'
import { settingsOf } from '../engine/settings'
import { absDay, dateText, fromAbs, SECONDS_PER_DAY, timeText } from '../engine/calendar'
import { clockOf, passTime } from '../engine/clock'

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
  const pass = (s: number) => update((c) => passTime(c, s, reg))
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
        <div className="tl-steps">{STEPS.map(([l, s]) => <button key={l} onClick={() => pass(s)}>+{l}</button>)}</div>
        <div className="tl-custom">
          <input type="number" min={1} value={custom.n} onChange={(e) => setCustom({ ...custom, n: Math.max(1, +e.target.value || 1) })} />
          <select value={custom.unit} onChange={(e) => setCustom({ ...custom, unit: +e.target.value })}>
            <option value={6}>rounds</option><option value={60}>minutes</option><option value={3600}>hours</option><option value={SECONDS_PER_DAY}>days</option>
          </select>
          <button onClick={() => pass(custom.n * custom.unit)}>Pass</button>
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
    </div>
  )
}
