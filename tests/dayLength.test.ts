import { describe, expect, it } from 'vitest'
import { CALENDARS, dawnsFrom, dayLength, partOfDay, sunIn, withDayHours, type Calendar } from '../src/engine/calendar'
import { clockAt, fitDay, nowOf, passTime } from '../src/engine/clock'
import { goDays, planDays } from '../src/engine/downtime'
import { buildRegistry } from '../src/engine/loader'
import { catchUp, type PartyClock } from '../src/engine/partyTime'
import type { Character, Registry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const H = 3600, base = buildRegistry(), g = CALENDARS.gregorian, START = { year: 1492, month: 2, day: 5 }
const months = (m: number, sun: { dawn?: number; dusk?: number }): Calendar => ({ ...g, months: g.months.map((x, i) => (i === m ? { ...x, ...sun } : x)) })
const reg = (calendar: Calendar, options: Record<string, unknown> = {}): Registry => ({ ...base, campaign: { name: 'C', values: { calendar, options } as never, required: ['calendar', 'option.foodRule', 'option.noRestExhaustion'], time: { id: 'clock1', start: START } } })
const char = (p: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), hp: { current: 10, temp: 0 }, clock: { day: 2, sec: 10 * H }, lastRestEnd: 2 * 24 * H + 8 * H, ...p })

describe('dawn and dusk', () => {
  it('are a quarter and three quarters through the day unless they are set', () => {
    expect(sunIn(g, 0)).toEqual({ dawn: 6 * H, dusk: 18 * H })
    expect(sunIn({ ...g, dayHours: 40 }, 0)).toEqual({ dawn: 10 * H, dusk: 30 * H })
    expect(sunIn(months(5, { dawn: 270, dusk: 1290 }), 5)).toEqual({ dawn: 4.5 * H, dusk: 21.5 * H })
  })
  it('stay as far through the day when its length changes', () => {
    const c = withDayHours(months(5, { dawn: 300, dusk: 1260 }), 48)
    expect(c.dayHours).toBe(48); expect(c.months[5]).toMatchObject({ dawn: 600, dusk: 2520 }); expect(c.months[0].dawn).toBeUndefined()
    expect(withDayHours(c, 24)).toEqual(months(5, { dawn: 300, dusk: 1260 }))
  })
  it('give the times of day their names, as before with the usual ones', () => {
    const was = (h: number) => (h < 5 ? 'Night' : h < 7 ? 'Dawn' : h < 12 ? 'Morning' : h < 14 ? 'Midday' : h < 18 ? 'Afternoon' : h < 20 ? 'Dusk' : 'Night')
    for (let h = 0; h < 24; h += 0.5) expect(partOfDay(g, 0, h * H), `${h}`).toBe(was(h))
    expect(partOfDay(months(0, { dawn: 600, dusk: 600 }), 0, 12 * H)).toBe('Night')
  })
  it('a length that makes no sense is 24 hours', () => { for (const h of [0, 1, 101, 7.5, NaN]) expect(dayLength({ ...g, dayHours: h })).toBe(86400) })
})

describe('items that come back at dawn', () => {
  const wand = { uid: 'w', itemId: 'x', qty: 1, equipped: true, spent: { p: { n: 1, per: 'dawn' as const } } }
  const spent = (c: Character) => !!c.inventory[0].spent
  it('follow the month', () => {
    const cal = months(2, { dawn: 9 * 60 }), c = char({ clock: { day: 2, sec: 5 * H }, inventory: [wand] as never })
    expect(spent(passTime(c, 3 * H, reg(cal)))).toBe(true); expect(spent(passTime(c, 4 * H, reg(cal)))).toBe(false); expect(spent(passTime(c, H, reg(g)))).toBe(false)
    // day 0 is 5 March, so April's first is day 27
    expect(dawnsFrom(cal, START)(26)).toBe(9 * H); expect(dawnsFrom(cal, START)(27)).toBe(6 * H)
  })
  it('follow the length of the day', () => {
    const r = reg({ ...g, dayHours: 40 }), c = passTime(char({ clock: { day: 2, sec: 12 * H, len: 40 * H }, inventory: [wand] as never }), 37 * H, r)
    expect(c.clock).toEqual({ day: 3, sec: 9 * H, len: 40 * H }); expect(spent(c)).toBe(true); expect(spent(passTime(c, H, r))).toBe(false)
  })
})

describe('days of another length', () => {
  const r30 = reg({ ...g, dayHours: 30 })
  it('change nothing for days of 24 hours', () => { const c = char(); expect(fitDay(c, 86400)).toBe(c); expect(passTime(c, 20 * H, reg(g)).clock).toEqual({ day: 3, sec: 6 * H }) })
  it('keep the date and time, deadlines, and how long ago the last rest was', () => {
    const c = char({ quests: [{ id: 'q', name: 'Q', objectives: [], status: 'active', deadline: 5 * 86400 + 12 * H }], downtimes: [{ id: 'd', from: 86400 + H, total: 3, done: 1 }] as never }), n = fitDay(c, 30 * H)
    expect(n.clock).toEqual({ day: 2, sec: 10 * H, len: 30 * H }); expect(nowOf(n) - n.lastRestEnd!).toBe(2 * H)
    expect(n.quests![0].deadline).toBe(5 * 30 * H + 12 * H); expect(n.downtimes![0].from).toBe(31 * H)
    expect(fitDay(n, 86400)).toEqual(c)
  })
  it('a time past the end of a shorter day is its last moment', () => { expect(fitDay(char({ clock: { day: 2, sec: 23 * H } }), 20 * H).clock).toEqual({ day: 2, sec: 20 * H - 1, len: 20 * H }) })
  it('midnight comes when the day is over', () => {
    const c = passTime(char(), 19 * H, r30)
    expect(c.clock).toEqual({ day: 2, sec: 29 * H, len: 30 * H }); expect(passTime(c, H, r30).clock).toEqual({ day: 3, sec: 0, len: 30 * H })
  })
  it('downtime goes by whole days, and resting each night keeps up with them', () => {
    const r = reg({ ...g, dayHours: 40 }, { noRestExhaustion: 'flat' }), c = goDays(planDays(char({ clock: { day: 2, sec: 10 * H, len: 40 * H }, lastRestEnd: 88 * H }), 'd', 3, { rest: true, food: 'none' }, r), 'd', 3, r)
    expect(c.clock).toEqual({ day: 5, sec: 10 * H, len: 40 * H }); expect(c.exhaustion).toBeUndefined(); expect(c.lastRestEnd).toBeLessThanOrEqual(nowOf(c))
  })
  it('party time takes a character to its date and time, downtime included', () => {
    const at = 2 * 30 * H + 10 * H, t: PartyClock = { id: 'clock1', step: 2, clock: at + 5 * H + 60 * H, start: START, steps: [
      { n: 1, kind: 'pass', seconds: 5 * H, clock: at + 5 * H, rest: null },
      { n: 2, kind: 'rest', seconds: 60 * H, clock: at + 65 * H, rest: { kind: 'downtime', hours: 48, part: { id: 'p', from: 0, to: 48, extra: 0, stopped: false } }, answer: { as: 'no' } }] }
    const c = catchUp(char({ partyTime: { in: 'clock1:5', step: 0 } }), 'clock1:5', t, 0, r30)
    expect(c.clock).toEqual({ day: 4, sec: 15 * H, len: 30 * H }); expect(c.clock).toEqual(clockAt(t.clock, 30 * H))
    expect(c.downtimes![0]).toMatchObject({ from: at + 5 * H, done: 2, over: true })
  })
})
