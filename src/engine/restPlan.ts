import { tempAt } from './tempGiven'
import { because } from './why'
import { restExtras } from './extras'
import { restRaised } from './restore'
import { restPowers } from './powers'
import { brew } from './brew'
import { attuneInRest, busyWith, tickAttuning } from './attunement'
import { advanceClock, nowOf, passTime } from './clock'
import { eatFood, markRest } from './daily'
import { effectDef } from './effects'
import { exhRestLevels } from './exhaustion'
import { changeDice } from './classes'
import { compute, itemOf } from './compute'
import { dayOpts, type RestKind } from './needs'
import { hoursOf, projectsOf, workHours, workOn, workWithin } from './projects'
import { restHours, stopRest, type RestItem, type RestProgress } from './restProgress'
import { setSources } from './temphp'
import { noteEnded, tickEffectRounds, tickTimed } from './timed'
import { usedUp } from './unfinished'
import type { Brewed, Character, Registry, Work } from './types'

// What a player picked for a rest, and taking it. In a campaign the plan is sent with the rest, so it can happen to the
// sheet later, on another computer, or an hour at a time: it says what changes, not what the sheet ends up as.

export interface RestPlan {
  kind: RestKind
  /** how long the character rests: less than the others with a feature like Trance */
  hours: number
  /** Hit Points regained, dice included */
  hp: number
  /** Hit Point Dice given back, and spent */
  back: number; spent: number
  /** with dice of several sizes: how many of each are spent */
  spentBy?: Record<string, number>
  exh: number
  /** uses given back, and what one costs in an hour-by-hour rest */
  res: { name: string; n: number; cost: number }[]
  /** hand-set modifiers and effects that end, and the sources of temporary Hit Points that go */
  mods: string[]; effects: string[]; temps: string[] | 'all' | null
  /** food from the character's inventory, and its value with what's provided or from the party. The later half of a Full Rest's is eaten halfway through */
  food?: { eat: Record<string, number>; value: number; later?: Record<string, number>; laterValue?: number }
  /** not enough food for all of it */
  partial: boolean
  /** uses up one of the limited rests */
  counts: boolean
  maxHp: number
  /** work on projects in the hours that aren't slept, at the end of the rest. `after`: hours of it that come after a rest taken alone */
  work?: Work[]; after?: number
  /** inventory uids of what to attune to meanwhile, in that order */
  attune?: string[]
  /** made at the end of it (Cauldron of Rebirth) */
  brew?: Brewed[]
  /** stays up the whole time instead of resting */
  awake?: boolean
  /** for a Full Rest that's stopped after a Long Rest's hours */
  asLong?: { hpGain: number; hdBack: number; resources: string[]; hours: number }
}

/** The character without the hand-set modifiers whose keys are in `drop`. */
export function dropMods(c: Character, drop: Set<string>): Character {
  if (!drop.size) return c
  const keep = <T,>(rec: Record<string, T[]> | undefined, tag: string) => rec && Object.fromEntries(Object.entries(rec).map(([k, l]) => [k, l.filter((_, i) => !drop.has(`mod:${tag}:${k}:${i}`))]).filter(([, l]) => (l as T[]).length))
  const keepSet = <T,>(rec: Record<string, T> | undefined, tag: string) => rec && Object.fromEntries(Object.entries(rec).filter(([k]) => !drop.has(`mod:${tag}:${k}`)))
  const sa = c.statAdjust, aa = c.abilityAdjust
  return {
    ...c,
    statAdjust: sa && { ...sa, others: keep(sa.others, 's'), override: keepSet(sa.override, 'so') },
    abilityAdjust: aa && { ...aa, others: keep(aa.others, 'a'), maxOthers: keep(aa.maxOthers, 'am'), override: keepSet(aa.override, 'ao'), maxOverride: keepSet(aa.maxOverride, 'amo') },
  }
}

const NAMES: Record<RestKind, string> = { short: 'Short Rest', long: 'Long Rest', full: 'Full Rest' }
const used = (c: Character, eat: Record<string, number> | undefined): Character =>
  eat && Object.keys(eat).length ? { ...c, inventory: c.inventory.map((e) => (eat[e.uid] ? { ...e, qty: e.qty - Math.min(e.qty, eat[e.uid]) } : e)).filter((e) => e.qty > 0) } : c

