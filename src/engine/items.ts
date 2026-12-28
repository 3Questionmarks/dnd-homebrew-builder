// Items with versions and/or a choice of base item.
//
// One content entry stands for a whole family ("Weapon, +1, +2, or +3", "Quaal's Feather Token",
// "Enspelled Armor"). Each copy a character owns picks a version (`variant`) and, where the entry has
// `base:`, the mundane item it's made from (`baseId`). resolveItem() turns entry + choices into a
// concrete item with the right name, rarity, stats and description.
import type { ItemDef, ItemVariant, Registry } from './types'

export interface ItemConfig { variant?: string; baseId?: string }

const SINGULAR: Record<string, string> = { Arrows: 'Arrow', Bolts: 'Bolt', 'Firearm Bullets': 'Firearm Bullet', 'Sling Bullets': 'Sling Bullet', Needles: 'Needle' }

/** "Weapon, +1" + Longsword -> "+1 Longsword"; "Enspelled Armor (Level 2)" + Chain Mail -> "Enspelled Chain Mail (Level 2)". */
export function specificName(name: string, base: ItemDef, many: boolean) {
  const baseName = SINGULAR[base.name] ?? base.name
  const plus = name.match(/^(Weapon|Armor|Ammunition|Shield), (\+\d)$/)
  if (plus) return `${plus[2]} ${baseName}`
  if (/\b(Weapon|Armor|Ammunition)\b/.test(name)) return name.replace(/\b(Weapon|Armor|Ammunition)\b/, baseName)
  return many ? `${name} (${baseName})` : name
}

/** Copy the base item's stats onto a magic item; a +N version becomes a real bonus. */
export function applyBase(it: ItemDef, b: ItemDef, many: boolean): ItemDef {
  const bonus = +(it.name.match(/, \+(\d)$/)?.[1] ?? 0)
  const out: ItemDef = {
    ...b, ...it, name: !many && !/, \+\d$/.test(it.name) ? it.name : specificName(it.name, b, many), type: b.type, base: b.name, baseId: b.id,
    // stats come from the base item (magic ammunition is single pieces)
    // unless the magic item has its own (Sun Blade: Radiant and Finesse, Dwarven Thrower: Thrown)
    category: b.category, damage: b.damage, damageType: it.damageType ?? b.damageType, versatile: b.versatile,
    properties: it.properties || it.without ? [...new Set([...(b.properties ?? []), ...(it.properties ?? [])])].filter((p) => !it.without?.includes(p)) : b.properties, range: it.range ?? b.range, ranged: b.ranged, mastery: b.mastery, armorType: b.armorType, ammo: it.ammo ?? b.ammo,
    weight: b.bundle ? (b.weight ?? 0) / b.bundle : b.weight, bundle: undefined, cost: it.cost, switchedOff: it.switchedOff,
    // the base's page is in another book
    ...(it.book && it.book !== b.book ? { page: it.page, link: it.link } : {}),
  }
  if (bonus && (b.type === 'weapon' || b.type === 'ammunition')) out.bonus = bonus
  if (b.ac !== undefined) out.ac = bonus && (b.type === 'armor' || b.type === 'shield') ? `${b.ac} + ${bonus}` : b.ac
  return out
}

export const hasVersions = (it?: ItemDef) => (it?.variants?.length ?? 0) > 1
export const needsBase = (it?: ItemDef) => (it?.baseOptions?.length ?? 0) > 1
export const isConfigurable = (it?: ItemDef) => hasVersions(it) || needsBase(it)

const cache = new WeakMap<Registry, Map<string, ItemDef | undefined>>()

