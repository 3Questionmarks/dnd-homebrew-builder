import { useSyncExternalStore } from 'react'
import type { CharacterSettings } from './types'

// Standard settings: one set of display settings and one set of rules, shared by every character
// that hasn't been given its own (Character.ownDisplay / ownRules). Kept in this browser.

/** Personal settings, which change no rules (the Settings tab: Display and Gameplay). */
export const DISPLAY_KEYS = ['units', 'abilityColors', 'speedColors', 'historyColors', 'damageColors', 'rollClick', 'autoCrit', 'quickDice', 'splitSkills', 'liveValues', 'featurePrompts', 'durationUnits', 'conditionLook', 'actionBar', 'armorColors', 'themeColors', 'uiColors', 'sheetBackground', 'sheetLayout', 'gifts', 'dice', 'jukebox', 'hotbar', 'hotbarAsk', 'hotbarOnly', 'spellsTab', 'plainIcons', 'spellRunes', 'runeStyle'] as const
/** Always the character's own: its numbers, rolls and inventory colour, not rules. */
export const CHARACTER_KEYS = ['xp', 'startingLevel', 'levelClasses', 'classSubclass', 'hitDiceSpent', 'attuning', 'spentAmmo', 'spells', 'shape', 'startDate', 'hpRolls', 'hpRollLog', 'hpBonus', 'hpAdjust', 'hpOverride', 'rolledArrays', 'chosenArray', 'rolledAssign', 'inventoryTint', 'hotbarSlots', 'readied', 'casting', 'extras', 'revived', 'raised', 'restGiven'] as const

export type SettingsKind = 'display' | 'rules'
const display = new Set<string>(DISPLAY_KEYS)
const own = new Set<string>(CHARACTER_KEYS)
export const kindOf = (k: string): SettingsKind | 'character' => (display.has(k) ? 'display' : own.has(k) ? 'character' : 'rules')

/** Just the settings of one kind. */
export function pick(s: Partial<CharacterSettings> | null | undefined, kind: SettingsKind): Partial<CharacterSettings> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(s ?? {})) if (kindOf(k) === kind) out[k] = v
  return out as Partial<CharacterSettings>
}

const KEY = 'dndb.standard.v1'
const hasStorage = () => typeof localStorage !== 'undefined'
const read = (): Partial<CharacterSettings> | null => {
  if (!hasStorage()) return null
  try { const v = localStorage.getItem(KEY); return v ? JSON.parse(v) : null } catch { return null }
}
let std = read()
const subs = new Set<() => void>()

export const getStandard = () => std
export const hasStandard = () => std !== null
export function setStandard(next: Partial<CharacterSettings>) {
  std = next
  if (hasStorage()) localStorage.setItem(KEY, JSON.stringify(next))
  subs.forEach((f) => f())
}
/** Update one kind of the standard, leaving the other alone. */
export const setStandardKind = (kind: SettingsKind, values: Partial<CharacterSettings>) =>
  setStandard({ ...pick(std, kind === 'display' ? 'rules' : 'display'), ...pick(values, kind) })

export function onStandard(f: () => void) { subs.add(f); return () => { subs.delete(f) } }
// changed in another tab
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY && e.newValue) { std = read() ?? std; subs.forEach((f) => f()) } })

/** Re-render when the standard changes. */
export const useStandard = () => useSyncExternalStore(onStandard, () => std)