/** Eat what the plan says. `all`: with what's for later. */
function eat(c: Character, p: RestPlan, o: Record<string, unknown>, all: boolean): Character {
  if (!p.food) return c
  let next = used(c, p.food.eat)
  const value = p.food.value + (all ? p.food.laterValue ?? 0 : 0)
  if (all) next = used(next, p.food.later)
  // a Short Rest's food is part of the day's, if it counts at all; a longer rest's covers what was eaten since the last
  if (p.kind === 'short') return o.shortRestFoodCounts === false ? next : { ...eatFood(next, value), foodSinceRest: (c.foodSinceRest ?? 0) + value || undefined }
  return { ...eatFood(next, value), foodSinceRest: undefined }
}

/** The whole rest at once. Its hours go by, unless `still`. */
export const takeRest = (c: Character, p: RestPlan, reg: Registry, still = false): Character => because(c, restNow(c, p, reg, still), NAMES[p.kind], { max: p.maxHp })
function restNow(c0: Character, p: RestPlan, reg: Registry, still: boolean): Character {
  const o = dayOpts(c0, reg), begun = attuneInRest(unfinished(c0, o), p.attune, reg), long = p.kind !== 'short'
  // a rest that moves no clock still gives its hours to attuning
  const c = still ? tickAttuning(begun, p.hours * 3600, reg) : begun
  if (p.awake) return workOn(still ? c : passTime(c, p.hours * 3600, reg), p.work, reg)
  const res = { ...c.resourcesUsed }
  for (const r of p.res) { const left = (res[r.name] ?? 0) - r.n; if (left > 0) res[r.name] = left; else delete res[r.name] }
  let next = dropMods(restPowers({ ...c, resourcesUsed: res }, p.kind), new Set(p.mods))
  const end = p.effects.filter((id) => (c.activeEffects ?? []).includes(id))
  if (end.length) {
    noteEnded(end, `ended with the ${NAMES[p.kind]}`)
    const er = { ...(c.effectRounds ?? {}) }
    for (const id of end) delete er[id]
    next = { ...next, activeEffects: (c.activeEffects ?? []).filter((x) => !end.includes(x)), effectRounds: er }
  }
  // the days it covers count as rested, and the food eaten feeds them
  if (long) next = markRest(next, nowOf(next) + (still ? 0 : p.hours * 3600))
  next = eat(next, p, o, true)
  if (!still) next = advanceClock(tickEffectRounds(tickTimed(next, { rounds: Math.round(p.hours * 600) }).char, Math.round(p.hours * 600)), p.hours * 3600, o, reg)
  const hp = Math.min(p.maxHp, (next.hp.current ?? p.maxHp) + p.hp)
  next = { ...next, hp: { ...next.hp, current: hp >= p.maxHp ? null : hp } }
  next = changeDice(next, reg, p.back, p.spent, p.spentBy)
  if (long && hp > 0) next = { ...next, deathSaves: undefined }
  if (p.exh > 0) next = { ...next, exhaustion: Math.max(0, (next.exhaustion ?? 0) - p.exh) || undefined }
  // the limits; without enough food your Short Rests don't come back
  if (p.kind === 'short' && p.counts) next = { ...next, shortRestsTaken: (c.shortRestsTaken ?? 0) + 1 }
  if (long) next = { ...next, shortRestsTaken: p.partial ? c.shortRestsTaken : undefined, longRestsTaken: p.kind === 'full' ? undefined : o.fullRests === true && p.counts ? (c.longRestsTaken ?? 0) + 1 : c.longRestsTaken }
  if (p.temps === 'all') next = { ...next, hp: { ...next.hp, temp: 0 } }
  else if (p.temps?.length) next = { ...next, hp: setSources(next.hp, (next.hp.tempSources ?? []).map((t) => (p.temps!.includes(t.name) ? { ...t, amount: 0 } : t))) }
  next = tempAt(restRaised(restExtras(brew(next, p.brew), p.kind), p.kind), reg, long ? 'long' : 'short')
  return workOn(p.after && !still ? passTime(next, p.after * 3600, reg) : next, p.work, reg)
}

