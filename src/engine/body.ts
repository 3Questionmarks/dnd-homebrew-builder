// Items that can be damaged themselves: they have an Armor Class and Hit Points of their own (`body`). At 0 Hit Points
// one is destroyed. It stays in the inventory, out of use, so a mistake can be put right.
import { itemOf } from './compute'
import type { DamagePart, Defence, DamageFrom } from './damageTaken'
import { damageTaken } from './damageTaken'
import { splitStack } from './odd'
import { endNotices } from './timed'
import type { Character, InventoryEntry, ItemBody, ItemDef, Registry } from './types'

/** Its Armor Class and Hit Points, if it has any. */
export const bodyOf = (it?: ItemDef): ItemBody | undefined => (it?.body && it.body.hp > 0 ? it.body : undefined)
export const hpLeft = (b: ItemBody, e: InventoryEntry) => Math.max(0, b.hp - (e.hpLost ?? 0))
export const isBroken = (it: ItemDef | undefined, e: InventoryEntry) => { const b = bodyOf(it); return !!b && hpLeft(b, e) <= 0 }

/** What it resists, by damage type; damage without a type is only stopped by what stops everything. */
export function bodyDefences(b: ItemBody, type?: string): Defence[] {
  const has = (l?: string[]) => !!l && (l.includes('all') || (!!type && l.includes(type)))
  return ([['immune', b.immune], ['resist', b.resist], ['vulnerable', b.vulnerable]] as const).filter(([, l]) => has(l)).map(([d]) => d)
}
/** What damage to you comes to for something you wear: your saving throw counts for it too, your own defences don't. */
export const bodyTakes = (b: ItemBody, parts: DamagePart[], src: DamageFrom) => damageTaken(parts.map((p) => ({ ...p, ignore: undefined })), src, [], (t) => bodyDefences(b, t)).total

/** What the character has on that can be damaged along with them. */
export function wornBodies(c: Character, reg: Registry): { e: InventoryEntry; it: ItemDef; body: ItemBody }[] {
  return c.inventory.flatMap((e) => {
    const it = e.equipped && !e.in ? itemOf(reg, e) : undefined, body = bodyOf(it)
    return it && body && hpLeft(body, e) > 0 ? [{ e, it, body }] : []
  })
}

/** Set how many Hit Points it has. At 0 it's destroyed: out of use, and no longer attuned to. */
export function setBodyHp(c: Character, reg: Registry, uid: string, hp: number): Character {
  const e = c.inventory.find((x) => x.uid === uid), it = e && itemOf(reg, e), b = bodyOf(it)
  if (!e || !it || !b) return c
  const lost = b.hp - Math.max(0, Math.min(b.hp, Math.floor(hp))), before = hpLeft(b, e)
  const put = (next: InventoryEntry): Character => ({ ...c, inventory: c.inventory.map((x) => (x.uid === uid ? next : x)) })
  if (lost < b.hp) return put({ ...e, hpLost: lost || undefined })
  if (before > 0) endNotices.say.add(`${it.name} was destroyed`)
  // of several, one is gone and the rest are whole
  if (e.qty > 1) return put({ ...splitStack(e, 1)[1], hpLost: undefined })
  return put({ ...e, hpLost: lost, equipped: false, slot: undefined, attuned: undefined })
}
export function hurtItem(c: Character, reg: Registry, uid: string, damage: number): Character {
  const e = c.inventory.find((x) => x.uid === uid), b = e && bodyOf(itemOf(reg, e))
  return b && damage > 0 ? setBodyHp(c, reg, uid, hpLeft(b, e) - damage) : c
}
/** Time goes by: those that mend themselves do, while they have any Hit Points left. */
export function mendOver(c: Character, from: number, seconds: number, reg: Registry): Character {
  if (seconds <= 0 || !c.inventory.some((e) => e.hpLost)) return c
  return { ...c, inventory: c.inventory.map((e) => {
    const b = e.hpLost ? bodyOf(itemOf(reg, e)) : undefined
    if (!b?.mends || hpLeft(b, e) <= 0) return e
    return { ...e, hpLost: Math.max(0, e.hpLost! - (Math.floor((from + seconds) / b.mends) - Math.floor(from / b.mends))) || undefined }
  }) }
}
