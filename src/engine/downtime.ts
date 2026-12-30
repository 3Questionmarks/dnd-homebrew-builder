import { dayOf } from './calendar'
import { fitRules, nowOf, passTime } from './clock'
import { costCp, pay } from './coins'
import { eatFood, markRest } from './daily'
import { workOn } from './projects'
import { exhRestLevels } from './exhaustion'
import { autoPickFood, foodsOf } from './foods'
import { dayOpts, ownRestHours } from './needs'
import { nightRecovery } from './nightRest'
import { dropMods, longRestLeft } from './restPlan'
import { stopRest } from './restProgress'
import { endNotices } from './timed'
import type { Character, DowntimeLog, DowntimePlan, Registry } from './types'

// Downtime: whole days that go by one at a time, resting each night and eating as the player picked. Each character
// keeps a log of it, with a page of notes for each day, until the player has put those where they want them.

/** For someone who takes no part: the days pass, and that's all. */
export const NO_PLAN: DowntimePlan = { rest: false, food: 'none' }
/** What bought food is, and what it costs. Undefined when there's none in the books that are switched on. */
export function rationsOf(reg: Registry) {
  const it = reg.items.rations, cp = costCp(it?.cost)
  return it?.food && cp !== undefined ? { name: it.name, food: it.food, cp } : undefined
}
const needOf = (o: Record<string, unknown>) => (o.foodRule === true && typeof o.foodPerRest === 'number' && o.foodPerRest >= 0 ? o.foodPerRest : 0)
/** What a day's food costs when it's bought, in copper. */
export const dayCost = (c: Character, reg: Registry) => { const r = rationsOf(reg); return r ? Math.ceil(needOf(dayOpts(c, reg)) / r.food) * r.cp : 0 }

/** Get a day's food the way the plan says. `day`: which one of this stretch, from 1. */
function feed(c: Character, plan: DowntimePlan, reg: Registry, need: number, day: number): Character {
  const want = Math.max(0, need - (c.foodBank ?? 0))
  if (!want) return c
  if (plan.food === 'provided') return eatFood(c, want)
  if (plan.food === 'party') return day <= (plan.fed ?? 0) ? eatFood(c, plan.value ?? 0) : c
  if (plan.food === 'buy') {
    const r = rationsOf(reg), left = r && pay(c.currency, Math.ceil(want / r.food) * r.cp)
    return left ? eatFood({ ...c, currency: left }, Math.ceil(want / r!.food) * r!.food) : c
  }
  if (plan.food !== 'supplies') return c
  const foods = foodsOf(c, reg), pick = autoPickFood(foods, want), got = foods.reduce((n, f) => n + f.food * Math.min(f.qty, pick[f.uid] ?? 0), 0)
  return eatFood({ ...c, inventory: c.inventory.map((e) => (pick[e.uid] ? { ...e, qty: e.qty - Math.min(e.qty, pick[e.uid]) } : e)).filter((e) => e.qty > 0) }, got)
}

/** How many of the next `days` there's food or money for. Undefined when it's enough for all of them, or the plan doesn't use any. */
export function lastsFor(c0: Character, plan: DowntimePlan, reg: Registry, days: number): number | undefined {
  const need = needOf(dayOpts(c0, reg))
  if (!need || (plan.food !== 'supplies' && plan.food !== 'buy')) return
  let c = c0
  for (let d = 1; d <= days; d++) {
    c = feed(c, plan, reg, need, d)
    if ((c.foodBank ?? 0) < need) return d - 1
    c = { ...c, foodBank: c.foodBank! - need || undefined }
  }
}

/** When a night's rest that starts in the day (`len` seconds) from `now` is over: 8 in the morning (a third of the way through), or as soon as it can be after that. */
const wakeAt = (now: number, hours: number, len: number) => {
  const day = Math.floor(now / len) * len, slept = now + Math.min(len, hours * 3600)
  return [day, day + len].map((d) => d + len / 3).find((t) => t >= slept && t <= now + len) ?? slept
}