/** Start an hour-by-hour rest: the plan is written down, and handed out as the hours pass. `party`: the party rest it belongs to. */
export function startRest(c0: Character, p: RestPlan, reg: Registry, party?: string): Character {
  const o = dayOpts(c0, reg), c = attuneInRest(unfinished(c0, o), p.attune, reg), items: RestItem[] = []
  // Hit Points: 1 point for each quarter of your maximum, coming back a few at a time
  if (p.hp > 0) items.push({ k: 'hp', label: 'Hit Points', units: p.hp, cost: 4 / Math.max(1, p.maxHp), given: 0 })
  if (p.back > 0) items.push({ k: 'hd', label: 'Hit Point Dice', units: p.back, cost: 1, given: 0 })
  for (const r of p.res) items.push({ k: `res:${r.name}`, label: r.name, units: r.n, cost: r.cost, given: 0 })
  const order = c.restOrder ?? ['hp'], rank = (k: string) => { const i = order.indexOf(k); return i < 0 ? order.length : i }
  let next = eat(changeDice(c, reg, 0, p.spent, p.spentBy), p, o, false)
  next = markRest(next, nowOf(next) + p.hours * 3600)
  // a Long Rest uses one of your limited Long Rests when it starts
  if (p.kind === 'long' && o.fullRests === true && p.counts) next = { ...next, longRestsTaken: (c.longRestsTaken ?? 0) + 1 }
  const rp: RestProgress = {
    kind: p.kind === 'full' ? 'full' : 'long', hours: 0, total: p.hours, ...(party ? { party, base: p.hours } : {}),
    longAt: p.kind === 'full' ? p.asLong?.hours ?? 8 : undefined, foodAt: p.kind === 'full' ? Math.max(1, Math.floor(p.hours / 2)) : undefined,
    items: items.map((x, i) => ({ x, i })).sort((a, b) => rank(a.x.k) - rank(b.x.k) || a.i - b.i).map(({ x }) => x), interruptions: 0, maxHp: p.maxHp,
    foodLater: p.food?.later, foodLaterValue: p.food?.laterValue, prevRestEnd: c.lastRestEnd, prevDaysNoRest: c.daysNoRest,
    finish: { exhaustion: p.exh, exhAsLong: Math.min(p.exh, exhRestLevels(o, 'long')), partial: p.partial, dropMods: p.mods, endEffects: p.effects, temps: p.temps, ...(p.brew ? { brew: p.brew } : {}) },
    asLong: p.asLong, ...(p.work && !party ? { work: p.work } : {}),
  }
  return { ...next, restProgress: rp }
}

/** A rest that was still under way stops when another one starts. */
const unfinished = (c: Character, o: Record<string, unknown>) => stopRest(c, longRestLeft(c, o), dropMods)

/** Whether a Full Rest that's stopped can still count as a Long Rest. */
export const longRestLeft = (c: Character, o: Record<string, unknown>) => o.fullRests !== true || (c.longRestsTaken ?? 0) < (typeof o.longRestsPerFull === 'number' ? o.longRestsPerFull : 5)

/** Part of a rest taken together: from and to in hours, `extra` added by interruptions, and whether it was broken off there. */
export interface RestPart { id: string; from: number; to: number; extra: number; stopped: boolean }

/**
 * A stretch of a rest the party takes together goes by. `plan` starts it. Someone who needs fewer hours finishes early
 * and spends the others awake; without a plan or a rest that was started, the time only passes.
 */
export function restStretch(c: Character, seconds: number, part: RestPart | undefined, plan: RestPlan | undefined, reg: Registry, hours = 0): Character {
  const end = nowOf(c) + seconds
  let next = c
  // work goes into the rest's last hours, also for someone who has finished resting by then
  if (plan) next = { ...next, restWork: part && plan.work?.length ? { rest: part.id, at: Math.max(0, hours - workHours(plan.work)), work: plan.work } : undefined }
  if (!part) { if (plan) next = takeRest(c, plan, reg) } else {
    if (plan) next = plan.awake ? attuneInRest(unfinished(next, dayOpts(next, reg)), plan.attune, reg) : startRest(next, plan, reg, part.id)
    const rp = next.restProgress
    if (rp && rp.party === part.id) {
      next = { ...next, restProgress: { ...rp, total: (rp.base ?? rp.total) + part.extra, interruptions: part.extra } }
      next = restHours(next, seconds / 3600, dropMods, dayOpts(next, reg), reg)
      if (part.stopped) next = stopRest(next, longRestLeft(next, dayOpts(next, reg)), dropMods, reg)
    }
  }
  const left = end - nowOf(next)
  if (left > 0) next = passTime(next, left, reg)
  const w = next.restWork
  if (!part || !w) return next
  if (w.rest === part.id) next = workOn(next, workWithin(w.work, w.at, part.from, part.to), reg)
  return w.rest !== part.id || part.stopped || part.to >= w.at + workHours(w.work) ? { ...next, restWork: undefined } : next
}

