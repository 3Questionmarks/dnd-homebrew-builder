// Rolling what a spell does: every ray, beam or dart on its own, each attack with its damage.
import type { Computed } from '../../engine/compute'
import { addDamage, critExpr, critRoll, critRuleOf, roll, splitTyped, type RollMode, type RollResult } from '../../engine/dice'
import { settingsOf } from '../../engine/settings'
import { hitName, type CastRolls, type MySpell, type Rolls } from '../../engine/spells'
import type { Character, Registry } from '../../engine/types'
import { d20Test, K } from '../rolls'
import { saveText } from './show'

export const attackKeys = (r: Rolls, ability: string) => K.attack(r.attack === 'ranged', ability || undefined)

/** What's changed for this cast only. */
export interface RollChanges { mode?: RollMode; toHit?: number; damage?: string; crit?: boolean }
/** One attack, dart or other part of the spell, as it was rolled. */
export interface SpellHit { name: string; hit?: RollResult; damage?: RollResult; crit: boolean; miss: boolean; save?: string }

/** Damage, on a critical hit by the rule for those. */
export function rollDamage(expr: string, label: string, crit: boolean, char: Character, reg: Registry): RollResult {
  if (!crit) return roll(expr, label)
  const rule = critRuleOf(settingsOf(char, reg).options), ex = critExpr(expr, rule.rule)
  return ex ? roll(ex, `${label} (Crit)`) : critRoll(expr, `${label} (Crit)`, rule.rule, rule.floor)
}
/** Rolls the spell's attacks and damage. `only`: just the damage of what hits first, without attack rolls. */
export function rollSpell({ s, rolls, char, comp, reg, mode, change = {}, only }: { s: MySpell; rolls: CastRolls; char: Character; comp: Computed; reg: Registry; mode: RollMode; change?: RollChanges; only?: 'damage' }): SpellHit[] {
  const { def } = s, out: SpellHit[] = [], damageOf = (expr: string, label: string, crit: boolean) => rollDamage(expr, label, crit, char, reg)
  for (const [i, p] of rolls.parts.entries()) {
    if (only ? i > 0 || !p.damage : !p.attack && !p.damage) continue
    const base = p.name && p.name !== def.name ? `${def.name}: ${p.name}` : def.name, times = i ? 1 : rolls.times
    // more damage goes on each hit, of the type the spell deals unless it says its own
    const expr = p.damage && !i && change.damage?.trim() ? addDamage([p.damage, change.damage], splitTyped(p.damage)?.[0].type) : p.damage
    for (let n = 0; n < times; n++) {
      const name = i ? base : hitName(base, rolls, n), h: SpellHit = { name, crit: false, miss: false }
      if (p.attack && !only) {
        const t = d20Test(comp, change.mode ?? mode, s.hit.total + (change.toHit ?? 0), attackKeys(p, s.ability))
        h.hit = roll(t.expr, `${name} attack${t.suffix}`)
        h.crit = !!change.crit || h.hit.natural === 20
        h.miss = h.hit.natural === 1 && !h.crit
      }
      if (expr && !h.miss) {
        h.damage = damageOf(expr, `${name} damage`, h.crit)
        if (p.save) { h.save = `${saveText(reg, p, s.dc.total)}${p.saved === 'half' ? `, ${Math.floor(h.damage.total / 2)} on a success` : ''}`; h.damage.label += ` (${h.save})` }
      }
      out.push(h)
    }
  }
  return out
}
/** In the order they were rolled, for the dice log. */
export const resultsOf = (hits: SpellHit[]) => hits.flatMap((h) => [h.hit, h.damage].filter((r) => !!r))
