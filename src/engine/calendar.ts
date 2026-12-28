// Calendars for the adventuring-day timeline. A calendar is months (name, days), weekday names, a leap rule,
// optional era names. Days are counted from the first day of year 0 ("absolute days"), so negative years work.

export interface CalMonth { name: string; days: number; /** when the sun comes up and goes down, in minutes since midnight. Unset: a quarter and three quarters through the day */ dawn?: number; dusk?: number }
export interface Calendar {
  preset: 'gregorian' | 'tamriel' | 'tamriel13' | 'custom'
  months: CalMonth[]
  /** hours in a day (24 unless set). An hour is always an hour, so only what goes by days follows it */
  dayHours?: number
  weekdays: string[]
  /** leap years: every N years counted from `leapOffset` (both ways), the Gregorian century rule, or none */
  leap: 'every' | 'gregorian' | 'none'
  leapEvery: number
  leapOffset: number
  /** the extra day: added to a month (its index), or -1 for a day of its own after the last month */
  leapMonth: number
  /** name of the extra day when it belongs to no month (no weekday either) */
  leapDayName: string
  /** era names: years after 0 get `eraAfter` (CE), year 0 and before get `eraBefore` (BCE, counting 1, 2, 3… back) */
  eraBefore: string
  eraAfter: string
  /** the absolute day that falls on the first weekday */
  weekdayAnchor: number
}

const TAMRIEL_MONTHS = ['Morning Star', "Sun's Dawn", 'First Seed', "Rain's Hand", 'Second Seed', 'Midyear', "Sun's Height", 'Last Seed', 'Hearthfire', 'Frostfall', "Sun's Dusk", 'Evening Star']
const TAMRIEL_DAYS = ['Sundas', 'Morndas', 'Tirdas', 'Middas', 'Turdas', 'Fredas', 'Loredas']

export const CALENDARS: Record<Exclude<Calendar['preset'], 'custom'>, Calendar> = {
  gregorian: {
    preset: 'gregorian',
    months: [['January', 31], ['February', 28], ['March', 31], ['April', 30], ['May', 31], ['June', 30], ['July', 31], ['August', 31], ['September', 30], ['October', 31], ['November', 30], ['December', 31]].map(([name, days]) => ({ name: name as string, days: days as number })),
    weekdays: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
    leap: 'gregorian', leapEvery: 4, leapOffset: 0, leapMonth: 1, leapDayName: '',
    eraBefore: 'BCE', eraAfter: 'CE',
    // 1 January of year 1 (1 CE) was a Monday; year 0 (1 BCE) was a leap year of 366 days
    weekdayAnchor: 366,
  },
  // The Elder Scrolls (Oblivion / Skyrim): UESP, General:Calendar
  tamriel: {
    preset: 'tamriel',
    months: TAMRIEL_MONTHS.map((name, i) => ({ name, days: [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][i] })),
    weekdays: TAMRIEL_DAYS,
    leap: 'every', leapEvery: 4, leapOffset: 0, leapMonth: 1, leapDayName: '',
    eraBefore: '', eraAfter: '', weekdayAnchor: 0,
  },
  // Homebrew: 13 months of 28 days (4 weeks each), so every month starts on the same weekday; a leap year adds
  // "Cycle's End", a day of its own with no month and no weekday
  tamriel13: {
    preset: 'tamriel13',
    months: [...TAMRIEL_MONTHS, "Year's End"].map((name) => ({ name, days: 28 })),
    weekdays: TAMRIEL_DAYS,
    leap: 'every', leapEvery: 4, leapOffset: 0, leapMonth: -1, leapDayName: "Cycle's End",
    eraBefore: '', eraAfter: '', weekdayAnchor: 0,
  },
}
export const DEFAULT_CALENDAR = CALENDARS.gregorian

const mod = (a: number, n: number) => ((a % n) + n) % n

