import { clampExh } from './exhaustion'
import type { Character } from './types'
import { endNotices } from './timed'

// The end of each day on the timeline: Exhaustion for going without a Long Rest or without food (Rules options).
// Food eaten at a rest goes into a "bank" that each day draws its need from; a rest marks the days it covers.

type Opts = Record<string, unknown>
const num = (o: Opts, k: string, d: number) => (typeof o[k] === 'number' ? (o[k] as number) : d)

/** The end of a day (midnight): did you eat enough? */
export function endOfDay(c: Character, o: Opts): Character {
  let next = c
  const saves = [...(c.pendingSaves ?? [])]
  let exh = 0
  const why: string[] = []

  // food
  const foodRule = (o.noFoodExhaustion as string) ?? 'phb'
  if (o.foodRule === true && foodRule !== 'off') {
    const need = num(o, 'foodPerRest', 10)
    const bank = c.foodBank ?? 0, ate = Math.min(bank, need)
    next = { ...next, foodBank: bank - ate || undefined }
    if (ate >= need) next = { ...next, daysNoFood: undefined, daysStarving: undefined }
    else {
      const n = (c.daysNoFood ?? 0) + 1
      next = { ...next, daysNoFood: n }
      if (foodRule === 'phb' || foodRule === 'scaled') {
        // every short day rolls its save, a day with nothing included; from the 5th day with nothing, 1 level on top
        const pct = (ate / need) * 100
        if (foodRule === 'scaled') saves.push({ why: ate > 0 ? `ate ${Math.round(pct)}% of a day's food (${ate} of ${need})` : 'a day without food', dc: pct <= 50 ? 10 : Math.max(1, 10 - Math.floor((pct - 50) / 5)) })
        else if (ate < need / 2) saves.push({ why: ate > 0 ? `ate less than half a day's food (${ate} of ${need})` : 'a day without food', dc: 10 })
        if (ate > 0) next = { ...next, daysStarving: undefined }
        else {
          const s = (c.daysStarving ?? 0) + 1
          next = { ...next, daysStarving: s }
          if (s >= 5) { exh += 1; why.push(`${s} days without food (+1)`) }
        }
      } else { const k = foodRule === 'escalating' ? n : 1; exh += k; why.push(`${n} day${n === 1 ? '' : 's'} without enough food (+${k})`) }
    }
  }

  if (exh) {
    const before = next.exhaustion ?? 0
    next = { ...next, exhaustion: clampExh(before + exh, o) }
    endNotices.say.add(`Exhaustion ${before} → ${clampExh(before + exh, o)}: ${why.join(', ')}`)
  }
  return saves.length ? { ...next, pendingSaves: saves } : next
}

/**
 * Every 24 hours since your last Long Rest ended (or since the timeline started): a penalty by the Rules option.
 * `now` is the time in seconds since the start of day 1.
 */
export function restCheck(c: Character, now: number, o: Opts): Character {
  const rule = (o.noRestExhaustion as string) ?? 'off'
  if (rule === 'off') return c
  const from = c.lastRestEnd ?? 8 * 3600
  let next = c
  const saves = [...(c.pendingSaves ?? [])]
  let exh = 0
  const why: string[] = []
  while (now - from >= 86400 * ((next.daysNoRest ?? 0) + 1)) {
    const n = (next.daysNoRest ?? 0) + 1
    next = { ...next, daysNoRest: n }
    if (rule === 'xanathar') saves.push({ why: `${n * 24} hours without a Long Rest`, dc: 10 + 5 * (n - 1) })
    else if (rule === 'tiered') saves.push({ why: `${n * 24} hours without a Long Rest`, dc: 10, tiers: Array.from({ length: n }, (_, i) => 10 + 5 * i) })
    else { const k = rule === 'escalating' ? n : 1; exh += k; why.push(`${n * 24} hours without a Long Rest (+${k})`) }
  }
  if (exh) {
    const before = next.exhaustion ?? 0
    next = { ...next, exhaustion: clampExh(before + exh, o) }
    endNotices.say.add(`Exhaustion ${before} → ${clampExh(before + exh, o)}: ${why.join(', ')}`)
  }
  return saves.length > (c.pendingSaves ?? []).length ? { ...next, pendingSaves: saves } : next
}

