import { itemOf } from '../engine/compute'
import type { Feature, InventoryEntry, ItemDef, Registry, SpellDef } from '../engine/types'
import { spellIcon, spellType } from './spells/show'

// What colour an action's icon is, by what it is. Each is one of the colours in the settings (uiColours.ts), so a
// change there reaches it everywhere.

const of = (id: string) => `var(--c-${id})`
export const TINTS = { attack: of('ic-attack'), common: of('ic-common'), class: of('ic-class'), other: of('ic-other'), item: of('ic-item'), heal: of('ic-heal'), check: of('ic-check'), spell: of('slot') }

/** Healing, the damage it does, or its school, as its icon shows. */
export function spellTint(d: SpellDef): string {
  if (d.tint) return d.tint
  const type = spellType(d)
  return d.heal ? TINTS.heal : type ? `var(--dmg-${type})` : d.school && spellIcon(d) !== 'effect' ? of(`sch-${d.school}`) : TINTS.spell
}
/** An item's own colour or its rarity's, as its name has. Without either, `plain`. */
export const itemTint = (it: ItemDef | undefined, plain: string = TINTS.item): string =>
  it?.color ?? (it?.rarity && it.rarity.toLowerCase() !== 'common' ? `var(--c-rar-${it.rarity.toLowerCase().replace(/\s+/g, '-')}, ${plain})` : plain)
export const weaponTint = (reg: Registry, e?: InventoryEntry) => itemTint(e && itemOf(reg, e), TINTS.attack)
/** A tint as a plain colour, for a colour picker. */
export function shownColour(tint = ''): string {
  const root = getComputedStyle(document.documentElement), name = /^var\((--[\w-]+)/.exec(tint)?.[1], c = name ? root.getPropertyValue(name).trim() : tint
  return /^#[\da-f]{6}$/i.test(c) ? c : root.getPropertyValue('--text').trim()
}
export const featureTint = (f: Feature, own: boolean) => (f.use?.heal ? TINTS.heal : own ? TINTS.class : TINTS.other)
