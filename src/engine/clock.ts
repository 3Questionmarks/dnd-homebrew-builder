import { tickAttuning } from './attunement'
import { effectDef } from './effects'
import { itemOf } from './compute'
import { tickPowers } from './powers'
import type { Character, Registry } from './types'
import { noteEnded, tickTimed } from './timed'
import { dayOpts } from './needs'
import { SECONDS_PER_DAY } from './calendar'
import { endOfDay, restCheck } from './daily'

// The adventuring-day clock: days since the character's start date, and seconds into the day.

export const clockOf = (c: Character) => c.clock ?? { day: 0, sec: 8 * 3600 }
/** seconds since the start of day 1 */
export const nowOf = (c: Character) => { const k = clockOf(c); return k.day * SECONDS_PER_DAY + k.sec }

/**
 * Put the clock right. No time goes by, so what's counted from the last rest (the wait for the next one, days without
 * one) stays as far along as it was.
 */
export function putClock(c: Character, now: number): Character {
  const by = now - nowOf(c), clock = { day: Math.floor(now / SECONDS_PER_DAY), sec: now - Math.floor(now / SECONDS_PER_DAY) * SECONDS_PER_DAY }
  if (!by) return c
  // someone who has never rested has no wait to keep, and until a day is up nothing else is counted either
  const start = 8 * 3600, last = c.lastRestEnd ?? (now - start >= SECONDS_PER_DAY || c.daysNoRest ? start : undefined)
  const rp = c.restProgress
  return {
    ...c, clock, ...(last !== undefined ? { lastRestEnd: last + by } : {}),
    ...(rp?.prevRestEnd !== undefined ? { restProgress: { ...rp, prevRestEnd: rp.prevRestEnd + by } } : {}),
  }
}

/**
 * Move the clock on (rests and New turn use this; they count their own durations). With the Rules options,
 * attuning to an item gets further, magic items get charges back at dawn (with `reg`), and each midnight passed runs the end-of-day checks (Exhaustion for going without rest or food).
 */
export function advanceClock(c: Character, seconds: number, opts?: Record<string, unknown>, reg?: Registry): Character {
  const k = clockOf(c)
  const total = k.sec + Math.max(0, Math.round(seconds))
  const days = Math.floor(total / SECONDS_PER_DAY)
  let next: Character = tickAttuning({ ...(reg ? tickPowers(c, Math.round(seconds), (e) => itemOf(reg, e)) : c), clock: { day: k.day + days, sec: total % SECONDS_PER_DAY } }, Math.round(seconds))
  if (opts) {
    for (let d = 0; d < days; d++) next = endOfDay(next, opts)
    next = restCheck(next, nowOf(next), opts)
  }
  return next
}

/**
 * Let time pass by hand: the clock moves, and effects and modifiers with a duration in rounds, minutes or hours count
 * down. `counted` seconds of it were already taken off those durations, turn by turn (party time).
 */
export function passTime(c: Character, seconds: number, reg: Registry, counted = 0): Character {
  const rounds = Math.floor(Math.max(0, seconds - counted) / 6)
  let next = advanceClock(c, seconds, dayOpts(c, reg), reg)
  if (rounds > 0) {
    next = tickTimed(next, { rounds }).char
    const er = { ...(next.effectRounds ?? {}) }, ended: string[] = []
    for (const [id, n] of Object.entries(er)) {
      if (n < 0 || !(next.activeEffects ?? []).includes(id)) continue
      if (n - rounds <= 0) { ended.push(id); delete er[id] } else er[id] = n - rounds
    }
    // effects that last until your next turn end once a round has gone by
    const turnly = new Set((next.activeEffects ?? []).filter((e) => effectDef(reg, e)?.untilTurn))
    const tEnd = (next.activeEffects ?? []).filter((e) => turnly.has(e))
    noteEnded(ended, 'ended: its duration ran out')
    noteEnded(tEnd, 'ended: a round went by')
    next = { ...next, effectRounds: er, activeEffects: (next.activeEffects ?? []).filter((e) => !ended.includes(e) && !turnly.has(e)) }
  }
  return next
}
