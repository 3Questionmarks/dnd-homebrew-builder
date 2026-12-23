import { compute } from './compute'
import { settingsOf } from './settings'
import { restLength } from './timed'
import type { Character, Registry } from './types'

// What a character needs, when a species, feature or item changes it: food a day (stat foodNeed) and the hours a rest
// takes (stats restHours.short, .long and .full).

export type RestKind = 'short' | 'long' | 'full'

/** The rules' options, with the food this character needs a day where the rules say what a person needs. */
export function dayOpts(c: Character, reg: Registry): Record<string, unknown> {
  const o = settingsOf(c, reg).options
  return o.foodRule === true ? { ...o, foodPerRest: foodNeed(c, reg) } : o
}
export const foodNeed = (c: Character, reg: Registry) => Math.max(0, Math.ceil(compute(c, reg).stat('foodNeed')))

/** How many hours of a rest this long the character needs to finish it. Never more than the rest itself. */
export const ownRestHours = (c: Character, reg: Registry, kind: RestKind, length = restLength(kind, settingsOf(c, reg).options)) => {
  const own = compute(c, reg).stat(`restHours.${kind}`)
  return own > 0 ? Math.min(length, own) : length
}

/** The food a Short Rest takes, and whether it counts toward the day's: 0 when the rules don't ask for any. */
export function shortRestFood(c: Character, reg: Registry): { need: number; counts: boolean } {
  const o = settingsOf(c, reg).options, counts = o.shortRestFoodCounts !== false
  if (o.foodRule !== true || o.shortRestFood !== true) return { need: 0, counts }
  const cost = typeof o.shortRestFoodCost === 'number' ? o.shortRestFoodCost : 2, day = typeof o.foodPerRest === 'number' && o.foodPerRest > 0 ? o.foodPerRest : 10
  return { need: Math.ceil((cost * foodNeed(c, reg)) / day), counts }
}
