import { tempAt } from './tempGiven'
import { because } from './why'
import { restExtras } from './extras'
import { restRaised } from './restore'
import { restPowers } from './powers'
import { brew } from './brew'
import { advanceClock, nowOf } from './clock'
import { eatFood, markRest } from './daily'
import type { Brewed, Character, Registry, Work } from './types'
import { workHours, workOn, workWithin } from './projects'
import { noteEnded, tickEffectRounds, tickTimed } from './timed'
import { setSources } from './temphp'

// Hour-by-hour Long and Full Rests (a Rules option). When the rest starts, everything it will give back is
// written down as a plan. The plan's points are spread evenly over the rest's hours and handed out down the
// list in order, so whatever is first (Hit Points by default) fills up first. Exhaustion, the limited-rest
// counters and the other end-of-rest steps happen when the rest finishes.

export interface RestItem {
  /** hp | hd | res:<name> */
  k: string
  label: string
  /** how many units the rest gives back: Hit Points, dice or uses */
  units: number
  /** points per unit */
  cost: number
  /** units handed out so far */
  given: number
}

export interface RestProgress {
  kind: 'long' | 'full'
  /** the party rest it's part of, whose hours move with the party, and how long it takes without interruptions */
  party?: string; base?: number
  /** hours rested so far */
  hours: number
  /** hours the rest takes (8 or 48, plus an hour per interruption with the Rules option) */
  total: number
  items: RestItem[]
  interruptions: number
  /** interrupted: the rest is on hold until you resume it or stop it */
  paused?: boolean
  maxHp: number
  /** food still to eat at hour 24 of a Full Rest: inventory uid → how many, and its food value */
  foodLater?: Record<string, number>
  foodLaterValue?: number
  /** when the Long Rest before this one ended (put back if this one is stopped without counting) */
  prevRestEnd?: number
  /** days without a Long Rest when it started, put back in the same way */
  prevDaysNoRest?: number
  /** the end-of-rest steps chosen when it started */
  finish: {
    exhaustion: number
    /** for a Full Rest stopped early that counts as a Long Rest: the levels a Long Rest removes */
    exhAsLong?: number
    partial: boolean
    /** hand-set modifier keys to remove (as in the rest panel) */
    dropMods: string[]
    endEffects: string[]
    /** temp HP: source names to clear, or 'all' */
    temps: string[] | 'all' | null
    brew?: Brewed[]
  }
  /** hours of it that go into projects, the last ones (only in a rest taken alone) */
  work?: Work[]
  /** a Full Rest: hours after which stopping counts as a Long Rest (the Long Rest length), and the hour the second half of the food is eaten */
  longAt?: number
  foodAt?: number
  /** for a Full Rest stopped after 8 hours: what a Long Rest would give, so it can count as one */
  asLong?: { hpGain: number; hdBack: number; resources: string[] }
}

const restName = (rp: RestProgress) => (rp.kind === 'full' ? 'Full Rest' : 'Long Rest')

export const totalPoints = (rp: RestProgress) => rp.items.reduce((n, x) => n + x.units * x.cost, 0)

/** Units each item should have handed out after `hours` hours: the points so far, given down the list in order. */
export function allotted(rp: RestProgress, hours: number): Record<string, number> {
  let left = (totalPoints(rp) * Math.min(hours, rp.total)) / rp.total + 1e-9
  const out: Record<string, number> = {}
  for (const x of rp.items) {
    // Hit Points come back one at a time; dice and uses only once their whole cost is covered
    const n = Math.max(0, Math.min(x.units, Math.floor(left / x.cost)))
    out[x.k] = hours >= rp.total ? x.units : n
    left -= out[x.k] * x.cost
    if (left < 0) left = 0
  }
  return out
}

/** Give out what the hours since the last step have earned (never takes anything back). */
function hand(c: Character, rp: RestProgress, hours: number): { c: Character; rp: RestProgress } {
  const want = allotted(rp, hours)
  let next = { ...c, resourcesUsed: { ...c.resourcesUsed } }
  const items = rp.items.map((x) => {
    const d = Math.max(0, (want[x.k] ?? 0) - x.given)
    if (!d) return x
    if (x.k === 'hp') {
      const cur = next.hp.current ?? rp.maxHp
      const hp = Math.min(rp.maxHp, cur + d)
      next = { ...next, hp: { ...next.hp, current: hp >= rp.maxHp ? null : hp }, deathSaves: undefined }
    } else if (x.k === 'hd') {
      next = { ...next, hitDiceUsed: Math.max(0, (next.hitDiceUsed ?? 0) - d) || undefined }
    } else if (x.k.startsWith('res:')) {
      const name = x.k.slice(4), left = (next.resourcesUsed[name] ?? 0) - d
      if (left > 0) next.resourcesUsed[name] = left; else delete next.resourcesUsed[name]
    }
    return { ...x, given: x.given + d }
  })
  return { c: because(c, next, restName(rp), { max: rp.maxHp }), rp: { ...rp, items } }
}

