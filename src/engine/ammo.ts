// Ammunition: what of the character's a weapon can fire, and one piece of it gone or picked up again.
import { itemOf } from './compute'
import { fitsIn } from './items'
import { useUp } from './powers'
import { settingsOf } from './settings'
import type { Character, InventoryEntry, ItemDef, Registry } from './types'

export interface Shot { it: ItemDef; e: InventoryEntry }
/** Whether an attack needs a piece of ammunition, and uses it up. Without the rule only magic ones are counted. */
export const ammoCounts = (c: Character, reg: Registry) => settingsOf(c, reg).options.ammunition === true
const special = (it: ItemDef) => !!(it.bonus || it.onHit)
/** More than an ordinary piece, or it may be. */
export const isSpecial = (s: Shot) => special(s.it) || !!s.e.unid
/** Loose, or in something carried that's made to take it from (a Quiver, a Pouch): not in a Backpack or a Bag of Holding. */
function atHand(c: Character, reg: Registry, { it, e }: Shot): boolean {
  if (!e.in) return true
  const box = c.inventory.find((x) => x.uid === e.in), b = box && itemOf(reg, box)
  return !box || (!box.in && !!b && (!!b.atHand || (!!b.holds && fitsIn(b, it))))
}
const allOf = (c: Character, reg: Registry, kind?: string): Shot[] => (!kind ? [] : c.inventory.flatMap((e) => {
  const it = itemOf(reg, e), plain = e.custom ? undefined : reg.items[e.itemId ?? '']
  return e.qty > 0 && it?.type === 'ammunition' && (it.base === kind || it.name === kind || plain?.name === kind) ? [{ it, e }] : []
}))
/** The ammunition of this kind ("Arrows") that can be fired, ordinary first. Without the rule, only the special ones. */
export function shotsFor(c: Character, reg: Registry, kind?: string): Shot[] {
  const all = allOf(c, reg, kind)
  if (!ammoCounts(c, reg)) return all.filter((s) => !s.e.unid && special(s.it))
  return all.filter((s) => atHand(c, reg, s)).sort((a, b) => +isSpecial(a) - +isSpecial(b))
}
/** Whether it's up to the player which to fire: there are several kinds, or only ones worth saving. */
export const mustPick = (shots: Shot[]) => !!shots.length && (isSpecial(shots[0]) || new Set(shots.map((s) => s.it.name)).size > 1)
/** What stops a weapon that fires this from attacking, or ''. */
export function noAmmo(c: Character, reg: Registry, kind?: string): string {
  if (!kind || !ammoCounts(c, reg) || shotsFor(c, reg, kind).length) return ''
  const away = allOf(c, reg, kind), box = c.inventory.find((x) => x.uid === away[0]?.e.in)
  return `no ${kind} at hand${box ? ` (${away.reduce((n, s) => n + s.e.qty, 0)} put away in ${itemOf(reg, box)?.name})` : ''}`
}
export const fire = (c: Character, uid: string): Character => useUp(c, uid)
/** It missed, and was found again. */
export const pickUp = (c: Character, e: InventoryEntry): Character => (c.inventory.some((x) => x.uid === e.uid)
  ? { ...c, inventory: c.inventory.map((x) => (x.uid === e.uid ? { ...x, qty: x.qty + 1 } : x)) } : { ...c, inventory: [...c.inventory, { ...e, qty: 1 }] })