/** Whole days go by. `from`: how many of the same downtime went before them. `counted`: see passTime. */
export function liveDays(was: Character, days: number, plan: DowntimePlan, reg: Registry, from = 0, counted = 0): Character {
  if (days <= 0) return was
  const c0 = fitRules(was, reg), len = dayOf(c0), o = dayOpts(c0, reg), need = needOf(o), hours = ownRestHours(c0, reg, 'long')
  // where a Long Rest takes longer than a day, so many nights make one
  const nights = Math.max(1, Math.ceil((hours * 3600) / len))
  let c = c0, short = 0
  for (let d = 1; d <= days; d++) {
    c = feed(c, plan, reg, need, d)
    const share = need ? Math.min(1, (c.foodBank ?? 0) / need) : 1, rested = plan.rest && (from + d) % nights === 0
    if (share < 1 && !short && plan.food !== 'none') short = d
    // the night's rest: a Long Rest's recovery (a share of it when short on food), and the day counts as rested
    if (rested) c = nightRecovery(c, reg, share)
    if (plan.rest) c = markRest(c, wakeAt(nowOf(c), hours, len))
    c = workOn(passTime(c, len, reg, d === 1 ? counted : 0), plan.work, reg)
    // and, with the day's food, it lowers Exhaustion as a Long Rest does
    if (rested && share >= 1 && (c.exhaustion ?? 0) > 0) c = { ...c, exhaustion: Math.max(0, c.exhaustion! - exhRestLevels(o, 'long')) || undefined }
  }
  if (short) endNotices.say.add(`Your ${plan.food === 'buy' ? 'money' : 'food'} ran out on day ${from + short} of ${from ? 'the downtime' : `the ${days}`}: from then on you went hungry`)
  return c
}

// ---------- the log ----------

export const logOf = (c: Character, id: string | undefined) => c.downtimes?.find((l) => l.id === id)
const put = (c: Character, log: DowntimeLog): Character => ({ ...c, downtimes: logOf(c, log.id) ? c.downtimes!.map((l) => (l.id === log.id ? log : l)) : [...(c.downtimes ?? []), log] })
export const dropLog = (c: Character, id: string): Character => { const left = (c.downtimes ?? []).filter((l) => l.id !== id); return { ...c, downtimes: left.length ? left : undefined } }
/** The last day with a page: the one the character is living, or once it's over, the last that went by. */
export const lastPage = (l: DowntimeLog) => (l.over ? Math.max(l.done, ...Object.entries(l.notes ?? {}).filter(([, v]) => v).map(([d]) => +d)) : Math.min(l.total, l.done + 1))
export const noteDay = (c: Character, id: string, day: number, html: string): Character => { const l = logOf(c, id); return l ? put(c, { ...l, notes: { ...l.notes, [day]: html } }) : c }

/** Downtime begins, or the player picks something else on the way. No time passes yet. What they pick is where the next one starts. */
export function planDays(c0: Character, id: string, total: number, plan: DowntimePlan, reg: Registry, party?: boolean): Character {
  const old = logOf(c0, id), c = old ? c0 : stopRest(c0, longRestLeft(c0, dayOpts(c0, reg)), dropMods, reg)
  return { ...put(c, old ? { ...old, plan } : { id, from: nowOf(c), total, done: 0, plan, ...(party ? { party } : {}) }), downtime: plan === NO_PLAN ? c.downtime : { rest: plan.rest, food: plan.food === 'party' ? 'supplies' : plan.food } }
}
/** Some days of it go by. */
export function goDays(c: Character, id: string, days: number, reg: Registry): Character {
  const l = logOf(c, id), n = l ? Math.min(days, l.total - l.done) : 0
  if (!l || l.over || n <= 0) return c
  return put(liveDays(c, n, l.plan ?? NO_PLAN, reg, l.done), { ...l, done: l.done + n, ...(l.done + n >= l.total ? { over: true } : {}) })
}
/** Broken off where it is. Without a day gone or a word written there's nothing to keep. */
export const endDays = (c: Character, id: string): Character => {
  const l = logOf(c, id)
  return !l || l.over ? c : l.done || Object.values(l.notes ?? {}).some(Boolean) ? put(c, { ...l, over: true }) : dropLog(c, id)
}