/** What changed on a sheet over a rest, in words. */
export function restResult(was: Character, now: Character, reg: Registry): string[] {
  const out: string[] = [], hp = (c: Character) => c.hp.current ?? compute(c, reg).stat('hp'), a = hp(was), b = hp(now)
  if (a !== b) out.push(`Hit Points: ${a} → ${b}`)
  const left = (c: Character) => c.level - (c.hitDiceUsed ?? 0)
  if (left(was) !== left(now)) out.push(`Hit Point Dice left: ${left(was)} → ${left(now)}`)
  if ((was.exhaustion ?? 0) !== (now.exhaustion ?? 0)) out.push(`Exhaustion: ${was.exhaustion ?? 0} → ${now.exhaustion ?? 0}`)
  for (const [k, n] of Object.entries(was.resourcesUsed)) { const back = n - (now.resourcesUsed[k] ?? 0); if (back > 0) out.push(`${k}: ${back} use${back === 1 ? '' : 's'} back`) }
  if (was.hp.temp > now.hp.temp) out.push(`Temporary Hit Points: ${was.hp.temp} → ${now.hp.temp}`)
  const ended = (was.activeEffects ?? []).filter((e) => !(now.activeEffects ?? []).includes(e)).map((e) => effectDef(reg, e)?.name ?? e)
  if (ended.length) out.push(`Ended: ${ended.join(', ')}`)
  const ate = was.inventory.flatMap((e) => { const n = e.qty - (now.inventory.find((x) => x.uid === e.uid)?.qty ?? 0), it = itemOf(reg, e); return n > 0 && it?.food ? [`${n} × ${it.name}`] : [] })
  const made = now.inventory.filter((e) => e.fades !== undefined && !was.inventory.some((x) => x.uid === e.uid))
  if (made.length) out.push(`Brewed: ${made.map((e) => itemOf(reg, e)?.name).join(', ')}`)
  if (ate.length) out.push(`Eaten: ${ate.join(', ')}`)
  const bond = now.inventory.filter((e) => e.attuned && was.inventory.some((x) => x.uid === e.uid && !x.attuned)).map((e) => itemOf(reg, e)?.name ?? '')
  if (bond.length) out.push(`Attuned to: ${bond.join(', ')}`)
  const learnt = was.inventory.filter((e) => e.unid && !e.unid.done && now.inventory.some((x) => x.uid === e.uid && (!x.unid || x.unid.done)))
  if (learnt.length) out.push(`Identified: ${learnt.map((e) => itemOf(reg, e)?.name).join(', ')}`)
  for (const a of busyWith(now)) if (a.done > (was.settings?.attuning?.find((x) => x.uid === a.uid)?.done ?? 0)) out.push(`${a.identify ? 'Identifying' : 'Attuning to'} ${a.name}: ${hoursOf(a.done / 3600)} of ${hoursOf(a.need / 3600)} hours`)
  for (const x of projectsOf(now)) {
    const a = projectsOf(was).find((y) => y.id === x.id)
    if (!a || x.done <= a.done) continue
    const used = (x.materials ?? []).flatMap((m) => { const y = a.materials?.find((z) => z.id === m.id), n = usedUp(x, m) - (y ? usedUp(a, y) : 0); return n > 0 && m.name ? [`${n} × ${m.name}`] : [] })
    out.push(`${x.name || 'Project'}: ${hoursOf(a.done)} → ${hoursOf(x.done)} of ${hoursOf(x.hours)} hours${used.length ? `, using ${used.join(', ')}` : ''}`)
  }
  return out
}

/** How many uses of a resource a rest gives back (null: all of them, 0: none). "short rest (1) / long rest" = 1 on a Short Rest. */
export function restRegain(reset: string | undefined, kind: RestKind): number | null {
  const r = (reset ?? '').toLowerCase()
  if (kind === 'full') return r.includes('full') || r.includes('long') || r.includes('short') ? null : 0
  if (kind === 'long') return r.includes('long') || r.includes('short') ? null : 0
  if (!r.includes('short')) return 0
  const n = r.match(/short rest\s*\((\d+)\)/)
  return n ? +n[1] : null
}
