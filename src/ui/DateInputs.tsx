import { monthLength, type Calendar } from '../engine/calendar'

export interface GameDate { year: number; month: number; day: number }

/** Type a date in a calendar's own terms. */
export function DateInputs({ cal, date, set }: { cal: Calendar; date: GameDate; set: (d: GameDate) => void }) {
  const eras = !!(cal.eraAfter || cal.eraBefore)
  const before = eras && date.year <= 0
  const shown = eras ? (before ? 1 - date.year : date.year) : date.year
  const len = date.month < 0 ? 1 : monthLength(cal, date.year, date.month)
  const setYear = (n: number, b: boolean) => set({ ...date, year: eras ? (b ? 1 - Math.max(1, n) : Math.max(1, n)) : n })
  return (
    <div className="cal-row">
      <input type="number" aria-label="Day" min={1} max={len} value={date.day} onChange={(e) => set({ ...date, day: Math.max(1, Math.min(len, Math.round(+e.target.value || 1))) })} />
      <select aria-label="Month" value={date.month} onChange={(e) => set({ ...date, month: +e.target.value, day: Math.min(date.day, monthLength(cal, date.year, +e.target.value)) })}>
        {cal.months.map((m, i) => <option key={i} value={i}>{m.name}</option>)}
        {date.month < 0 && <option value={-1}>{cal.leapDayName || 'Leap day'}</option>}
      </select>
      <input type="number" aria-label="Year" value={shown} onChange={(e) => setYear(Math.round(+e.target.value || 0), before)} />
      {eras && <select aria-label="Era" value={before ? 'b' : 'a'} onChange={(e) => setYear(shown, e.target.value === 'b')}><option value="a">{cal.eraAfter || 'after 0'}</option><option value="b">{cal.eraBefore || 'before'}</option></select>}
    </div>
  )
}
