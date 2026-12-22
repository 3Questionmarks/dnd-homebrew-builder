// Durations on hand-set modifiers and set values. Rounds, minutes and hours count down in rounds
// (a new turn = 1 round, a Short Rest = 1 hour, a Long Rest = 8 hours); days count down on rests
// (a Long Rest = 1 day, a Full Rest = 2). When a duration runs out the modifier or set value goes.
import type { Character } from './types'

export type DurUnit = 'round' | 'minute' | 'hour' | 'day'
export interface Dur { n: number; unit: DurUnit; /** what's left: rounds for round/minute/hour, days for day */ left: number }

export const ROUNDS: Record<Exclude<DurUnit, 'day'>, number> = { round: 1, minute: 10, hour: 600 }
export const durOf = (n: number, unit: DurUnit): Dur => ({ n, unit, left: unit === 'day' ? n : n * ROUNDS[unit] })

/** "3 days left", "4 min left", "2 rd left" */
export function durLeft(d: Dur) {
  if (d.unit === 'day') return `${d.left} day${d.left === 1 ? '' : 's'} left`
  const r = d.left
  if (r >= 600 && d.unit === 'hour') return `${Math.ceil(r / 600)} hr left`
  if (r >= 10 && d.unit !== 'round') return `${Math.ceil(r / 10)} min left`
  return `${r} rd left`
}

type Tick = { rounds?: number; days?: number }
const tick = (d: Dur, t: Tick): Dur | null => {
  const by = d.unit === 'day' ? t.days ?? 0 : t.rounds ?? 0
  if (!by) return d
  const left = d.left - by
  return left > 0 ? { ...d, left } : null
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
export const endNotices = { gone: new Set<string>(), ended: new Map<string, string>(), say: new Set<string>() }
export const noteEnded = (ids: string[], why: string) => { for (const id of ids) endNotices.ended.set(`e:${id}`, why) }

/** Count every timed modifier down; returns the character and what ran out. */
export function tickTimed(c: Character, t: Tick): { char: Character; gone: string[] } {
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

/** How much a rest moves the clock. */
export const REST_TICK: Record<'short' | 'long' | 'full', Tick> = { short: { rounds: 600 }, long: { rounds: 4800, days: 1 }, full: { rounds: 28800, days: 2 } }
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
/** What a rest of `hours` counts as for durations: its rounds, and its days (a Long or Full Rest is at least 1 day). */
export function restTick(kind: 'short' | 'long' | 'full', hours: number): Tick {
  const days = Math.floor(hours / 24)
  return { rounds: Math.round(hours * 600), days: kind === 'short' ? days : Math.max(1, days) }
}