/** Rest `h` more hours. At the end of the rest, finish it. */
export function restHours(c: Character, h: number, dropMods: (c: Character, keys: Set<string>) => Character, opts?: Record<string, unknown>, reg?: Registry): Character {
  let rp = c.restProgress
  if (!rp || rp.paused) return c
  const from = rp.hours, to = Math.min(rp.total, from + h)
  let next: Character = c
  for (let was = from; to - was > 1e-6;) {
    // an hour at a time; a rest that isn't whole hours ends with part of one
    const hr = Math.min(to, was + 1), hours = hr - was, half: boolean = rp.kind === 'full' && hr >= (rp.foodAt ?? 24)
    was = hr
    const step = hand(next, rp, hr)
    next = step.c; rp = { ...step.rp, hours: hr }
    next = advanceClock(tickEffectRounds(tickTimed(next, { rounds: Math.round(hours * 600) }).char, Math.round(hours * 600)), hours * 3600, opts, reg)
    if (half && rp.foodLaterValue && !rp.foodLater) { next = eatFood(next, rp.foodLaterValue); rp = { ...rp, foodLaterValue: undefined } }
    if (half && rp.foodLater) {
      const eat = rp.foodLater
      next = eatFood(next, rp.foodLaterValue ?? 0)
      next = { ...next, inventory: next.inventory.map((e) => (eat[e.uid] ? { ...e, qty: e.qty - Math.min(e.qty, eat[e.uid]) } : e)).filter((e) => e.qty > 0) }
      rp = { ...rp, foodLater: undefined, foodLaterValue: undefined }
    }
  }
  if (rp.work && reg) next = workOn(next, workWithin(rp.work, rp.total - workHours(rp.work), from, to), reg)
  next = { ...next, restProgress: rp }
  return rp.hours >= rp.total ? finishRest(next, dropMods, undefined, reg) : next
}

/** The end-of-rest steps: Exhaustion, the rest counters, effects and modifiers you chose to end. */
export function finishRest(c: Character, dropMods: (c: Character, keys: Set<string>) => Character, as: 'long' | 'full' = c.restProgress?.kind ?? 'long', reg?: Registry): Character {
  const rp = c.restProgress
  if (!rp) return c
  const f = rp.finish
  let next: Character = dropMods(markRest(restPowers({ ...c, restProgress: undefined }, as), nowOf(c)), new Set(f.dropMods))
  if (f.endEffects.length) {
    noteEnded(f.endEffects, rp.kind === 'full' ? 'ended with the Full Rest' : 'ended with the Long Rest')
    const er = { ...(next.effectRounds ?? {}) }
    for (const id of f.endEffects) delete er[id]
    next = { ...next, activeEffects: (next.activeEffects ?? []).filter((x) => !f.endEffects.includes(x)), effectRounds: er }
  }
  const exh = as === 'long' && rp.kind === 'full' ? f.exhAsLong ?? Math.ceil(f.exhaustion / 2) : f.exhaustion
  if (exh > 0) next = { ...next, exhaustion: Math.max(0, (next.exhaustion ?? 0) - exh) || undefined }
  if (as === 'full') next = { ...next, shortRestsTaken: f.partial ? next.shortRestsTaken : undefined, longRestsTaken: undefined }
  else next = { ...next, shortRestsTaken: f.partial ? next.shortRestsTaken : undefined, longRestsTaken: rp.kind === 'full' ? (next.longRestsTaken ?? 0) + 1 : next.longRestsTaken }
  if (f.temps === 'all') next = { ...next, hp: { ...next.hp, temp: 0 } }
  else if (f.temps?.length) next = { ...next, hp: setSources(next.hp, (next.hp.tempSources ?? []).map((t) => (f.temps!.includes(t.name) ? { ...t, amount: 0 } : t))) }
  const done = restRaised(restExtras(brew(next, f.brew), as), as)
  return because(c, reg ? tempAt(done, reg, 'long') : done, restName(rp), { max: rp.maxHp })
}

/**
 * Stop the rest before its end. A Full Rest of 8 hours or more counts as a Long Rest when you have one left:
 * you get at least a Long Rest's recovery and its end-of-rest steps. Otherwise you keep what you've recovered.
 */
export function stopRest(c: Character, longLeft: boolean, dropMods: (c: Character, keys: Set<string>) => Character, reg?: Registry): Character {
  const rp = c.restProgress
  if (!rp) return c
  if (rp.kind === 'full' && rp.hours >= (rp.longAt ?? 8) && longLeft && rp.asLong) {
    let next: Character = { ...c, resourcesUsed: { ...c.resourcesUsed } }
    const hpGiven = rp.items.find((x) => x.k === 'hp')?.given ?? 0
    const hdGiven = rp.items.find((x) => x.k === 'hd')?.given ?? 0
    const moreHp = Math.max(0, rp.asLong.hpGain - hpGiven)
    if (moreHp) { const cur = next.hp.current ?? rp.maxHp, hp = Math.min(rp.maxHp, cur + moreHp); next = because(next, { ...next, hp: { ...next.hp, current: hp >= rp.maxHp ? null : hp }, deathSaves: undefined }, restName(rp), { max: rp.maxHp }) }
    const moreHd = Math.max(0, rp.asLong.hdBack - hdGiven)
    if (moreHd) next = { ...next, hitDiceUsed: Math.max(0, (next.hitDiceUsed ?? 0) - moreHd) || undefined }
    for (const name of rp.asLong.resources) delete next.resourcesUsed[name]
    return finishRest(next, dropMods, 'long', reg)
  }
  return { ...c, restProgress: undefined, lastRestEnd: rp.prevRestEnd, daysNoRest: rp.prevDaysNoRest }
}

/** Resume after an interruption: with the Rules option, the rest takes an hour longer. */
export const resumeRest = (c: Character, extraHour: boolean): Character =>
  c.restProgress ? { ...c, restProgress: { ...c.restProgress, paused: false, interruptions: c.restProgress.interruptions + 1, total: c.restProgress.total + (extraHour ? 1 : 0) } } : c

/** Move an item up or down the order (items already handed out stay handed out). */
export function moveItem(rp: RestProgress, k: string, by: -1 | 1): RestProgress {
  const i = rp.items.findIndex((x) => x.k === k), j = i + by
  if (i < 0 || j < 0 || j >= rp.items.length) return rp
  const items = rp.items.slice(); [items[i], items[j]] = [items[j], items[i]]
  return { ...rp, items }
}
