import { changeDice, dicePools } from './classes'
import { compute } from './compute'
import { roll } from './dice'
import { effectDef } from './effects'
import { restRegain, takeRest } from './restPlan'
import type { Character, Registry } from './types'

/** The benefits of a rest without resting: no time goes by, and it isn't one of the rests there's a limit on. `dice`: how many Hit Point Dice are spent. */
export function cardRest(c0: Character, reg: Registry, kind: 'short' | 'long', dice: number): { char: Character; said: string[] } {
  const comp = compute(c0, reg), long = kind === 'long', maxHp = comp.stat('hp'), con = comp.stat('con'), said: string[] = []
  let c = c0, hp = long ? maxHp : 0, n = 0
  if (!long) for (const p of dicePools(c0, reg)) for (let i = p.spent; i < p.max && n < dice; i++, n++) hp += Math.max(1, roll(`1d${p.die || 8}`, '').total + con)
  if (n) { c = changeDice(c, reg, 0, n); said.push(`${hp} Hit Points from ${n} Hit Point ${n > 1 ? 'Dice' : 'Die'}`) }
  const res = comp.resources.flatMap((r) => { const used = c.resourcesUsed[r.name] ?? 0, back = restRegain(r.reset, kind), k = back === null ? used : Math.min(back, used); return k > 0 ? [{ name: r.name, n: k, cost: 0 }] : [] })
  c = takeRest(c, { kind, hours: 0, hp, back: long ? c.level : 0, spent: 0, exh: long ? 1 : 0, res, mods: [], effects: long ? (c.activeEffects ?? []).filter((id) => effectDef(reg, id)?.rest === 'ends') : [], temps: long ? 'all' : null, partial: false, counts: false, maxHp }, reg, true)
  return { char: c, said: said.length ? said : [`Benefits of a ${long ? 'Long' : 'Short'} Rest`] }
}
