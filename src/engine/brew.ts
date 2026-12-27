// Things made at the end of a rest (Cauldron of Rebirth), and things that only last a while.
import { itemOf } from './compute'
import { nowOf } from './clock'
import { endNotices } from './timed'
import type { Brewed, Character, Registry } from './types'

export function brew(c: Character, list?: Brewed[]): Character {
  if (!list?.length) return c
  for (const b of list) endNotices.say.add(`You brewed a ${b.name}`)
  // the uid is worked out, so two devices following party time make the same one
  return { ...c, inventory: [...c.inventory, ...list.map((b) => ({ uid: `${b.by}b${Math.round(nowOf(c))}`, itemId: b.itemId, ...(b.variant ? { variant: b.variant } : {}), qty: 1, fades: b.hours * 3600 }))] }
}
/** What can be brewed at the end of this rest. */
export const brews = (c: Character, reg: Registry): Brewed[] => c.inventory.flatMap((e) => {
  const it = itemOf(reg, e), b = it?.brews
  if (!b || !e.attuned) return []
  const to = reg.itemAlias[b.item] ?? { itemId: b.item }
  return [{ by: e.uid, ...to, name: itemOf(reg, to)?.name ?? b.item, hours: b.hours }]
})
/** Time goes by, and what doesn't last is gone. */
export function fadeOver(c: Character, seconds: number, reg: Registry): Character {
  if (seconds <= 0 || !c.inventory.some((e) => e.fades !== undefined)) return c
  return { ...c, inventory: c.inventory.flatMap((e) => {
    if (e.fades === undefined) return [e]
    if (e.fades > seconds) return [{ ...e, fades: e.fades - seconds }]
    endNotices.say.add(`${itemOf(reg, e)?.name} ${e.custom ? 'disappeared' : 'lost its magic'}`)
    return []
  }) }
}
