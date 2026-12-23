import { SECONDS_PER_DAY } from './calendar'
import { passTime } from './clock'
import { liveDays, NO_PLAN } from './downtime'
import type { Character, Registry } from './types'

/**
 * Let any amount of time pass. Whole days only come this way from before downtime was something to start: they eat and
 * rest each day as the character was set to then. `counted`: see passTime.
 */
export function skipTime(c: Character, s: number, reg: Registry, counted = 0): Character {
  const days = Math.floor(s / SECONDS_PER_DAY)
  return days ? passTime(liveDays(c, days, { ...NO_PLAN, ...c.downtime }, reg, 0, counted), s - days * SECONDS_PER_DAY, reg) : passTime(c, s, reg, counted)
}
