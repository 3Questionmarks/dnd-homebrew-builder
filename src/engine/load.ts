import type { Computed } from './compute'

/** How weighed down a character is. rank goes up as the load gets worse, so two levels of one character can be compared. */
export interface LoadLevel { id: string; name: string; rank: number }

const level = (rank: number, id: string, name: string): LoadLevel => ({ id, name, rank })
/** Levels of each encumbrance rule, lightest first. The ones with penalties are also effects in rules.yaml. */
export const LOAD_LEVELS = {
  graded: [level(0, 'light', 'Light load'), level(1, 'normal', 'Normal load'), level(2, 'heavy', 'Heavy load'),
    level(3, 'encumbered', 'Encumbered'), level(4, 'overburdened', 'Overburdened'), level(5, 'immobile', 'Too heavy to move')],
  variant: [level(0, 'normal', 'Unencumbered'), level(1, 'encumbered', 'Encumbered'), level(2, 'heavilyEncumbered', 'Heavily encumbered'),
    level(3, 'over', 'Over capacity'), level(4, 'immobile', 'Too heavy to move')],
  standard: [level(0, 'normal', 'Unencumbered'), level(1, 'over', 'Over capacity'), level(2, 'immobile', 'Too heavy to move')],
}

/**
 * The encumbrance level at the weight carried now, or with extraLb more (or less) of it.
 * Null when encumbrance is off.
 */
export function loadAt(comp: Pick<Computed, 'stat' | 'evalF'>, extraLb = 0): LoadLevel | null {
  const mode = (['graded', 'variant', 'standard'] as const).find((m) => !!comp.evalF(`option.encumbrance.${m}`))
  if (!mode) return null
  const carried = comp.stat('carried') + extraLb
  const over = (...limits: string[]) => limits.map((l) => carried > comp.stat(l)).lastIndexOf(true) + 1
  const n = mode === 'graded' ? over('gradedLightAt', 'gradedMidAt', 'gradedHeavyAt', 'carryingCapacity', 'dragLimit')
    : mode === 'variant' ? over('encumberedAt', 'heavilyEncumberedAt', 'carryingCapacity', 'dragLimit')
    : over('carryingCapacity', 'dragLimit')
  return LOAD_LEVELS[mode][n]
}
