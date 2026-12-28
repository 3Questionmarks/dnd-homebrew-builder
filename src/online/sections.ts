import type { Character } from '../engine/types'

// What a player can hide on their sheet. The database takes hidden sections out before sending a sheet to anyone
// (private.section_of and private.section_default in the migrations); this list is for the switches and must match it.

export type Who = 'all' | 'dm' | 'me'
export const SECTIONS: { id: string; name: string; start: Who }[] = [
  { id: 'about', name: 'Appearance, alignment and faith', start: 'all' },
  { id: 'personality', name: 'Personality traits', start: 'dm' },
  { id: 'ideals', name: 'Ideals', start: 'dm' },
  { id: 'bonds', name: 'Bonds', start: 'dm' },
  { id: 'flaws', name: 'Flaws', start: 'dm' },
  { id: 'organizations', name: 'Organizations', start: 'dm' },
  { id: 'allies', name: 'Allies', start: 'dm' },
  { id: 'enemies', name: 'Enemies', start: 'dm' },
  { id: 'backstory', name: 'Backstory', start: 'dm' },
  { id: 'other', name: 'Other', start: 'dm' },
  { id: 'possessions', name: 'Possessions', start: 'all' },
  { id: 'coins', name: 'Coins', start: 'all' },
  { id: 'notes', name: 'Notes', start: 'dm' },
  { id: 'journal', name: 'Journal', start: 'dm' },
  { id: 'quests', name: 'Quests', start: 'dm' },
]
const ABOUT = ['age', 'height', 'weight', 'hair', 'eyes', 'skin', 'gender', 'alignment', 'faith', 'lifestyle']

/** The section a saved field is in, or null for the sheet itself, which everyone in the campaign can see. */
export function sectionOf(path: string): string | null {
  if (path.startsWith('details.')) { const f = path.slice(8); return ABOUT.includes(f) ? 'about' : f }
  if (path === 'currency') return 'coins'
  if (path === 'questTags') return 'quests'
  if (path === 'downtimes') return 'notes'
  return SECTIONS.some((s) => s.id === path) ? path : null
}

const FIELDS: Record<string, string> = {
  hp: 'hit points', conditions: 'conditions', activeEffects: 'effects', effectRounds: 'effects', effectsOff: 'effects', effectFrom: 'effects', concentratingOn: 'effects', exhaustion: 'Exhaustion', inventory: 'inventory', currency: 'coins', level: 'level', choices: 'choices',
  baseScores: 'ability scores', abilityAdjust: 'ability scores', statAdjust: 'modifiers', resourcesUsed: 'limited uses', deathSaves: 'death saves', inspiration: 'Heroic Inspiration', possessions: 'possessions', name: 'name',
  classId: 'class', subclassId: 'subclass', speciesId: 'species', backgroundId: 'background', customFeatures: 'custom features', profOverride: 'proficiencies', defenses: 'defenses', portrait: 'portrait', hitDiceUsed: 'Hit Dice', clock: 'time', partyTime: 'time', fight: 'turn-based mode', turnBased: 'turn-based mode', turnUsed: 'actions used', lastRestEnd: 'time', draw: 'cards drawn', usesGiven: 'limited uses', projects: 'projects', restWork: 'projects',
}
export const fieldName = (path: string) => {
  if (path === 'settings.levelClasses' || path === 'settings.classSubclass') return 'classes'
  if (path === 'settings.hitDiceSpent') return 'Hit Dice'
  if (path === 'settings.readied') return 'effects'
  if (path === 'settings.spells') return 'spells'
  if (path === 'settings.attuning') return 'Attunement'
  if (path.startsWith('settings.')) return path === 'settings.xp' ? 'XP' : /^settings\.hp/.test(path) ? 'hit points' : 'settings'
  const s = sectionOf(path)
  return FIELDS[path] ?? (s ? SECTIONS.find((x) => x.id === s)?.name.toLowerCase() : undefined) ?? path.replace(/([A-Z])/g, ' $1').toLowerCase()
}

type Data = Record<string, unknown>
/** What changed between two copies of a sheet, field by field, as the database takes it (edit_party_sheet). */
export function changes(from: Omit<Character, 'id'>, to: Omit<Character, 'id'>, same: (a: unknown, b: unknown) => boolean): { set: Data; unset: string[] } {
  const set: Data = {}, unset: string[] = []
  const look = (a: Data, b: Data, prefix: string) => {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (same(a[k], b[k]) || (!prefix && k === 'why')) continue
      if (!prefix && (k === 'details' || k === 'settings')) { look((a[k] ?? {}) as Data, (b[k] ?? {}) as Data, `${k}.`); continue }
      if (b[k] === undefined) unset.push(prefix + k)
      else set[prefix + k] = b[k]
    }
  }
  look(from as unknown as Data, to as unknown as Data, '')
  return { set, unset }
}