/** A Long (or Full, or partial) Rest that ends at `end` (seconds since the start of day 1): the 24-hour count starts again from there. */
export const markRest = (c: Character, end: number): Character => ({ ...c, lastRestEnd: end, daysNoRest: undefined, settings: { ...c.settings, longRests: (c.settings?.longRests ?? 0) + 1 } })

/** Eat food outside a rest: it feeds the day and counts towards the next rest. An inventory item is used up. */
export function eatNow(c: Character, amount: number, uid?: string): Character {
  let next = eatFood(c, amount)
  next = { ...next, foodSinceRest: (c.foodSinceRest ?? 0) + amount }
  if (uid) next = { ...next, inventory: next.inventory.map((e) => (e.uid === uid ? { ...e, qty: e.qty - 1 } : e)).filter((e) => e.qty > 0) }
  return next
}

/** Food eaten (or provided) goes in the bank. */
export const eatFood = (c: Character, amount: number): Character => (amount > 0 ? { ...c, foodBank: (c.foodBank ?? 0) + amount } : c)

/** The two day counters as Conditions-box tags: days since a Long Rest, and since a day with enough food, with what the next check does. */
export function dayTags(c: Character, o: Opts): { id: string; name: string; days: string; tip: string }[] {
  const out: { id: string; name: string; days: string; tip: string }[] = []
  const rule = (o.noRestExhaustion as string) ?? 'off'
  const r = c.daysNoRest ?? 0
  if (rule !== 'off' && r > 0) {
    const n = r + 1
    const next = rule === 'xanathar' ? `a DC ${10 + 5 * (n - 1)} Constitution save, or 1 Exhaustion`
      : rule === 'tiered' ? `a Constitution save against DCs ${Array.from({ length: n }, (_, i) => 10 + 5 * i).join(', ')}: 1 Exhaustion for each one missed`
      : `+${rule === 'escalating' ? n : 1} Exhaustion`
    out.push({ id: 'norest', name: 'No Long Rest', days: `${r} day${r === 1 ? '' : 's'}`, tip: `${r * 24} hours or more since your last Long Rest.\nAfter the next 24 hours without one: ${next}.\nA Long Rest resets this.` })
  }
  const frule = (o.noFoodExhaustion as string) ?? 'phb'
  const f = c.daysNoFood ?? 0
  // once today's full need is eaten (or provided) you're not hungry any more; the day's end then resets the count
  if (o.foodRule === true && frule !== 'off' && f > 0 && (c.foodBank ?? 0) < num(o, 'foodPerRest', 10)) {
    const need = num(o, 'foodPerRest', 10), st = c.daysStarving ?? 0
    const next = frule === 'phb' ? `less than half (${need / 2}), or nothing: a DC 10 Constitution save, or 1 Exhaustion. From the 5th day in a row with nothing, 1 Exhaustion more each day on top of the save (${st} so far)`
      : frule === 'scaled' ? `less than all of it: a Constitution save, DC 10 at half or less (nothing included), 1 lower for each 5% more. From the 5th day in a row with nothing, 1 Exhaustion more each day on top of the save (${st} so far)`
      : `less than ${need}: +${frule === 'escalating' ? f + 1 : 1} Exhaustion`
    out.push({ id: 'nofood', name: 'Hungry', days: `${f} day${f === 1 ? '' : 's'}`, tip: `${f} day${f === 1 ? '' : 's'} in a row without your full ${need} food.\nIf you eat ${next}.\nA day with all ${need} resets this.` })
  }
  return out
}
