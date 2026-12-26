import { itemOf } from '../engine/compute'
import { slotOf } from '../engine/equipment'
import type { InventoryEntry, Registry } from '../engine/types'
import type { IconName } from './Icon'

// The first one the item's name mentions, so the longer names come before the words inside them
const KINDS: [string, IconName][] = [
  ['hand crossbow|light crossbow|heavy crossbow|crossbow', 'wCrossbow'], ['longbow', 'wLongbow'], ['shortbow|bow', 'wShortbow'], ['blowgun', 'wBlowgun'], ['musket|rifle', 'wMusket'], ['pistol|gun', 'wPistol'], ['sling', 'wSling'], ['darts?', 'wDart'],
  ['greatsword|two-handed sword', 'wGreatsword'], ['shortsword', 'wShortsword'], ['rapier', 'wRapier'], ['scimitar|saber|sabre|cutlass', 'wScimitar'], ['dagger|knife', 'slotSide'], ['longsword|broadsword|sword', 'slotHand'],
  ['greataxe', 'wGreataxe'], ['handaxe|hatchet', 'wHandaxe'], ['battleaxe|axe', 'wBattleaxe'], ['halberd', 'wHalberd'], ['glaive', 'wGlaive'], ['trident', 'wTrident'], ['spear|javelin|pike|lance', 'wSpear'],
  ['light hammer', 'wLightHammer'], ['maul', 'wMaul'], ['warhammer|hammer', 'wWarhammer'], ['war pick|pick', 'wWarPick'], ['morningstar', 'wMorningstar'], ['mace', 'wMace'], ['flail', 'wFlail'], ['greatclub|club', 'wClub'],
  ['quarterstaff|staff', 'wStaff'], ['sickle', 'wSickle'], ['whip', 'wWhip'], ['wand|rod', 'wWand'],
]
const find = (text?: string) => {
  if (!text) return undefined
  let first: { at: number; icon: IconName } | undefined
  for (const [words, icon] of KINDS) { const at = text.search(new RegExp(`\\b(${words})\\b`, 'i')); if (at >= 0 && (!first || at < first.at)) first = { at, icon } }
  return first?.icon
}

/** The icon for something held: by its name, by what it was called before it was renamed, or by the weapon it's made from. */
export function weaponIcon(reg: Registry, e: InventoryEntry): IconName | undefined {
  const it = itemOf(reg, e), was = itemOf(reg, { ...e, edits: undefined })
  if (!it || slotOf({ ...it, slot: undefined }) !== 'hand') return undefined
  return find(e.baseId && reg.items[e.baseId]?.name) ?? find(it.name) ?? find(was?.name) ?? find(it.base)
    ?? (it.ammo === 'Bolts' ? 'wCrossbow' : it.ammo === 'Arrows' ? 'wShortbow' : it.damage ? 'slotHand' : undefined)
}
