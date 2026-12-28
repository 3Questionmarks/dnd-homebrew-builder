// Rolls for a creature in Extras. None of the character's own bonuses count for it, only its conditions.
import { addDamage, d20, roll, splitTyped, type RollMode } from '../../engine/dice'
import { hampered, type Extra } from '../../engine/extras'
import type { EntryRolls } from '../../engine/statblock'
import type { Character, Registry } from '../../engine/types'
import { abilityName } from '../spells/show'
import { rollDamage, type RollChanges, type SpellHit } from '../spells/rollSpell'

/** Advantage and Disadvantage cancel. Its conditions are named after the roll. */
export function modeFor(x: Extra, reg: Registry, what: 'attack' | 'check' | 'save', mode: RollMode, ability?: string): { mode: RollMode; note: string } {
  const by = hampered(x, reg, what, ability).map((id) => reg.glossary[`condition:${id}`]?.name ?? id)
  return by.length ? { mode: mode === 'advantage' ? 'normal' : 'disadvantage', note: ` (Disadvantage: ${by.join(', ')})` } : { mode, note: mode === 'normal' ? '' : ` (${mode === 'advantage' ? 'Advantage' : 'Disadvantage'})` }
}

/** An action's attack and damage together, or the damage of one that calls for a save. */
export function rollEntry({ x, who, name, r, char, reg, mode, change = {} }: { x: Extra; who: string; name: string; r: EntryRolls; char: Character; reg: Registry; mode: RollMode; change?: RollChanges }): SpellHit {
  const label = `${who}: ${name}`, h: SpellHit = { name: label, crit: false, miss: false }
  if (r.attack) {
    const m = modeFor(x, reg, 'attack', change.mode ?? mode)
    h.hit = roll(d20(r.attack.bonus + (change.toHit ?? 0), m.mode), `${label} attack${m.note}`)
    h.crit = !!change.crit || h.hit.natural === 20
    h.miss = h.hit.natural === 1 && !h.crit
  }
  const expr = r.damage && change.damage?.trim() ? addDamage([r.damage, change.damage], splitTyped(r.damage)?.[0].type) : r.damage
  if (expr && !h.miss) {
    h.damage = rollDamage(expr, `${label} damage`, h.crit, char, reg)
    if (r.save) { h.save = `DC ${r.save.dc} ${abilityName(reg, r.save.ability)} save${r.save.half ? `, ${Math.floor(h.damage.total / 2)} on a success` : ''}`; h.damage.label += ` (${h.save})` }
  }
  return h
}
