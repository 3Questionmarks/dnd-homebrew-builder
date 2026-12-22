import { describe, expect, it } from 'vitest'
import { absDay, CALENDARS, dateText, fromAbs, isLeap, weekdayOf, yearLength, yearText } from '../src/engine/calendar'

const g = CALENDARS.gregorian, t13 = CALENDARS.tamriel13
describe('calendars', () => {
  it('Gregorian weekdays and leap years', () => {
    // 22 December 2026 is a Tuesday
    expect(g.weekdays[weekdayOf(g, absDay(g, 2026, 11, 22))!]).toBe('Tuesday')
    expect(g.weekdays[weekdayOf(g, absDay(g, 2000, 0, 1))!]).toBe('Saturday')
    expect(isLeap(g, 1900)).toBe(false); expect(isLeap(g, 2000)).toBe(true)
    expect(yearLength(g, 2024)).toBe(366)
  })
  it('round trips and eras', () => {
    for (const a of [-800000, -1, 0, 1, 365, 366, 740000]) { const d = fromAbs(g, a); expect(absDay(g, d.year, d.month, d.day)).toBe(a) }
    expect(yearText(g, 0)).toBe('1 BCE'); expect(yearText(g, -43)).toBe('44 BCE'); expect(yearText(g, 5)).toBe('5 CE')
  })
  it("13 months with Cycle's End", () => {
    expect(yearLength(t13, 0)).toBe(365); expect(yearLength(t13, 1)).toBe(364)
    const ce = fromAbs(t13, 364)
    expect(ce.month).toBe(-1); expect(dateText(t13, ce)).toContain("Cycle's End")
    // every year starts on the same weekday
    expect(weekdayOf(t13, absDay(t13, 1, 0, 1))).toBe(weekdayOf(t13, absDay(t13, 0, 0, 1)))
    expect(weekdayOf(t13, absDay(t13, -3, 0, 1))).toBe(weekdayOf(t13, absDay(t13, 9, 0, 1)))
    for (const a of [-5000, -1, 364, 365, 3000]) { const d = fromAbs(t13, a); if (d.month >= 0) expect(absDay(t13, d.year, d.month, d.day)).toBe(a) }
  })
})
