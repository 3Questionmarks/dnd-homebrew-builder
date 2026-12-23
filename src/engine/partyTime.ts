import { SECONDS_PER_DAY } from './calendar'
import { nowOf, passTime, putClock } from './clock'
import { settingsOf } from './settings'
import { skipTime } from './skipTime'
import type { Character, Registry } from './types'

// A campaign has one clock, which moves in numbered steps. Each sheet saves the last step it has been through, next to
// everything that time changes, so it can catch up whenever it's next opened, on any computer, and never twice. A rest
// is a step the player answers, so catching up stops there until they have. online/time.ts runs this.

export interface PartyRest { kind: 'short' | 'long' | 'full'; hours: number; /** broken off after so many hours */ stopped?: number }
export interface PartyStep {
  n: number
  /** set = the clock was put right, and no time went by */
  kind: 'pass' | 'set' | 'rest'
  seconds: number
  /** what the clock said after it */
  clock: number
  rest: PartyRest | null
}
export interface PartyClock {
  id: string
  /** the last step taken */
  step: number
  /** seconds since the adventure's first day began */
  clock: number
  start: { year: number; month: number; day: number }
  /** the steps this player's characters may not have been through */
  steps: PartyStep[]
}

export const clockAt = (seconds: number) => ({ day: Math.floor(seconds / SECONDS_PER_DAY), sec: seconds % SECONDS_PER_DAY })

/** A character starts following the party's clock. No time goes by for it: what it kept in its own time moves along, so a deadline is as far away as it was. */
export function joinTime(c: Character, key: string, t: PartyClock): Character {
  const by = t.clock - nowOf(c), at = (x: number | undefined) => (x === undefined ? undefined : x + by)
  return {
    ...c, clock: clockAt(t.clock), partyTime: { in: key, step: t.step }, lastRestEnd: (c.lastRestEnd ?? 8 * 3600) + by,
    ...(c.quests ? { quests: c.quests.map((q) => ({ ...q, ...(q.deadline !== undefined ? { deadline: at(q.deadline) } : {}), ...(q.endedAt !== undefined ? { endedAt: at(q.endedAt) } : {}) })) } : {}),
    ...(c.restProgress ? { restProgress: { ...c.restProgress, prevRestEnd: at(c.restProgress.prevRestEnd) } } : {}),
  }
}

/**
 * This step is behind the character now. A rest is new time, so turns counted before it no longer matter; those taken
 * while it waited for an answer come after it, and still do.
 */
export function stepDone(c: Character, s: PartyStep): Character {
  const { in: key, ahead, rest } = c.partyTime!
  return { ...c, clock: clockAt(s.clock), partyTime: { in: key, step: s.n, ...(rest === s.n && ahead ? { ahead } : {}) } }
}

/** The character has come to a rest its player has to answer: what's counted in turns from here on comes after it. */
const waitAt = (c: Character, s: PartyStep): Character => (c.partyTime!.rest === s.n ? c : { ...c, partyTime: { in: c.partyTime!.in, step: c.partyTime!.step, rest: s.n } })

/** Whether the player chooses what a rest does for them. One broken off gives nothing, unless rests give back hour by hour. */
const asks = (c: Character, s: PartyStep, reg: Registry) =>
  !!s.rest && (s.rest.stopped === undefined || (s.rest.kind !== 'short' && settingsOf(c, reg).options.restHourly === true))

const nextStep = (c: Character, t: PartyClock | null | undefined) => (c.partyTime?.in.startsWith(`${t?.id}:`) ? t?.steps.find((s) => s.n > c.partyTime!.step) : undefined)

/** The party rest a character has come to, which its player has to answer before time goes on for it. */
export const restToAnswer = (c: Character, t: PartyClock | null | undefined, reg: Registry) => { const s = nextStep(c, t); return s && asks(c, s, reg) ? s : undefined }

/** The hours of a party rest go by for someone who didn't rest. */
export const sitOut = (c: Character, s: PartyStep, reg: Registry) => stepDone(passTime(c, s.seconds, reg), s)

/**
 * Take a character through the steps it hasn't been through, up to `until`, or a rest its player has to answer.
 * `saved` is the step its online copy says (null = that copy hasn't joined in): behind that, this copy is an old one,
 * and has to be brought up to date first.
 */
export function catchUp(c: Character, key: string, t: PartyClock, saved: number | null, reg: Registry, until = Infinity): Character {
  if (c.partyTime?.in !== key) return saved === null ? joinTime(c, key, t) : c
  if (saved !== null && c.partyTime.step < saved) return c
  let next = c
  for (;;) {
    const s = nextStep(next, t)
    if (!s || s.n > until) return next
    if (asks(next, s, reg)) return waitAt(next, s)
    if (s.kind === 'set') { next = { ...putClock(next, s.clock), clock: clockAt(s.clock), partyTime: { ...next.partyTime!, step: s.n } }; continue }
    if (s.kind === 'rest') { next = sitOut(next, s, reg); continue }
    const counted = Math.min(next.partyTime!.ahead ?? 0, s.seconds), left = (next.partyTime!.ahead ?? 0) - counted
    next = stepDone(skipTime(next, s.seconds, reg, counted), s)
    if (left) next = { ...next, partyTime: { ...next.partyTime!, ahead: left } }
  }
}
