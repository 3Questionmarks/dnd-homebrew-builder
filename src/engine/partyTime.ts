import { SECONDS_PER_DAY } from './calendar'
import { nowOf, passTime, putClock } from './clock'
import { ownRestHours } from './needs'
import { restStretch, type RestPart, type RestPlan } from './restPlan'
import { settingsOf } from './settings'
import { skipTime } from './skipTime'
import type { Character, Registry } from './types'

// A campaign has one clock, which moves in numbered steps. Each sheet saves the last step it has been through, next to
// everything that time changes, so it can catch up whenever it's next opened, on any computer, and never twice. A rest
// is a step the player answers, so catching up stops there until they have. online/time.ts runs this.

/** `part`: the stretch of an hour-by-hour rest that went by. `stopped`: broken off after so many hours, in rests from before those */
export interface PartyRest { kind: 'short' | 'long' | 'full'; hours: number; /** food was provided */ fed?: boolean; part?: RestPart; stopped?: number }
/** What a character's player answered when the rest was asked for. */
export type RestAnswer = { as: 'yes'; plan: RestPlan } | { as: 'no' }
export interface PartyStep {
  n: number
  /** set = the clock was put right, and no time went by */
  kind: 'pass' | 'set' | 'rest'
  seconds: number
  /** what the clock said after it */
  clock: number
  rest: PartyRest | null
  /** time that went by to catch up with others whose clock was further on, which can be spent resting */
  gap?: boolean
  /** the characters it was for, by online id. Missing or null = everyone */
  who?: string[] | null
  /** for a rest, what the player's characters answered, by online id. Those who were away aren't in it, and choose when they're back */
  answers?: Record<string, RestAnswer>
  /** the one for the character going through it (clockFor) */
  answer?: RestAnswer
}
/** Some of the party, off on their own with their own clock. */
export interface PartyGroup { id: string; name: string; clock: number; /** they've asked to rejoin the main party */ asking: boolean }
export interface PartyClock {
  id: string
  /** the last step taken */
  step: number
  /** seconds since the adventure's first day began */
  clock: number
  start: { year: number; month: number; day: number }
  /** the steps this player's characters may not have been through */
  steps: PartyStep[]
  /** missing while the database doesn't have groups yet */
  groups?: PartyGroup[]
  /** players asked to go along with a group (`to`: the character), and by whom */
  asks?: { id: string; group: string; to: string; by: string }[]
  /** party time is off: only rests taken together come this way, and each character keeps its own clock */
  own?: boolean
}
/** The party's time as one character (by its online id) goes through it: its group's clock, and only the steps that were for it. */
export function clockFor(t: PartyClock, character: string | undefined, group: string | null | undefined): PartyClock {
  const g = group ? t.groups?.find((x) => x.id === group) : undefined
  if (!g && t.steps.every((s) => !s.who && !s.answers)) return t
  return { ...t, clock: g?.clock ?? t.clock, steps: t.steps.filter((s) => !s.who || (!!character && s.who.includes(character))).map((s) => (character && s.answers?.[character] ? { ...s, answer: s.answers[character] } : s)) }
}

export const clockAt = (seconds: number) => ({ day: Math.floor(seconds / SECONDS_PER_DAY), sec: seconds % SECONDS_PER_DAY })