export function isLeap(c: Calendar, y: number) {
  if (c.leap === 'none') return false
  if (c.leap === 'gregorian') return mod(y, 4) === 0 && (mod(y, 100) !== 0 || mod(y, 400) === 0)
  return c.leapEvery > 0 && mod(y - c.leapOffset, c.leapEvery) === 0
}
const baseLen = (c: Calendar) => c.months.reduce((n, m) => n + Math.max(0, m.days), 0)
/** Days in a year that isn't a leap year. */
export const yearDays = (c: Calendar) => baseLen(c)
export const yearLength = (c: Calendar, y: number) => baseLen(c) + (isLeap(c, y) ? 1 : 0)

/** Leap years in [0, y) for y > 0, or minus those in [y, 0) for y < 0. */
function leapsBefore(c: Calendar, y: number) {
  if (c.leap === 'none') return 0
  // exact counting by formula for the two rules
  const count = (n: number) => {
    // leap years in [0, n) for n >= 0
    if (c.leap === 'gregorian') return Math.ceil(n / 4) - Math.ceil(n / 100) + Math.ceil(n / 400)
    if (c.leapEvery <= 0) return 0
    const first = mod(c.leapOffset, c.leapEvery) // first leap year >= 0
    return n <= first ? 0 : Math.floor((n - 1 - first) / c.leapEvery) + 1
  }
  if (y >= 0) return count(y)
  // years y..-1: shift by a whole number of cycles so they're positive
  const cycle = c.leap === 'gregorian' ? 400 : c.leapEvery
  const k = Math.ceil(-y / cycle) * cycle
  return -(count(k) - count(y + k))
}
/** First day of year y, in absolute days. */
export const yearStart = (c: Calendar, y: number) => y * baseLen(c) + leapsBefore(c, y)

/** Length of a month in year y (with the leap day if it's that month). */
export const monthLength = (c: Calendar, y: number, m: number) => (c.months[m]?.days ?? 0) + (isLeap(c, y) && c.leapMonth === m ? 1 : 0)

/** Absolute day of (year, month index, day 1-based). */
export function absDay(c: Calendar, y: number, m: number, d: number) {
  if (m < 0) return yearStart(c, y) + baseLen(c) // the standalone leap day
  let n = yearStart(c, y)
  for (let i = 0; i < m && i < c.months.length; i++) n += monthLength(c, y, i)
  return n + Math.max(0, d - 1)
}

export interface CalDate { year: number; month: number; /** 1-based; the standalone leap day has month -1 and day 1 */ day: number; weekday: number | null }

export function fromAbs(c: Calendar, abs: number): CalDate {
  const len = Math.max(1, baseLen(c))
  let y = Math.floor(abs / (len + (c.leap === 'none' ? 0 : 1 / Math.max(1, c.leap === 'gregorian' ? 4 : c.leapEvery))))
  while (yearStart(c, y) > abs) y--
  while (yearStart(c, y + 1) <= abs) y++
  let left = abs - yearStart(c, y)
  let m = 0
  for (; m < c.months.length; m++) {
    const l = monthLength(c, y, m)
    if (left < l) break
    left -= l
  }
  if (m >= c.months.length) return { year: y, month: -1, day: 1, weekday: null }
  return { year: y, month: m, day: left + 1, weekday: weekdayOf(c, abs) }
}

/** The weekday index of an absolute day. A leap day of its own has none and doesn't move the week on. */
export function weekdayOf(c: Calendar, abs: number) {
  const n = c.weekdays.length
  if (!n) return null
  let w = abs - c.weekdayAnchor
  if (c.leapMonth < 0) {
    // take out the standalone leap days between the anchor and this day
    const yA = fromAbsYear(c, c.weekdayAnchor), yB = fromAbsYear(c, abs)
    w -= leapsBefore(c, yB) - leapsBefore(c, yA)
  }
  return mod(w, n)
}
const fromAbsYear = (c: Calendar, abs: number) => {
  let y = Math.floor(abs / Math.max(1, baseLen(c)))
  while (yearStart(c, y) > abs) y--
  while (yearStart(c, y + 1) <= abs) y++
  return y
}