/** The concrete item for an entry id plus choices. Accepts old ids of merged versions too. */
export function resolveItem(reg: Registry, id: string, cfg: ItemConfig = {}): ItemDef | undefined {
  let fam = reg.items[id]
  if (!fam) {
    // old saves: "weapon_1" (a version) or "weapon_1__longsword" (version + base)
    const [head, base] = id.split('__')
    const a = reg.itemAlias?.[head] ?? (reg.items[head] ? { itemId: head } : undefined)
    if (!a) return undefined
    id = a.itemId
    cfg = { variant: cfg.variant ?? a.variant, baseId: cfg.baseId ?? base ?? a.baseId }
    fam = reg.items[id]
    if (!fam) return undefined
  }
  if (!fam.variants?.length && !fam.baseOptions?.length) return fam
  let byKey = cache.get(reg)
  if (!byKey) cache.set(reg, (byKey = new Map()))
  const key = `${id}|${cfg.variant ?? ''}|${cfg.baseId ?? ''}`
  if (byKey.has(key)) return byKey.get(key)
  const v: ItemVariant | undefined = fam.variants?.find((x) => x.id === cfg.variant) ?? fam.variants?.[0]
  let it: ItemDef = { ...fam, familyId: fam.id }
  if (v) {
    const { id: vid, label: _label, description, ...rest } = v
    const uses = { ...fam.uses }
    for (const [name, text] of Object.entries(v.uses ?? {})) uses[name] = [uses[name], text].filter(Boolean).join('\n\n')
    it = { ...it, ...rest, uses, variantId: vid, description: [fam.description, description].filter(Boolean).join('\n\n') || undefined }
  }
  const opts = fam.baseOptions ?? []
  const baseId = cfg.baseId && opts.includes(cfg.baseId) ? cfg.baseId : opts.length === 1 ? opts[0] : undefined
  const b = baseId ? reg.items[baseId] : undefined
  if (b) it = applyBase(it, b, opts.length > 1)
  byKey.set(key, it)
  return it
}

/** What makes a rod, staff or wand something to fight with: the weapon's stats, while it stays a rod, staff or wand. */
export const wieldedAs = (it: ItemDef, b: ItemDef): ItemDef => ({
  ...it, baseId: b.id, focus: it.focus ?? b.focus, category: b.category, damage: b.damage, damageType: b.damageType, versatile: b.versatile, properties: b.properties, range: b.range, mastery: b.mastery,
})
/** The ids a weapon goes by in effects and proficiencies: its own, and those of the weapon it's made from. */
export const weaponIds = (it: ItemDef) => (it.baseId && it.baseId !== it.id ? [it.id, it.baseId] : [it.id])

/** Every concrete version of an entry (bases left unchosen), for name lookups and rarity lists. */
export function versionsOf(reg: Registry, it: ItemDef): ItemDef[] {
  if (!it.variants?.length) return [resolveItem(reg, it.id) ?? it]
  return it.variants.map((v) => resolveItem(reg, it.id, { variant: v.id })!).filter(Boolean)
}

const ORDER = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact']
/** "uncommon" or "uncommon–very rare" for an entry whose versions differ. */
export function rarityRange(it: ItemDef): string | undefined {
  const rs = [...new Set([it.rarity, ...(it.variants ?? []).map((v) => v.rarity)].filter(Boolean).map((r) => r!.toLowerCase()))]
    .sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
  if (rs.length <= 1) return rs[0]
  return `${rs[0]} – ${rs[rs.length - 1]}`
}
export const raritiesOf = (it: ItemDef) =>
  [...new Set([it.rarity, ...(it.variants ?? []).map((v) => v.rarity)].filter(Boolean).map((r) => r!.toLowerCase()))]

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, twenty: 20 }
const CHARGES = new RegExp(`\\b(?:has|have|starts with|with|holds|of its) (\\d+d\\d+(?: ?\\+ ?\\d+)?|\\d+|${Object.keys(WORDS).join('|')}) charges?\\b`, 'i')
const REGAIN = /\bregains? ([^.]*?) (?:expended )?charges? ([^.]*?)(?:\.|$)/i

