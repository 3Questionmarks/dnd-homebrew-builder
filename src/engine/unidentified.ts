import type { InventoryEntry, ItemDef, Unidentified } from './types'

// A magic item nobody knows the powers of yet. It looks like something ordinary (`unid.base`) or like a kind of magic
// item (`unid.kind`), and works as no more than that. What the DM says it really is never comes with it: that's kept in
// the campaign's database under `unid.id`, and only the DM is sent it (online/identify.ts).

export const UNIDENTIFIED = 'unidentified'
/** What it can look like besides a weapon, armor or ammunition: item type and how it's called. */
export const LOOKS: [type: string, name: string][] = [['wondrous', 'Wondrous item'], ['ring', 'Ring'], ['potion', 'Potion'], ['scroll', 'Scroll'], ['rod', 'Rod'], ['staff', 'Staff'], ['wand', 'Wand']]
/** The ordinary things a magic item can pass for. */
export const isBase = (it: ItemDef) => ['weapon', 'armor', 'shield', 'ammunition'].includes(it.type) && !it.rarity

export function unidentifiedItem(u: Unidentified, look: (id: string) => ItemDef | undefined): ItemDef {
  const b = u.base ? look(u.base) : undefined, kind = LOOKS.find(([t]) => t === u.kind) ?? LOOKS[0]
  const { cost: _cost, bundle, link: _link, book: _book, page: _page, source: _source, ...rest } = b ?? ({} as ItemDef)
  return {
    ...rest, ...(b && bundle ? { weight: (b.weight ?? 0) / bundle } : {}), type: b?.type ?? kind[0], ...(b ? { base: b.name } : {}),
    id: UNIDENTIFIED, name: `Unidentified magic item (${u.look || b?.name || kind[1]})`, unidentified: true,
  }
}

/** What an item is, without anything about the copy someone has. */
export type RealItem = Pick<InventoryEntry, 'itemId' | 'variant' | 'baseId' | 'custom'>
export const refOf = (it: ItemDef): RealItem => (it.familyId ? { itemId: it.familyId, ...(it.variantId && { variant: it.variantId }), ...(it.baseId && { baseId: it.baseId }) } : { itemId: it.id })
/** The entry, now that it's known what it is. It stays where it is, with its notes; the database does the same in private.identified. */
export function identified(e: InventoryEntry, real: RealItem): InventoryEntry {
  const { unid: _unid, itemId: _item, edits: _edits, chargesUsed: _used, chargesMax: _max, ...rest } = e
  return { ...rest, ...real }
}
