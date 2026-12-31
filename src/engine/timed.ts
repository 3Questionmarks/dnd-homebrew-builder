// Durations on hand-set modifiers and set values. They all follow the clock: a new turn is 1 round, a Short Rest
// 1 hour, a Long Rest 8 hours. When a duration runs out the modifier or set value goes.
import { dayOf } from './calendar'
import type { Character, Lasting } from './types'

export type DurUnit = 'round' | 'minute' | 'hour' | 'day'
export interface Dur { n: number; unit: DurUnit; /** what's left: rounds for round/minute/hour, days (part days too) for day */ left: number }

let dayHours = 24, year = { days: 365, months: 12 }
/** Hours in a day, by the rules in use (as setCurrencies does for coins). */
export const setDayHours = (n: number) => { dayHours = n }
/** Rounds in a day of the calendar in use. */
export const roundsPerDay = () => dayHours * ROUNDS.hour
/** Days in the year, and its months, by the rules in use. */
export const setYear = (days: number, months: number) => { year = { days, months: Math.max(1, months) } }
/** An effect's days, months or years in rounds, by the calendar in use. */
export function lastingRounds(l?: Lasting): number | undefined {
  if (!l || !('n' in l) || !(l.n > 0)) return undefined
  const days = l.per === 'day' ? 1 : l.per === 'year' ? year.days : year.days / year.months
  return Math.round(l.n * days * dayHours * ROUNDS.hour)
}

const /** adding up parts of a day isn't exact */ NEARLY = 1e-6
export const ROUNDS: Record<Exclude<DurUnit, 'day'>, number> = { round: 1, minute: 10, hour: 600 }
export const durOf = (n: number, unit: DurUnit): Dur => ({ n, unit, left: unit === 'day' ? n : n * ROUNDS[unit] })

/** "3 days left", "4 min left", "2 rd left" */
export function durLeft(d: Dur) {
  const day = dayHours
  if (d.unit === 'day') {
    const h = Math.ceil(d.left * day - NEARLY), days = Math.floor(h / day)
    return `${[days && `${days} day${days === 1 ? '' : 's'}`, h % day && `${h % day} hr`].filter(Boolean).join(' ')} left`
  }
  const r = d.left
  if (r >= 600 && d.unit === 'hour') return `${Math.ceil(r / 600)} hr left`
  if (r >= 10 && d.unit !== 'round') return `${Math.ceil(r / 10)} min left`
  return `${r} rd left`
}

type Tick = { rounds: number; /** rounds in a day */ day: number }
const tick = (d: Dur, t: Tick): Dur | null => {
  if (!t.rounds) return d
  const left = d.left - (d.unit === 'day' ? t.rounds / t.day : t.rounds)
  return left > NEARLY ? { ...d, left } : null
}

type ModList = Record<string, { amount: number; note: string; dur?: Dur }[]>
const tickList = (rec: ModList | undefined, t: Tick, gone: string[]) => rec && Object.fromEntries(Object.entries(rec).map(([k, l]) => [k, l.flatMap((m) => {
  if (!m.dur) return [m]
  const d = tick(m.dur, t)
  if (!d) { gone.push(m.note ? `${m.note} (${k})` : `a modifier on ${k}`); return [] }
  return [{ ...m, dur: d }]
})]))
const tickSet = (vals: Record<string, number | null> | undefined, durs: Record<string, Dur> | undefined, t: Tick, gone: string[]) => {
  if (!durs) return { vals, durs }
  const v = { ...(vals ?? {}) }, d: Record<string, Dur> = {}
  for (const [k, x] of Object.entries(durs)) {
    if (v[k] == null) continue
    const n = tick(x, t)
    if (n) d[k] = n
    else { v[k] = null; gone.push(`the set value on ${k}`) }
  }
  return { vals: v, durs: d }
}

/**
 * Things that ended by themselves, for the sheet's notices: timed modifiers that ran out, and effects or
 * conditions ended by time or a rest (key e:<id> / c:<id> → why). The change log takes them on its next look.
 */
export const endNotices = { gone: new Set<string>(), ended: new Map<string, string>(), say: new Set<string>(), /** taken back as if they had never been on */ undone: new Set<string>() }
export const noteEnded = (ids: string[], why: string) => { for (const id of ids) endNotices.ended.set(`e:${id}`, why) }

/** Count every timed modifier down; returns the character and what ran out. */
export function tickTimed(c: Character, { rounds }: { rounds: number }): { char: Character; gone: string[] } {
  const t: Tick = { rounds, day: dayOf(c) / 6 }
  const gone: string[] = []
  const sa = c.statAdjust, aa = c.abilityAdjust
  let next = c
  if (sa) {
    const o = tickSet(sa.override, sa.overrideDur, t, gone)
    next = { ...next, statAdjust: { ...sa, others: tickList(sa.others, t, gone), override: o.vals, overrideDur: o.durs } }
  }
  if (aa) {
    const o = tickSet(aa.override, aa.overrideDur, t, gone), mo = tickSet(aa.maxOverride, aa.maxOverrideDur, t, gone)
    next = { ...next, abilityAdjust: { ...aa, others: tickList(aa.others, t, gone), maxOthers: tickList(aa.maxOthers, t, gone), override: o.vals, overrideDur: o.durs, maxOverride: mo.vals, maxOverrideDur: mo.durs } }
  }
  for (const g of gone) endNotices.gone.add(g)
  return { char: next, gone }
}

/** Effects with a duration in rounds count down; those that run out end (with a notice). */
export function tickEffectRounds(c: Character, rounds: number): Character {
  if (rounds <= 0 || !c.effectRounds) return c
  const er = { ...c.effectRounds }, ended: string[] = []
  for (const [id, n] of Object.entries(er)) {
    if (n < 0 || !(c.activeEffects ?? []).includes(id)) continue
    if (n - rounds <= 0) { ended.push(id); delete er[id] } else er[id] = n - rounds
  }
  if (ended.length) noteEnded(ended, 'ended: its duration ran out')
  return { ...c, effectRounds: er, activeEffects: (c.activeEffects ?? []).filter((e) => !ended.includes(e)) }
}

/** How long each rest takes, in hours (Rules: restHoursShort / Long / Full; 1, 8 and 48 by default). */
export function restLength(kind: 'short' | 'long' | 'full', opts: Record<string, unknown>): number {
  const v = opts[{ short: 'restHoursShort', long: 'restHoursLong', full: 'restHoursFull' }[kind]]
  return typeof v === 'number' && v > 0 ? v : { short: 1, long: 8, full: 48 }[kind]
}
