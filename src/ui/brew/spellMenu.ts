// Spells for the editor's menus: by level, found by name, school or class.
import type { Registry } from '../../engine/types'
import type { MenuItem } from './AddMenu'

/** what goes in the Spells section, not the modifiers */
export const SPELL_TYPES: string[] = ['spell', 'chooseSpell']
const up = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
export const spellMenu = (reg: Registry, skip: string[] = []): MenuItem[] => Object.values(reg.spells).filter((x) => !skip.includes(x.id)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
  .map((x) => ({ id: x.id, name: x.name, group: x.level ? `Level ${x.level}` : 'Cantrips', hint: [x.school && up(x.school), (x.classes ?? []).map(up).join(', ')].filter(Boolean).join(' · ') }))
