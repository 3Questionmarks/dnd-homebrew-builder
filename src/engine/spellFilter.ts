import { DAMAGE_TYPES } from './dice'
import { kindOf, levelName } from './spells'
import type { Registry, SpellDef, SpellPart } from './types'

// Searching and filtering spells: the character's own on the sheet and the hotbar, and all of them when adding one.

/** What a spell is for, as its `tags`. */
export const SPELL_TAGS = ['buff', 'communication', 'control', 'creation', 'damage', 'debuff', 'deception', 'detection', 'environment', 'exploration', 'foreknowledge', 'healing', 'movement', 'negation', 'scrying', 'shapechanging', 'social', 'summoning', 'teleportation', 'utility', 'warding']

const parts = (d: SpellDef): SpellPart[] => [d, ...(d.also ?? [])]
export const tagsOf = (d: SpellDef): string[] => d.tags?.length ? d.tags : [...(parts(d).some((p) => p.damage) ? ['damage'] : []), ...(parts(d).some((p) => p.heal) ? ['healing'] : [])]
const damageOf = (d: SpellDef) => DAMAGE_TYPES.filter((t) => parts(d).some((p) => p.types?.includes(t) || new RegExp(`\\b${t}\\b`).test(p.damage ?? '')))
/** action, bonus, reaction, minute or hour */
const timeOf = (d: SpellDef) => kindOf(d) ?? (/hour/.test(d.time ?? '') ? 'hour' : /minute/.test(d.time ?? '') ? 'minute' : undefined)

export type FilterKey = 'level' | 'keep' | 'cls' | 'tag' | 'condition' | 'time' | 'save' | 'type' | 'attack' | 'school'
export type SpellFilter = Partial<Record<FilterKey, string[]>>
/** A spell to look through; `classes`: what it's from here, when that isn't its class lists. */
export interface Found { def: SpellDef; classes?: string[] }

/** What a spell is under each filter. */
export function facetsOf({ def: d, classes }: Found): Record<FilterKey, string[]> {
  const some = (x: (string | undefined | false)[]) => [...new Set(x.filter((v): v is string => !!v))]
  return {
    level: [String(d.level)], keep: some([d.concentration && 'concentration', d.ritual && 'ritual']), cls: classes ?? d.classes ?? [], tag: tagsOf(d),
    condition: some([...(d.inflicts ?? []), ...(d.conditions ?? [])]), time: some([timeOf(d)]), save: some(parts(d).map((p) => p.save)), type: damageOf(d), attack: some(parts(d).map((p) => p.attack)), school: some([d.school]),
  }
}
const ORDER: Partial<Record<FilterKey, string[]>> = { time: ['action', 'bonus', 'reaction', 'minute', 'hour'], save: ['str', 'dex', 'con', 'int', 'wis', 'cha'], attack: ['ranged', 'melee'], keep: ['concentration', 'ritual'] }
/** What there is to pick from in these spells, for one filter. */
export function choicesOf(list: Found[], key: FilterKey): string[] {
  const at = (x: string) => { const i = ORDER[key]?.indexOf(x) ?? -1; return i < 0 ? 99 : i }
  return [...new Set(list.flatMap((x) => facetsOf(x)[key]))].sort((a, b) => at(a) - at(b) || a.localeCompare(b))
}
/** Any of what's picked in one filter, and all of the filters. */
export function passes(x: Found, f: SpellFilter): boolean {
  const has = facetsOf(x)
  return (Object.keys(f) as FilterKey[]).every((k) => !f[k]?.length || f[k]!.some((v) => has[k].includes(v)))
}

const TIME_WORDS: Record<string, string> = { action: 'action', bonus: 'bonus action', reaction: 'reaction' }
/** How well a spell fits the words looked for: 0 not at all, more is better. Every word has to be somewhere in it, and its name counts most. */
export function fits({ def: d, classes }: Found, find: string, reg: Registry, more = ''): number {
  const q = find.trim().toLowerCase().replace(/’/g, "'")
  if (!q) return 1
  const names = [d.name, ...(d.aliases ?? [])].map((n) => n.toLowerCase().replace(/’/g, "'"))
  if (names.some((n) => n.startsWith(q))) return 4
  if (names.some((n) => n.includes(q))) return 3
  const f = facetsOf({ def: d, classes }), nth = ['cantrip', '1st', '2nd', '3rd'][d.level] ?? `${d.level}th`
  const words = [...names, levelName(d.level), nth, `${nth} level`, ...f.keep, ...f.cls.map((c) => reg.classes[c]?.name ?? c), ...f.tag, ...f.condition, ...f.type, ...f.school, d.time, TIME_WORDS[f.time[0]], d.range, d.area, ...f.attack.map((a) => `${a} attack`), ...f.save.map((s) => `${reg.rules.abilities.find((a) => a.id === s)?.name ?? s} save`), more]
  const hay = ` ${words.filter(Boolean).join(' ').toLowerCase().replace(/[^a-z0-9']+/g, ' ')}`
  return q.split(/[^a-z0-9']+/).filter(Boolean).every((w) => hay.includes(` ${w}`)) ? 2 : 0
}
