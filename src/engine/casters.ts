// What a character casts spells with. A class says its own spellcasting ability, a feature's spells say theirs, and
// each has a save DC and attack bonus of its own: the stats spell.dc.<class or ability> and spell.attack.<…>.
import { classesOf } from './classes'
import type { Character, Registry } from './types'

export interface Caster {
  /** a class, an ability for spells no class gives, or '' with neither */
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

/** Everything the character has spells from: its classes, those its spells count for, and the features with an ability of their own. */
export function castersOf(char: Character, reg: Registry): Caster[] {
  const book = char.settings?.spells ?? {}, known = (id?: string) => (id && reg.rules.abilities.some((a) => a.id === id) ? id : undefined), out: Caster[] = []
  const add = (cls: string, given?: string) => {
    if (out.some((x) => x.id === cls) || !known(given)) return
    const mine = known(book.classAbility?.[cls])
    out.push({ id: cls, name: reg.classes[cls]?.name ?? cls.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase()), ability: mine ?? given, given, own: true })
  }
  for (const c of classesOf(char)) if (reg.classes[c.id]?.spellcasting || (c.subclassId && reg.subclasses[c.subclassId]?.spellcasting) || reg.rules.abilities.some((a) => a.casters?.includes(c.id))) add(c.id, givenAbility(reg, c.id, c.subclassId))
  for (const s of book.list ?? []) if (s.cls) add(s.cls, givenAbility(reg, s.cls))
  const loose = (book.list ?? []).filter((s) => known(s.ability) && !out.some((x) => x.own && x.id === s.cls))
  for (const id of new Set(loose.map((s) => s.ability!))) {
    const from = [...new Set(loose.filter((s) => s.ability === id).map((s) => s.from ?? ''))]
    out.push({ id, name: (from.length === 1 && from[0]) || reg.rules.abilities.find((a) => a.id === id)!.name, ability: id, own: false })
  }
  return out.length ? out : [{ id: '', name: '', ability: known(book.ability), own: true }]
}
