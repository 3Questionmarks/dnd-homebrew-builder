import { mendOver } from './body'
import { fadeOver } from './brew'
import { regainOver } from './regain'
import { tickAttuning } from './attunement'
import { effectDef } from './effects'
import { compute, itemOf } from './compute'
import { tickPowers } from './powers'
import { dawnSpells } from './spells'
import { tickDeck } from './deck'
import type { Character, Registry } from './types'
import { noteEnded, tickTimed } from './timed'
import { dayOpts } from './needs'
import { dawnsFrom, dayLength, dayOf } from './calendar'
import { endOfDay, restCheck } from './daily'
import { settingsOf } from './settings'

// The adventuring-day clock: days since the character's start date, and seconds into the day.

export const clockOf = (c: Character) => c.clock ?? { day: 0, sec: 8 * 3600 }
/** seconds since the start of day 1 */
export const nowOf = (c: Character) => { const k = clockOf(c); return k.day * dayOf(c) + k.sec }
/** A clock that says this many seconds since the start of day 1, with days this long. */
export const clockAt = (seconds: number, len: number): NonNullable<Character['clock']> => {
  const day = Math.floor(seconds / len)
  return { day, sec: seconds - day * len, ...(len === 86400 ? {} : { len }) }
}

/**
 * Days have another length now (Rules, Calendar). The clock keeps its date and time, and so do deadlines; what's
 * counted from the last rest stays as far along as it was. The database does the same to party time.
 */
export function fitDay(c: Character, len: number): Character {
  const old = dayOf(c)
  if (old === len) return c
  // a time past the end of a shorter day is its last moment
  const move = (x: number) => { const k = clockAt(x, old); return k.day * len + Math.min(k.sec, len - 1) }
  const now = nowOf(c), by = move(now) - now, rp = c.restProgress
  return {
    ...c, clock: clockAt(move(now), len), ...(c.lastRestEnd !== undefined || by ? { lastRestEnd: (c.lastRestEnd ?? 8 * 3600) + by } : {}),
    ...(rp?.prevRestEnd !== undefined ? { restProgress: { ...rp, prevRestEnd: rp.prevRestEnd + by } } : {}),
    ...(c.quests ? { quests: c.quests.map((q) => ({ ...q, ...(q.deadline != null ? { deadline: move(q.deadline) } : {}), ...(q.endedAt != null ? { endedAt: move(q.endedAt) } : {}) })) } : {}),
    ...(c.draw ? { draw: { ...c.draw, last: move(c.draw.last) } } : {}),
    ...(c.downtimes ? { downtimes: c.downtimes.map((l) => ({ ...l, from: move(l.from) })) } : {}),
  }
}
/** The same, to the length the character's rules give a day. */
export const fitRules = (c: Character, reg: Registry) => fitDay(c, dayLength(settingsOf(c, reg).calendar))

/**
 * Put the clock right. No time goes by, so what's counted from the last rest (the wait for the next one, days without
 * one) stays as far along as it was.
 */
export function putClock(c: Character, now: number): Character {
  const by = now - nowOf(c), clock = clockAt(now, dayOf(c))
  if (!by) return c
  // someone who has never rested has no wait to keep, and until a day is up nothing else is counted either
  const start = 8 * 3600, last = c.lastRestEnd ?? (now - start >= 86400 || c.daysNoRest ? start : undefined)
  const rp = c.restProgress
  return {
    ...c, clock, ...(last !== undefined ? { lastRestEnd: last + by } : {}), ...(c.draw ? { draw: { ...c.draw, last: c.draw.last + by } } : {}),
    ...(rp?.prevRestEnd !== undefined ? { restProgress: { ...rp, prevRestEnd: rp.prevRestEnd + by } } : {}),
  }
}

/** How many dawns there are in this time. */
function dawnsPast(from: number, by: number, len: number, dawn: (day: number) => number): number {
  const lit = (s: number) => { const d = Math.floor(s / len); return s - d * len < dawn(d) ? d - 1 : d }
  return lit(from + by) - lit(from)
}

/**
 * Move the clock on (rests and New turn use this; they count their own durations). With the Rules options,
 * attuning to an item gets further, magic items get charges back at dawn (with `reg`), and each midnight passed runs the end-of-day checks (Exhaustion for going without rest or food).
 */
/** Uses that come back at dawn: a feature's (`reset: dawn`), and free casts of spells features give */
export function dawnUses(c: Character, reg: Registry): Character {
  const back = compute(c, reg).resources.filter((r) => r.reset === 'dawn' && c.resourcesUsed[r.name])
  if (!back.length) return c
  const used = { ...c.resourcesUsed }
  for (const r of back) delete used[r.name]
  return { ...c, resourcesUsed: used }
}
export function advanceClock(c0: Character, seconds: number, opts?: Record<string, unknown>, reg?: Registry): Character {
  const st = reg && settingsOf(c0, reg), c = st ? fitDay(c0, dayLength(st.calendar)) : c0, by = Math.max(0, Math.round(seconds))
  const clock = clockAt(nowOf(c) + by, dayOf(c)), days = clock.day - clockOf(c).day
  let next: Character = tickAttuning({ ...(st ? tickPowers(c, by, (e) => itemOf(reg!, e), dawnsFrom(st.calendar, st.startDate)) : c), clock }, Math.round(seconds), reg)
  if (reg && st) next = tickDeck(next, nowOf(c), by, reg, dawnsFrom(st.calendar, st.startDate))
  if (reg && st && dawnsPast(nowOf(c), by, dayOf(c), dawnsFrom(st.calendar, st.startDate))) next = dawnUses(dawnSpells(next, reg), reg)
  if (reg) next = fadeOver(mendOver(regainOver(next, nowOf(c), by, reg), nowOf(c), by, reg), by, reg)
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