/** How many charges an item has: a fixed number, a dice expression to be rolled, or nothing. */
export function chargesOf(it: ItemDef): { max?: number; dice?: string; regain?: string } | null {
  if (it.pools) return null // each has its own
  let raw: string | number | undefined = it.charges
  const text = (it.description ?? '').replace(/\[\/?[a-z]\]/g, '').replace(/\*\*/g, '')
  if (raw === undefined) raw = text.match(CHARGES)?.[1]
  if (raw === undefined || raw === '') return null
  const r = String(raw).toLowerCase()
  const n = WORDS[r] ?? (/^\d+$/.test(r) ? +r : undefined)
  const g = text.match(REGAIN)
  const regain = g ? `Regains ${g[1]} charge${/^(1|one|its|an?)$/i.test(g[1]) ? "" : "s"} ${g[2]}`.replace(/\s+/g, ' ').trim() : undefined
  return n !== undefined ? { max: n, regain } : { dice: String(raw), regain }
}

/** Whether an item may go in a container: anything, unless the container only holds certain things (a Quiver: arrows). */
export function fitsIn(container: ItemDef | undefined, item: ItemDef | undefined): boolean {
  const h = container?.holds
  if (!h || !item) return true
  const ids = [item.id, item.baseId, item.familyId, item.variantId].filter(Boolean) as string[]
  return h.kinds.some((k) => (k.endsWith('*') ? ids.some((i) => i.startsWith(k.slice(0, -1))) : ids.includes(k)))
}

/** What can be worn or wielded, and so is kept as single things rather than in stacks. */
export const EQUIPPABLE = new Set(['weapon', 'armor', 'shield', 'wondrous', 'ring', 'rod', 'staff', 'wand', 'magic armor', 'magic weapon'])
/** Whether identical ones go in one stack. */
export const stacks = (it?: ItemDef) => !it || !EQUIPPABLE.has(it.type)

/** Gems, art objects and trade bars: as good as money, so they sell for all they're worth. */
export const isTreasure = (it?: ItemDef) => !!it?.tags?.includes('treasure')

export const ITEM_CATS = ['Armor', 'Potion', 'Ring', 'Rod', 'Scroll', 'Staff', 'Wand', 'Weapon', 'Wondrous', 'Food & drink', 'Treasure', 'Generic forms', 'Other gear']
/** D&D Beyond-style item category. An item's `type` wins; otherwise the name decides ("Potion of…", "Ring of…"). */
export function catOf(it: ItemDef) {
  const t = it.type.toLowerCase(), n = it.name.toLowerCase()
  if (it.tags?.includes('generic')) return 'Generic forms'
  if (t === 'armor' || t === 'shield') return 'Armor'
  if (t === 'weapon') return 'Weapon'
  for (const c of ['potion', 'ring', 'rod', 'scroll', 'staff', 'wand']) {
    if (t === c || n.startsWith(`${c} `)) return c[0].toUpperCase() + c.slice(1)
  }
  if (isTreasure(it)) return 'Treasure'
  if (t === 'wondrous') return 'Wondrous'
  if (t === 'food' || (it.food ?? 0) > 0) return 'Food & drink'
  return 'Other gear'
}

/** Whether an item can hold others. */
export const isContainer = (it?: ItemDef) => !!it && (!!it.tags?.includes('container') || it.capacity !== undefined)

/** Short type line under an item's name: "Light Armor", "Martial Weapon", "Wondrous item"… */
export function typeLine(it: ItemDef) {
  if (it.type === 'weapon' || it.type === 'magic weapon') return [it.category && `${it.category[0].toUpperCase()}${it.category.slice(1)}`, it.ranged ? 'Ranged' : 'Melee', 'Weapon'].filter(Boolean).join(' ')
  if (it.type === 'armor' || it.type === 'magic armor') return `${it.armorType ? `${it.armorType[0].toUpperCase()}${it.armorType.slice(1)} ` : ''}Armor`
  if (it.type === 'shield') return 'Shield'
  return catOf(it) === 'Other gear' ? (it.type === 'gear' ? 'Adventuring gear' : it.type[0].toUpperCase() + it.type.slice(1)) : catOf(it)
}
