// Magic ammunition: what of the character's a weapon can fire, and one piece of it gone or picked up again.
import { itemOf } from './compute'
import { useUp } from './powers'
import type { Character, InventoryEntry, ItemDef, Registry } from './types'

export interface Shot { it: ItemDef; e: InventoryEntry }
/** The special ammunition of this kind ("Arrows") the character has. Ordinary pieces aren't counted. */
export const shotsFor = (c: Character, reg: Registry, kind?: string): Shot[] => (!kind ? [] : c.inventory.flatMap((e) => {
  const it = e.unid ? undefined : itemOf(reg, e)
  return it?.type === 'ammunition' && it.base === kind && (it.bonus || it.onHit) ? [{ it, e }] : []
}))
export const fire = (c: Character, uid: string): Character => useUp(c, uid)
/** It missed, and was found again. */
export const pickUp = (c: Character, e: InventoryEntry): Character => (c.inventory.some((x) => x.uid === e.uid)
  ? { ...c, inventory: c.inventory.map((x) => (x.uid === e.uid ? { ...x, qty: x.qty + 1 } : x)) } : { ...c, inventory: [...c.inventory, { ...e, qty: 1 }] })
