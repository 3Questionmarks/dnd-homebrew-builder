import { slotOf } from '../../engine/equipment'
import type { Feature, InventoryEntry, ItemDef, Registry } from '../../engine/types'
import { conditionIcon } from '../conditionIcons'
import { SLOT_ICONS } from '../Equipment'
import type { IconName } from '../Icon'
import { weaponIcon } from '../weaponIcon'

// Which icon stands for each thing in the book. Nothing is drawn for the hotbar: they're all from the site's own set.

const COMMON: Record<string, IconName> = {
  Attack: 'attack', 'Opportunity Attack': 'attack', Dash: 'dashing', Disengage: 'disengaging', Dodge: 'dodging', Help: 'helped', Hide: 'hidden',
  Influence: 'roleTalk', Magic: 'roleStaff', Ready: 'time', Search: 'opening', Study: 'roleBook', Utilize: 'roleKey',
}
export const commonIcon = (name: string): IconName => COMMON[name] ?? 'effect'

export const featureIcon = (f: Feature): IconName => (f.applies && conditionIcon(`e:${f.applies}`)) || (f.use?.heal ? 'hp' : f.tempHp ? 'ac' : 'effect')

const SKILLS: Record<string, IconName> = {
  acrobatics: 'speed', animal_handling: 'rolePaw', arcana: 'roleStaff', athletics: 'strain', deception: 'dieImp', history: 'roleQuill', insight: 'dieEye', intimidation: 'dieSkull', investigation: 'roleSpyglass',
  medicine: 'roleHealer', nature: 'roleLeaves', perception: 'opening', performance: 'music', persuasion: 'roleTalk', religion: 'roleHoly', sleight_of_hand: 'roleCoins', stealth: 'hidden', survival: 'roleCompass',
}
export const skillIcon = (id: string): IconName => SKILLS[id] ?? 'dice'

const TYPES: Record<string, IconName> = { potion: 'rolePotion', scroll: 'roleQuill', wand: 'wWand', rod: 'wWand', staff: 'wStaff', food: 'rolePot', ring: 'slotRing', shield: 'ac' }
export function itemIcon(reg: Registry, it: ItemDef, e?: InventoryEntry): IconName {
  const held = e && weaponIcon(reg, e)
  if (held && held !== 'slotHand') return held
  if (TYPES[it.type]) return TYPES[it.type]
  const slot = slotOf(it)
  return slot === 'hand' || !SLOT_ICONS[slot] || SLOT_ICONS[slot] === 'slotOther' ? 'bag' : SLOT_ICONS[slot]
}
