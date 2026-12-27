// What a weapon can do more on a hit: extra damage against some creatures or on a 20, saves it forces, and properties
// that spend a use or charges. And the saves that using any item forces on others.
import type { Computed, ComputedAttack } from './compute'
import { addDamage } from './dice'
import { chargesLeft, costOf, entryFor, powerStop, rollOf, unitsOf, usePower, type PowerOf } from './powers'
import type { Character, ForcedSave, OnHit, Registry } from './types'

/** An extra as the weapon has it, with the power that using it spends. */
export type HitSource = OnHit & { x?: PowerOf; /** the power it's only there for while that's on */ while?: PowerOf }

/** "DC 15 Dexterity save or Prone, half damage on a success" */
export function saveText(reg: Registry, s?: string | ForcedSave): string {
  if (!s || typeof s === 'string') return s ?? ''
  const name = reg.rules.abilities.find((a) => a.id === s.ability)?.name ?? s.ability
  const after = s.saved && { half: 'half damage on a success', none: 'no damage on a success', only: 'this damage only on a success' }[s.saved]
  return `DC ${s.dc} ${name} save${s.fail ? ` or ${s.fail}` : ''}${after ? `, ${after}` : ''}`
}

/** One extra as it's offered. */
export interface HitOption {
  key: string; name: string; dice?: string; save: string; note?: string; on20: boolean
  /** of the same group only one can be picked */
  group?: string
  saved?: 'half' | 'none'; gives?: OnHit['gives']
  source: HitSource; /** charges it spends */ n: number; stop: string
}
/** What these come to now; one that takes 1 to 3 charges is there once for each. */
export function hitOptions(c: Character, comp: Computed, reg: Registry, list: HitSource[], mainType?: string): HitOption[] {
  return list.flatMap((h) => {
    const x = h.x, e = x && entryFor(c, x), left = x && e ? chargesLeft(x.it, e, x.p.from) : undefined, [least, most] = x ? costOf(x.p) : [0, 0], stop = x ? powerStop(c, comp, x) : ''
    return Array.from({ length: most - least + 1 }, (_, i) => least + i).filter((n) => n === least || left === undefined || n <= left).map((n): HitOption => {
      const dice = h.dice && addDamage([rollOf(comp, x, h.dice, n, left)], mainType)
      return { key: `${x?.p.id ?? ''}:${h.name}:${n}`, name: most > least ? `${h.name}, ${n} ${unitsOf(x!.it, n)}` : h.name, dice, save: saveText(reg, h.save), note: h.note, on20: !!h.on20,
        group: h.group ?? (most > least ? x!.p.id : undefined), saved: typeof h.save === 'object' && h.save.saved !== 'only' ? h.save.saved : undefined, gives: h.gives, source: h, n, stop }
    })
  })
}
/** What a weapon is better against, picked before the attack. */
export const foesOf = (a: ComputedAttack) => (a.hits ?? []).filter((h) => h.bonus)
/** The attack against the ones picked. */
export function against(a: ComputedAttack, picked: (name: string) => boolean): ComputedAttack {
  const on = foesOf(a).filter((h) => picked(h.name)), n = on.reduce((t, h) => t + h.bonus!, 0)
  if (!n) return a
  const parts = on.map((h) => ({ amount: h.bonus!, label: h.name }))
  const more = (dmg: string) => dmg.replace(/^([^+-]*?d\d+|\d+)\s*([+-]\s*\d+)?(?![\dd])/, (_, dice: string, b?: string) => { const t = +(b ?? '0').replace(/\s/g, '') + n; return t ? `${dice}${t > 0 ? '+' : ''}${t}` : dice })
  return { ...a, toHit: a.toHit === null ? null : a.toHit + n, damage: more(a.damage), altDamage: a.altDamage && more(a.altDamage),
    hitParts: [...a.hitParts, ...parts], damageParts: [...a.damageParts, ...parts], altDamageParts: a.altDamageParts && [...a.altDamageParts, ...parts] }
}
/** The extras of an attack. */
export const attackHits = (c: Character, comp: Computed, reg: Registry, a: ComputedAttack) => hitOptions(c, comp, reg, (a.hits ?? []).filter((h) => !h.bonus), (a.damageType ?? '').split(' + ')[0].trim())
/** There's something to press, not only something to read. */
export const isPress = (h: HitOption) => !!(h.dice || h.source.x || h.source.while)
/** What using it takes: its charges or its use, and the power it ends. */
export function spendHit(c: Character, comp: Computed, h: HitOption): Character {
  const next = h.source.x ? usePower(c, comp, h.source.x, h.n) : c, on = h.source.while
  return on && next.activeEffects?.includes(on.id) ? usePower(next, comp, on) : next
}
