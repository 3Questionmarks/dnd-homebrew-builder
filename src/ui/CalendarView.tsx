import { useState } from 'react'
import { absDay, fromAbs, isLeap, monthLength, spanOfDay, sunIn, timeText, yearText, type Calendar } from '../engine/calendar'
import { settingsOf } from '../engine/settings'
import { clockOf } from '../engine/clock'
import type { Character, Registry } from '../engine/types'

export interface CalMark { day: number; label: string; kind?: 'deadline' | 'overdue' | 'done' }

/** The game day (0 = the character's first day) → calendar terms, and back. */
export function calOf(char: Character, reg: Registry) {
  const st = settingsOf(char, reg), cal = st.calendar
  const start = absDay(cal, st.startDate.year, st.startDate.month, st.startDate.day)
  return { cal, start, dateOf: (gameDay: number) => fromAbs(cal, start + gameDay) }
}

/** Pages: each month, and a standalone leap day (month -1) after the last month in leap years. */
function nextPage(cal: Calendar, y: number, m: number, by: 1 | -1): [number, number] {
  const last = cal.months.length - 1
  const leapPage = (yy: number) => cal.leapMonth < 0 && isLeap(cal, yy)
  if (by === 1) {
    if (m === -1) return [y + 1, 0]
    if (m === last) return leapPage(y) ? [y, -1] : [y + 1, 0]
    return [y, m + 1]
  }
  if (m === -1) return [y, last]
  if (m === 0) return leapPage(y - 1) ? [y - 1, -1] : [y - 1, last]
  return [y, m - 1]
}

/** A month at a time: today, the picked day, and marks (quest deadlines). Click a day to pick it. */
export function CalendarView({ char, reg, marks = [], selected, onPick }: {
  char: Character; reg: Registry; marks?: CalMark[]; selected?: number; onPick?: (gameDay: number) => void
}) {
  const { cal, start, dateOf } = calOf(char, reg)
  const today = clockOf(char).day
  const first = dateOf(selected ?? today)
  const [page, setPage] = useState<[number, number]>([first.year, first.month])
  const [y, m] = page
  const days = m < 0 ? 1 : monthLength(cal, y, m)
  const abs0 = absDay(cal, y, m, 1)
  const wd = cal.weekdays
  const lead = m < 0 || !wd.length ? 0 : (fromAbs(cal, abs0).weekday ?? 0)
  const byDay = new Map<number, CalMark[]>()
  for (const k of marks) byDay.set(k.day, [...(byDay.get(k.day) ?? []), k])
  const title = m < 0 ? `${cal.leapDayName || 'Leap day'}, ${yearText(cal, y)}` : `${cal.months[m]?.name ?? '?'} ${yearText(cal, y)}`
  return (
    <div className="calview">
      <div className="cal-head">
        <button className="linkish" onClick={() => setPage(nextPage(cal, y, m, -1))} aria-label="Previous">◀</button>
        <b>{title}</b>
        <button className="linkish" onClick={() => setPage(nextPage(cal, y, m, 1))} aria-label="Next">▶</button>
        <button className="cal-today" onClick={() => { const d = dateOf(today); setPage([d.year, d.month]) }}>Today</button>
      </div>
      <Daylight cal={cal} month={m} />
      <div className="cal-grid" style={{ gridTemplateColumns: `repeat(${m < 0 ? 1 : Math.max(1, wd.length || 7)}, 1fr)` }}>
        {m >= 0 && wd.length > 0 && wd.map((w) => <span key={w} className="cal-wd" title={w}>{w.slice(0, 2)}</span>)}
        {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const gd = abs0 + i - start
          const mk = byDay.get(gd) ?? []
          const cls = ['cal-day', gd === today && 'today', gd === selected && 'sel', mk.length > 0 && 'marked', mk.some((x) => x.kind === 'overdue') && 'overdue'].filter(Boolean).join(' ')
          return (
            <button key={i} className={cls} disabled={!onPick} onClick={() => onPick?.(gd)}
              title={[gd === today ? 'Today' : '', ...mk.map((x) => x.label)].filter(Boolean).join('\n') || undefined}>
              {m < 0 ? cal.leapDayName || 'Leap day' : i + 1}{mk.length > 0 && <i className="cal-dot" />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** When it's light in a month, and for how long. */
export function Daylight({ cal, month }: { cal: Calendar; month: number }) {
  const { dawn, dusk } = sunIn(cal, month)
  return <div className="muted small">{dusk > dawn ? `Dawn ${timeText(dawn)}, dusk ${timeText(dusk)}: ${spanOfDay(dusk - dawn)} of daylight` : 'No daylight this month'}</div>
}

/** How long until (or since) an in-game moment. `len`: seconds in a day. */
export function untilText(sec: number, len: number) {
  const a = Math.abs(sec)
  const d = Math.floor(a / len), h = Math.floor((a % len) / 3600), mi = Math.floor((a % 3600) / 60)
  const t = d ? `${d} d${h ? ` ${h} h` : ''}` : h ? `${h} h${mi ? ` ${mi} min` : ''}` : `${mi} min`
  return sec < 0 ? `overdue by ${t}` : `${t} left`
}
