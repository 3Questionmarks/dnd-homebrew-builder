// What a character casts spells with. A class says its own spellcasting ability, a feature's spells say theirs, and
// each has a save DC and attack bonus of its own: the stats spell.dc.<class or ability> and spell.attack.<…>.
import { classesOf } from './classes'
import type { Character, Registry } from './types'

export interface Caster {
  /** a class, or without any the ability of a feature's spells, or '' with neither */
  id: string
  name: string
  /** what it casts with. Missing: it adds nothing */
  ability?: string
  /** a class's own, where the player has another */
  given?: string
  /** its ability can be overridden for all its spells */
  own: boolean
}

/** The ability a class casts with, before the player's changes. */
export const givenAbility = (reg: Registry, cls: string, subclass?: string): string | undefined =>
  (subclass && reg.subclasses[subclass]?.spellcasting) || reg.classes[cls]?.spellcasting || reg.rules.abilities.find((a) => a.casters?.includes(cls))?.id

/** The classes the character has spells from: its own, and those its spells count for. */
export function castersOf(char: Character, reg: Registry): Caster[] {
  const book = char.settings?.spells ?? {}, known = (id?: string) => (id && reg.rules.abilities.some((a) => a.id === id) ? id : undefined), out: Caster[] = []
  const add = (cls: string, given?: string) => {
    if (out.some((x) => x.id === cls) || !known(given)) return
    const mine = known(book.classAbility?.[cls])
    out.push({ id: cls, name: reg.classes[cls]?.name ?? cls.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase()), ability: mine ?? given, given, own: true })
  }
  for (const c of classesOf(char)) if (reg.classes[c.id]?.spellcasting || (c.subclassId && reg.subclasses[c.subclassId]?.spellcasting) || reg.rules.abilities.some((a) => a.casters?.includes(c.id))) add(c.id, givenAbility(reg, c.id, c.subclassId))
  for (const s of book.list ?? []) if (s.cls) add(s.cls, givenAbility(reg, s.cls))
  if (out.length) return out
  // without a class, a feature's ability is the one there is; several only show on their own spells
  const loose = featureAbilities(char, reg)
  if (loose.length) return loose.length > 1 ? [] : [{ id: loose[0], name: '', ability: loose[0], own: false }]
  return [{ id: '', name: '', ability: known(book.ability), own: true }]
}

/** The abilities of spells that features give, not a class. */
export const featureAbilities = (char: Character, reg: Registry): string[] => [...new Set((char.settings?.spells?.list ?? []).flatMap((s) => (s.ability && !(s.cls && givenAbility(reg, s.cls)) && reg.rules.abilities.some((a) => a.id === s.ability) ? [s.ability] : [])))]
