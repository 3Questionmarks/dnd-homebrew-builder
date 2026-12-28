import type { Computed } from './compute'
import { endCondition } from './compute'
import { timesOn } from './effects'
import type { Character, Registry } from './types'
import { because } from './why'

/** Getting up from Prone: half your Speed, and only once nothing else keeps you down. Undefined when you aren't Prone. */
export function standUp(char: Character, comp: Computed, reg: Registry): { why: string; cost: number; stand: (c: Character) => Character } | undefined {
  const prone = comp.conditions.find((c) => c.id === 'prone')
  if (!prone) return undefined
  // half your Speed before any Dash, which counts as Speed this turn, rounded down to 5 ft
  const speed = comp.stat('speed'), cost = Math.floor(speed / (1 + timesOn(char.activeEffects ?? [], 'dashing').length) / 2 / 5) * 5
  const moved = Math.max(0, char.turnUsed?.moved ?? 0)
  const why = prone.from.length ? `${prone.from.join(', ')} keeps you Prone`
    : speed <= 0 ? 'your Speed is 0'
    : char.turnBased && speed - moved < cost ? `it takes ${comp.units.distance(cost)} of movement and you have ${comp.units.distance(Math.max(0, speed - moved))} left`
    : ''
  const stand = (c: Character) => because(c, { ...c, conditions: endCondition(reg, c.conditions, 'prone'),
    ...(c.turnBased ? { turnUsed: { ...c.turnUsed, moved: Math.max(0, c.turnUsed?.moved ?? 0) + cost } } : {}) }, 'Stood up')
  return { why, cost, stand }
}
