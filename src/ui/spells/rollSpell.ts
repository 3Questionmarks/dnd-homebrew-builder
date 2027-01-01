// Rolling what a spell does: every ray, beam or dart on its own, each attack with its damage.
import type { Computed } from '../../engine/compute'
import { addDamage, critRuleOf, mergeSplit, roll, rollHit, splitTyped, type RollMode, type RollResult } from '../../engine/dice'
import { settingsOf } from '../../engine/settings'
import { hitName, type CastRolls, type MySpell, type Rolls } from '../../engine/spells'
import type { Character, Registry } from '../../engine/types'
import { d20Test, K } from '../rolls'
import { saveNote } from './show'

export const attackKeys = (r: Rolls, ability: string) => K.attack(r.attack === 'ranged', ability || undefined)

/** What's changed for this cast only. */
export interface RollChanges { mode?: RollMode; toHit?: number; /** dice added to the attack roll: " + 1d4" */ hitDice?: string; damage?: string; crit?: boolean }
/** One attack, dart or other part of the spell, as it was rolled. */
export interface SpellHit { name: string; hit?: RollResult; damage?: RollResult; crit: boolean; miss: boolean; save?: string; /** it can go on to another target */ leaps?: boolean; /** its damage, as rolled again (after a miss turns into a hit) */ dmg?: { expr: string; label: string } }

/** Damage, on a critical hit by the rule for those. */
export function rollDamage(expr: string, label: string, crit: boolean, char: Character, reg: Registry): RollResult {
  return rollHit(expr, label, crit && critRuleOf(settingsOf(char, reg).options))
}
/** Another d8 for each that came up 8, and for those too, up to `most` of them. */
export function burst(r: RollResult, most: number): RollResult {
  const eights = (x: RollResult) => (x.dice ?? []).filter((d) => d.sides === 8 && d.value === 8).length, type = r.split?.[0]?.type
  let out = r
  for (let due = eights(r), left = most; due > 0 && left > 0;) {
    const n = Math.min(due, left), x = roll(`${n}d8${type ? ` ${type}` : ''}`, r.label), said = x.detail.split('\n').at(-1)
    left -= n; due = eights(x)
    out = { ...out, expr: `${out.expr} + ${x.expr}`, total: out.total + x.total, detail: `${out.detail}\nExtra: ${said}`, dice: [...(out.dice ?? []), ...(x.dice ?? [])], split: out.split && mergeSplit([...out.split, ...(x.split ?? [])]) }
  }
  return out
}
/** Rolls the spell's attacks and damage. `only`: just the damage of what hits first, without attack rolls. */
export function rollSpell({ s, rolls, char, comp, reg, mode, change = {}, only }: { s: MySpell; rolls: CastRolls; char: Character; comp: Computed; reg: Registry; mode: RollMode; change?: RollChanges; only?: 'damage' }): SpellHit[] {
  const { def } = s, out: SpellHit[] = [], damageOf = (expr: string, label: string, crit: boolean) => rollDamage(comp.damageDice(expr, ['damage.spell', `damage.spell.${def.level}`]), label, crit, char, reg)
  for (const [i, p] of rolls.parts.entries()) {
    if (only ? i > 0 || !p.damage : !p.attack && !p.damage) continue
    const base = p.name && p.name !== def.name ? `${def.name}: ${p.name}` : def.name, times = i ? 1 : rolls.times
    // more damage goes on each hit, of the type the spell deals unless it says its own
    const expr = p.damage && !i && change.damage?.trim() ? addDamage([p.damage, change.damage], splitTyped(p.damage)?.[0].type) : p.damage
    for (let n = 0; n < times; n++) {
      const name = i ? base : hitName(base, rolls, n), h: SpellHit = { name, crit: false, miss: false }
      if (p.attack && !only) {
        const t = d20Test(comp, change.mode ?? mode, s.hit.total + (change.toHit ?? 0), attackKeys(p, s.ability))
        h.hit = roll(`${t.expr}${change.hitDice ?? ''}`, `${name} attack${t.suffix}`)
        h.crit = !!change.crit || h.hit.natural === 20
        h.miss = h.hit.natural === 1 && !h.crit
      }
      if (expr) h.dmg = { expr: comp.damageDice(expr, ['damage.spell', `damage.spell.${def.level}`]), label: `${name} damage` }
      if (expr && !h.miss) {
        h.damage = damageOf(expr, `${name} damage`, h.crit)
        if (def.bursts && !i) h.damage = burst(h.damage, s.ability ? comp.stat(s.ability) : 0)
        if (def.leaps && !i) { const d8 = (h.damage.dice ?? []).filter((d) => d.sides === 8).map((d) => d.value); h.leaps = new Set(d8).size < d8.length }
        if (p.save) { h.save = saveNote(reg, s.dc.total, p.save, p.saved === 'half'); h.damage.label += ` (${h.save})` }
      }
      out.push(h)
    }
  }
  return out
}
/** In the order they were rolled, for the dice log. */
export const resultsOf = (hits: SpellHit[]) => hits.flatMap((h) => [h.hit, h.damage].filter((r) => !!r))

/** The d20s of an attack roll, as rolled: two with Advantage or Disadvantage. */
const D20 = /(\d*)d20(k[hl]1)?\[([^\]]*)\]/
export const d20sOf = (r: RollResult) => { const m = r.detail.match(D20); return m ? m[3].split('→')[0].split(',').map((x) => +x.trim()).filter((x) => x > 0) : [] }
/** One of its d20s rolled again, and the one kept worked out again. */
export function rerollD20(r: RollResult, i: number): RollResult | null {
  const m = r.detail.match(D20), was = d20sOf(r)
  if (!m || i >= was.length) return null
  const keep = m[2] === 'kl1' ? Math.min : Math.max, n = roll('1d20', '').total, now = was.map((v, k) => (k === i ? n : v)), old = keep(...was), kept = keep(...now)
  const body = `${m[1]}d20${m[2] ?? ''}[${now.length > 1 ? `${now.join(', ')} → ${kept}` : kept}]`
  return { ...r, id: Date.now() + i, time: Date.now(), total: r.total - old + kept, natural: kept, detail: `${r.detail.replace(m[0], body)}\nrerolled a d20: ${was[i]} → ${n}`, label: r.label.endsWith('(reroll)') ? r.label : `${r.label} (reroll)` }
}
