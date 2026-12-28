import { iconPath, type IconName } from './Icon'
import { baseEffect, effectDef } from '../engine/effects'
import { ownDef } from '../engine/spells'
import type { Character, Registry } from '../engine/types'
import { spellIcon } from './spells/show'

// Which icon stands for each condition (c:) and effect (e:), and the tags for days without rest or food (d:). One that
// isn't here, such as a homebrew condition, always shows its name.
const ICONS: Record<string, IconName> = {
  'c:blinded': 'blinded', 'c:charmed': 'charmed', 'c:deafened': 'deafened', 'c:exhaustion': 'exhaustion', 'c:frightened': 'frightened',
  'c:grappled': 'grappled', 'c:incapacitated': 'incapacitated', 'c:invisible': 'invisible', 'c:paralyzed': 'paralyzed', 'c:petrified': 'petrified',
  'c:poisoned': 'poisoned', 'c:prone': 'prone', 'c:restrained': 'restrained', 'c:stunned': 'stunned', 'c:unconscious': 'unconscious',
  'e:lightLoad': 'feather', 'e:loadEncumbered': 'backpack', 'e:encumbered': 'backpack', 'e:loadHeavy': 'strain', 'e:heavilyEncumbered': 'strain',
  'e:loadOver': 'anvil', 'e:overCapacity': 'anvil', 'e:immobileLoad': 'stuck',
  'e:bloodied': 'bloodied', 'e:raging': 'raging', 'e:hasted': 'hasted', 'e:lethargic': 'incapacitated', 'e:concentrating': 'concentrating', 'e:dashing': 'dashing', 'e:disengaging': 'disengaging',
  'e:reckless': 'reckless', 'e:stonecunning': 'stonecunning', 'e:hidden': 'hidden', 'e:dodging': 'dodging', 'e:readied': 'time', 'e:surging': 'surging', 'e:tacticalShift': 'shift',
  'e:blessed': 'blessed', 'e:inspired': 'inspired', 'e:helped': 'helped', 'e:distracting': 'opening', 'e:distracted': 'distracted', 'e:stable': 'stable', 'e:dead': 'dieSkull', 'e:raised': 'dieBones',
  'd:norest': 'norest', 'd:nofood': 'hungry',
}
/** `own`: the icon of the card an effect comes from. */
export const conditionIcon = (key: string, own?: string): IconName | undefined => (own && iconPath(own) ? own as IconName : ICONS[key.slice(0, 2) + baseEffect(key.slice(2))])
/** The icon an effect brings itself: its card's, or for whoever cast a spell on something else ("Haste - Caster"), the one
 *  of what it gives, else the spell's. `char`: whose it is, for spells only they have. */
export function effectIcon(reg: Registry, id: string, char?: Character): string | undefined {
  const spell = id.match(/^caster:([^~@#]+)/)?.[1]
  if (!spell) return effectDef(reg, id)?.icon
  const mine = char?.settings?.spells?.list?.find((s) => `own_${s.id}` === spell), d = Object.hasOwn(reg.spells, spell) ? reg.spells[spell] : mine && ownDef(reg, mine)
  return d && ((d.gives && conditionIcon(`e:${d.gives}`, effectDef(reg, d.gives)?.icon)) || spellIcon(d))
}
