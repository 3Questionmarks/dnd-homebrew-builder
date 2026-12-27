import type { Computed, ComputedAttack } from '../engine/compute'
import { gainBack } from '../engine/casts'
import { roll, type RollResult } from '../engine/dice'
import { attackHits, saveText, spendHit, type HitOption } from '../engine/hits'
import { lastCharge } from '../engine/powers'
import { settingsOf } from '../engine/settings'
import { tempModeOf } from '../engine/temphp'
import type { Character, ForcedSave, ItemPower, Registry } from '../engine/types'
import type { Roller } from '../App'

/** Use something extra on a hit: roll it, spend what it takes, and give what it gives. */
export function takeHitExtra(h: HitOption, label: string, { char, comp, reg, update, roller, damage }: { char: Character; comp: Computed; reg: Registry; update: (fn: (c: Character) => Character) => void; roller: Roller; damage: (expr: string, label: string) => RollResult }): RollResult | null {
  const out = h.dice ? damage(h.dice, withSave(label, h.save)) : null, x = h.source.x
  if (out) roller.push(out)
  if (x && h.n && lastCharge(x.it, char, spendHit(char, comp, h), x.uid)) roller.push(roll('1d20', `${x.it.name}: last charge`))
  if (h.gives || x || h.source.while) update((c) => gainBack(spendHit(c, comp, h), h.gives, out?.total ?? 0, h.name, reg, comp.stat('hp'), tempModeOf(settingsOf(c, reg).options)))
  return out
}
export const flip = (s: Set<string>, x: string) => { const n = new Set(s); if (!n.delete(x)) n.add(x); return n }
const withSave = (label: string, save: string) => (save ? `${label} (${save})` : label)

/** "DC 15 Dexterity" */
export const dcText = (reg: Registry, s: ForcedSave) => saveText(reg, { ability: s.ability, dc: s.dc }).replace(/ save$/, '')
/** What a roll with a save says once it's rolled: with half damage on a success, how much that is. */
export const savedNote = (reg: Registry, p: ItemPower, total?: number) => (p.forces ? `${dcText(reg, p.forces)} save${p.forces.saved === 'only' && total !== undefined ? ', on a success' : ''}${p.forces.saved === 'half' && total !== undefined ? `, ${Math.floor(total / 2)} on a success` : ''}` : '')
/** What an attack in the list can add; what it can do by spending something is under Actions. */
export const tableHits = (char: Character, comp: Computed, reg: Registry, a: ComputedAttack) => attackHits(char, comp, reg, a).filter((h) => !h.source.x)