/** "1 CE", "44 BCE", or just the number (negative before year 0 when there are no eras). */
export function yearText(c: Calendar, y: number) {
  if (c.eraAfter || c.eraBefore) return y > 0 ? `${y}${c.eraAfter ? ` ${c.eraAfter}` : ''}` : `${1 - y}${c.eraBefore ? ` ${c.eraBefore}` : ''}`
  return `${y}`
}
/** A typed year in the calendar's own terms → the internal year (eras: 44 BCE → -43). */
export const yearFromEra = (y: number, before: boolean) => (before ? 1 - y : y)

const ord = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
export function dateText(c: Calendar, d: CalDate, long = true) {
  if (d.month < 0) return `${c.leapDayName || 'Leap day'}, ${yearText(c, d.year)}`
  const wd = d.weekday != null ? c.weekdays[d.weekday] : ''
  const mn = c.months[d.month]?.name ?? '?'
  return long ? `${wd ? `${wd}, ` : ''}${ord(d.day)} of ${mn}, ${yearText(c, d.year)}` : `${d.day} ${mn}`
}

export const SECONDS_PER_DAY = 86400
/** The shortest and longest a day can be, in hours. The database has the same (private.day_secs). */
export const DAY_HOURS = [2, 100] as const
/** Hours in this calendar's day. */
export const hoursIn = (c: Calendar) => (Number.isInteger(c.dayHours) && c.dayHours! >= DAY_HOURS[0] && c.dayHours! <= DAY_HOURS[1] ? c.dayHours! : 24)
/** Seconds in this calendar's day. */
export const dayLength = (c: Calendar) => hoursIn(c) * 3600
/** Seconds in a day on a character's own clock, which everything it keeps in seconds since day 1 is counted with (fitDay in clock.ts changes it). */
export const dayOf = (c: { clock?: { len?: number } }) => c.clock?.len ?? SECONDS_PER_DAY

/** Dawn and dusk in a month, in seconds since midnight. A leap day of its own (-1) goes with the last month. */
export function sunIn(c: Calendar, month: number): { dawn: number; dusk: number } {
  const len = dayLength(c), m = c.months[month < 0 ? c.months.length - 1 : month]
  const dawn = Math.min(len, Math.max(0, (m?.dawn ?? len / 240) * 60))
  return { dawn, dusk: Math.max(dawn, Math.min(len, (m?.dusk ?? len / 80) * 60)) }
}
/** When dawn is on each day of an adventure that began on `start`: 0 is its first day. */
export const dawnsFrom = (c: Calendar, start: { year: number; month: number; day: number }) => {
  const first = absDay(c, start.year, start.month, start.day)
  return (day: number) => sunIn(c, fromAbs(c, first + day).month).dawn
}
/** What this time of day is called. */
export function partOfDay(c: Calendar, month: number, sec: number) {
  const { dawn, dusk } = sunIn(c, month), hour = dayLength(c) / 24, noon = (dawn + dusk) / 2
  if (dusk <= dawn) return 'Night'
  if (sec >= dawn - hour && sec < Math.min(noon, dawn + hour)) return 'Dawn'
  if (sec >= dusk && sec < dusk + 2 * hour) return 'Dusk'
  return sec < dawn || sec >= dusk ? 'Night' : sec < noon ? 'Morning' : sec < noon + 2 * hour ? 'Midday' : 'Afternoon'
}
/** The same calendar with days of another length: dawn and dusk stay as far through the day as they were. */
export function withDayHours(c: Calendar, hours: number): Calendar {
  const by = hours / hoursIn(c), { dayHours: _was, ...rest } = c
  void _was
  const at = (m: CalMonth, k: 'dawn' | 'dusk') => (m[k] === undefined ? {} : { [k]: Math.round(m[k]! * by) })
  return { ...rest, ...(hours === 24 ? {} : { dayHours: hours }), months: c.months.map((m) => ({ ...m, ...at(m, 'dawn'), ...at(m, 'dusk') })) }
}
/** "9 h 30 min" */
export const spanOfDay = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60); return [h && `${h} h`, m && `${m} min`].filter(Boolean).join(' ') || '0 h' }
export const timeText = (sec: number) => { const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60); return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}` }
