import { resolveItem } from './items'
import type { ItemDef, Registry } from './types'

// Homebrew crafting times that belong to an item, used instead of the books' where the rule `itemTimes` is on. An item
// brings its own (`craftHours`), the ones below are for the app's items, and the rules can change any (`craftTimes`).
// All in hours of one person's work, for as many as are sold together (20 arrows).

export const timeKey = (it: ItemDef) => (it.variantId ? `${it.familyId ?? it.id}:${it.variantId}` : it.familyId ?? it.id)
export const itemOfKey = (reg: Registry, key: string) => { const [id, variant] = key.split(':'); return resolveItem(reg, id, { variant }) }

/** Homebrew: times for the app's items that the books are slow with. */
export const ITEM_TIMES: { name: string; hours: number; items: string[] }[] = [
  { name: 'Potion of Healing', hours: 1, items: ['Potion of Healing'] },
  { name: 'Cooked food and rations', hours: 1, items: ['Loaf of Bread', 'Sweet Roll', 'Sausage', 'Roast Chicken', 'Pot of Stew', 'Meat Pie', 'Fruit Tart', 'Rations'] },
  { name: 'Simple things', hours: 1, items: ['Torch', 'Candle', 'Sack', 'String', 'Pole', 'Ink Pen', 'Needles', 'Signal Whistle', 'Sling', 'Sling Bullets', 'Club', 'Greatclub', 'Quarterstaff', 'Druidic Focus (Sprig of mistletoe)'] },
  { name: 'Half a day of work', hours: 4, items: ['Arrows', 'Bolts', 'Firearm Bullets', 'Dart', 'Javelin', 'Spear', 'Basket', 'Pouch', 'Jug', 'Flask', 'Bucket', 'Ladder', 'Oil', 'Ink', 'Perfume'] },
  { name: 'Mixtures', hours: 4, items: ['Acid', "Alchemist's Fire", 'Antitoxin', 'Basic Poison', 'Holy Water'] },
  { name: 'Kits put together', hours: 4, items: ["Healer's Kit", 'Component Pouch', "Climber's Kit"] },
  { name: 'Common potions', hours: 4, items: ['Potion of Climbing', 'Potion of Comprehension'] },
  { name: 'Potion of Healing (Greater)', hours: 4, items: ['Potion of Healing (Greater)'] },
  { name: 'Potion of Healing (Superior)', hours: 16, items: ['Potion of Healing (Superior)'] },
  { name: 'Potion of Healing (Supreme)', hours: 40, items: ['Potion of Healing (Supreme)'] },
  { name: 'Other uncommon potions', hours: 8, items: ['potion:uncommon'] },
  { name: 'Other rare potions', hours: 24, items: ['potion:rare'] },
  { name: 'Other very rare potions', hours: 56, items: ['potion:very rare'] },
  { name: 'Legendary potions', hours: 112, items: ['potion:legendary'] },
  { name: 'Magic ammunition, +1', hours: 8, items: ['Ammunition, +1'] },
  { name: 'Magic ammunition, +2', hours: 24, items: ['Ammunition, +2'] },
  { name: 'Magic ammunition, +3 and of Slaying', hours: 56, items: ['Ammunition, +3', 'Ammunition of Slaying'] },
  { name: 'Magnifying Glass', hours: 8, items: ['Magnifying Glass'] },
  { name: 'Spyglass', hours: 40, items: ['Spyglass'] },
  { name: 'Pistol', hours: 40, items: ['Pistol'] },
  { name: 'Musket', hours: 80, items: ['Musket'] },
]
/** Those times, by the items they're for. An item is in the first group that has it. */
export function itemTimes(reg: Registry): { name: string; hours: number; keys: string[] }[] {
  const all = Object.values(reg.items).filter((it) => !it.tags?.includes('generic')).flatMap((it) => (it.variants?.length ? it.variants.map((v) => resolveItem(reg, it.id, { variant: v.id })!) : [resolveItem(reg, it.id)!])), used = new Set<string>()
  return ITEM_TIMES.map(({ name, hours, items }) => {
    const is = (it: ItemDef) => items.some((x) => (x.startsWith('potion:') ? it.type === 'potion' && it.rarity === x.slice(7) : it.name === x || it.name.startsWith(`${x} (`) && x === 'Ammunition of Slaying'))
    const keys = all.filter(is).map(timeKey).filter((k) => !used.has(k))
    for (const k of keys) used.add(k)
    return { name, hours, keys }
  }).filter((g) => g.keys.length)
}

const cache = new WeakMap<Registry, Map<string, number>>()
/** The time that belongs to an item, if it has one. */
export function ownHours(it: ItemDef, reg: Registry): number | undefined {
  let m = cache.get(reg)
  if (!m) cache.set(reg, (m = new Map(itemTimes(reg).flatMap((g) => g.keys.map((k) => [k, g.hours] as const)))))
  return it.craftHours ?? m.get(timeKey(it))
}