/** A character starts following the party's clock. No time goes by for it: what it kept in its own time moves along, so a deadline is as far away as it was. */
export function joinTime(c: Character, key: string, t: PartyClock): Character {
  if (t.own) return { ...c, partyTime: { in: key, step: t.step } }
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
export function stepDone(c: Character, s: PartyStep, own = false): Character {
  const { in: key, ahead, rest } = c.partyTime!
  return { ...c, ...(own ? {} : { clock: clockAt(s.clock) }), partyTime: { in: key, step: s.n, ...(rest === s.n && ahead ? { ahead } : {}) } }
}

/** The character has come to a rest its player has to answer: what's counted in turns from here on comes after it. */
const waitAt = (c: Character, s: PartyStep): Character => (c.partyTime!.rest === s.n ? c : { ...c, partyTime: { in: c.partyTime!.in, step: c.partyTime!.step, rest: s.n } })

/** The rests that fit in time that went by to catch up with the others. */
export function restsIn(c: Character, s: PartyStep, reg: Registry): PartyRest[] {
  const o = settingsOf(c, reg).options
  return s.gap ? (['short', 'long', ...(o.fullRests === true ? ['full'] : [])] as PartyRest['kind'][]).map((kind) => ({ kind, hours: ownRestHours(c, reg, kind) })).filter((r) => r.hours * 3600 <= s.seconds) : []
}

/** Whether the player chooses what a step does for them. A rest that was broken off gives nothing, unless rests give back hour by hour. */
const asks = (c: Character, s: PartyStep, reg: Registry) => restsIn(c, s, reg).length > 0 ||
  !!s.rest && !s.answer && !s.rest.part?.from && (s.rest.stopped === undefined || (s.rest.kind !== 'short' && settingsOf(c, reg).options.restHourly === true))

const nextStep = (c: Character, t: PartyClock | null | undefined) => (c.partyTime?.in.startsWith(`${t?.id}:`) ? t?.steps.find((s) => s.n > c.partyTime!.step) : undefined)

/** Whether party time is further on than the character. */
export const isLate = (c: Character, t: PartyClock | null | undefined) => !!nextStep(c, t)
/** Whether the character has been through everything up to this step. */
export const isPast = (c: Character, t: PartyClock, n: number) => c.partyTime!.step >= n || !t.steps.some((s) => s.n > c.partyTime!.step && s.n <= n)

/**
 * What a character has come to that its player has to answer before time goes on for it: a party rest, or time to catch
 * up on that's long enough to rest in (it has no `rest` until the player picks one).
 */
export function restToAnswer(c: Character, t: PartyClock | null | undefined, reg: Registry): PartyStep | undefined {
  const s = nextStep(c, t), p = c.partyTime?.spend
  if (!s || !asks(c, s, reg)) return
  return p?.n === s.n ? { ...s, gap: false, seconds: p.hours * 3600, rest: { kind: p.kind, hours: p.hours } } : s
}

/** Spend the end of the time that went by on a rest. What comes before it goes by now, and the player then answers the rest. */
export const spendOn = (c: Character, s: PartyStep, r: PartyRest, reg: Registry): Character => {
  const next = skipTime(c, s.seconds - r.hours * 3600, reg)
  return { ...next, partyTime: { ...next.partyTime!, rest: s.n, spend: { n: s.n, ...r } } }
}

/** The time goes by for someone who didn't rest. */
export const sitOut = (c: Character, s: PartyStep, reg: Registry, own = false) => stepDone(s.gap ? skipTime(c, s.seconds, reg) : passTime(c, s.seconds, reg), s, own)

export const partOf = (r: PartyRest): RestPart | undefined => r.part ?? (r.stopped !== undefined ? { id: 'stopped', from: 0, to: r.stopped, extra: 0, stopped: true } : undefined)
/** The character rests with the others, as the player picked. */
export const restWith = (c: Character, s: PartyStep, plan: RestPlan, reg: Registry, own = false) => stepDone(restStretch(c, s.seconds, partOf(s.rest!), plan, reg), s, own)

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
    if (s.kind === 'rest') {
      const part = partOf(s.rest!)
      next = s.answer?.as === 'yes' ? restWith(next, s, s.answer.plan, reg, t.own) : part?.from ? stepDone(restStretch(next, s.seconds, part, undefined, reg), s, t.own) : sitOut(next, s, reg, t.own)
      continue
    }
    const counted = Math.min(next.partyTime!.ahead ?? 0, s.seconds), left = (next.partyTime!.ahead ?? 0) - counted
    next = stepDone(skipTime(next, s.seconds, reg, counted), s)
    if (left) next = { ...next, partyTime: { ...next.partyTime!, ahead: left } }
  }
}
