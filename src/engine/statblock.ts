// A creature's stat block: read from text as the books print it, and what its lines roll. The rolls come from the words
// ("Melee Attack Roll: +5 … Hit: 7 (1d8 + 3) Piercing damage"), so a block that's typed or pasted in works like any other.
import type { BlockEntry, CreatureDef } from './types'

export const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan']
export const PARTS = [['traits', 'Traits'], ['actions', 'Actions'], ['bonusActions', 'Bonus Actions'], ['reactions', 'Reactions'], ['legendary', 'Legendary Actions']] as const
export type PartKey = typeof PARTS[number][0]
const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'], FULL = ['Strength', 'Dexterity', 'Constitution', 'Intelligence', 'Wisdom', 'Charisma']
export const modOf = (score: number) => Math.floor((score - 10) / 2)
const num = (s: string) => +s.replace(/−|–/g, '-').replace(/[+\s]/g, '')

const LINES: [keyof CreatureDef, RegExp][] = [['skills', /^Skills\s+(.+)/], ['senses', /^Senses\s+(.+)/], ['languages', /^Languages\s+(.+)/], ['resist', /^(?:Damage )?Resistances?\s+(.+)/], ['vulnerable', /^(?:Damage )?Vulnerabilit(?:y|ies)\s+(.+)/], ['immune', /^(?:Damage )?Immunit(?:y|ies)\s+(.+)/], ['gear', /^Gear\s+(.+)/]]
/** The start of a trait or action: "Rock (Recharge 6). Ranged…" */
const ENTRY = /^([A-Z][\w’'/-]*(?:,? (?:[A-Z][\w’'/-]*|of|the|and|or|in|to|from|with|a))*(?: \([^)]*\))?) ?\.\s+(?=\S)/

/** Entries from text, one after the other: "**Bite.** Melee…" or "Bite. Melee…". */
export function entriesFrom(text: string): BlockEntry[] {
  const out: BlockEntry[] = []
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\*+/g, '').trim(), last = out.at(-1), m = line.match(ENTRY)
    if (!line) continue
    if (m && (!last || /[.)!:”"]$/.test(last.text))) out.push({ name: m[1], text: line.slice(m[0].length) })
    else if (last) last.text += (/[a-z]-$/.test(last.text) ? '' : ' ') + line
    else out.push({ name: '', text: line })
  }
  return out
}
export const entriesText = (list: BlockEntry[] | undefined) => (list ?? []).map((e) => `${e.name ? `${e.name}. ` : ''}${e.text}`).join('\n')

/** Read a whole stat block. Anything it doesn't find is left out. */
export function parseBlock(text: string): Partial<CreatureDef> {
  const lines = text.replace(/\r/g, '').replace(/\*+/g, '').split('\n').map((l) => l.trim()).filter(Boolean), out: Partial<CreatureDef> = {}, sized = lines.findIndex((l) => new RegExp(`^(${SIZES.join('|')})\\b.*,`).test(l))
  if (sized > 0) out.name = lines[sized - 1]
  let part: PartKey | undefined, open: keyof CreatureDef | undefined
  const body: Partial<Record<PartKey, string[]>> = {}, scores: Record<string, number> = {}, saves: Record<string, number> = {}
  for (const l of lines.slice(Math.max(0, sized))) {
    const head = PARTS.find(([, n]) => n.toLowerCase() === l.toLowerCase())
    if (head) { part = head[0]; open = undefined; continue }
    if (part) { (body[part] ??= []).push(l); continue }
    const kind = l.match(new RegExp(`^((?:${SIZES.join('|')})(?: or (?:${SIZES.join('|')}))?)\\s+(.+?),\\s*([^,]+)$`))
    if (kind && !out.size) { out.size = kind[1]; out.type = kind[2]; out.alignment = kind[3]; continue }
    const ac = l.match(/^(?:AC|Armor Class)\s+(\d+)/), init = l.match(/Initiative\s+([+−-]?\d+)/), hp = l.match(/^(?:HP|Hit Points)\s+(\d+)(?:\s*\(([^)]+)\))?/), speed = l.match(/^Speed\s+(.+)/), cr = l.match(/^(?:CR|Challenge)\s+([\d/]+|None)/)
    if (ac || init) { if (ac) out.ac = +ac[1]; if (init) out.init = num(init[1]); open = undefined; continue }
    if (hp) { out.hp = +hp[1]; if (hp[2]) out.hpDice = hp[2].replace(/−/g, '-'); open = undefined; continue }
    if (speed) { out.speed = speed[1]; open = 'speed'; continue }
    if (cr) { out.cr = cr[1]; const pb = l.match(/PB\s*\+(\d+)/); if (pb) out.pb = +pb[1]; open = undefined; continue }
    const abs = [...l.matchAll(/\b(str|dex|con|int|wis|cha)\s+(\d+)(?:\s*\|?\s*([+−-]\d+)\s*\|?\s*([+−-]\d+))?/gi)]
    if (abs.length) { for (const [, a, n, mod, save] of abs) { scores[a.toLowerCase()] = +n; if (save && num(save) !== num(mod)) saves[a.toLowerCase()] = num(save) } open = undefined; continue }
    const line = LINES.find(([, re]) => re.test(l))
    if (line) { (out as Record<string, unknown>)[line[0]] = l.match(line[1])![1]; open = line[0]; continue }
    if (open && !/^(Ability|Score|Mod|Save)\b/i.test(l)) (out as Record<string, unknown>)[open] = `${out[open] as string} ${l}`
  }
  if (Object.keys(scores).length) out.scores = scores
  if (Object.keys(saves).length) out.saves = saves
  for (const [k, list] of Object.entries(body)) out[k as PartKey] = entriesFrom(list.join('\n'))
  return out
}

// ---------- what a line rolls ----------

export interface EntryRolls { attack?: { bonus: number; ranged?: boolean }; save?: { ability: string; dc: number; half?: boolean }; damage?: string; heal?: string }
const dice = (s: string) => s.replace(/−/g, '-').replace(/\s/g, '').replace(/\+-/g, '-')
export function rollsOf(e: BlockEntry): EntryRolls {
  const out: EntryRolls = {}, t = e.text.replace(/\[\/?\w+(?:=[^\]]*)?\]/g, '')
  const hit = t.match(/(Melee|Ranged|Melee or Ranged) Attack Roll:\s*([+−-]?\d+)/i) ?? t.match(/(Melee|Ranged|Melee or Ranged)(?: Weapon| Spell)? Attack:\s*([+−-]?\d+) to hit/i)
  if (hit) out.attack = { bonus: num(hit[2]), ...(/^ranged/i.test(hit[1]) ? { ranged: true } : {}) }
  const save = t.match(new RegExp(`(${FULL.join('|')}) Saving Throw:\\s*DC (\\d+)`, 'i')) ?? undefined, old = save ? undefined : t.match(new RegExp(`DC (\\d+) (${FULL.join('|')}) saving throw`, 'i'))
  if (save || old) out.save = { ability: ABILITIES[FULL.findIndex((f) => f.toLowerCase() === (save ? save[1] : old![2]).toLowerCase())], dc: +(save ? save[2] : old![1]), ...(/half (?:as much )?damage/i.test(t) ? { half: true } : {}) }
  // each "7 (1d8 + 3) Piercing damage", or without dice "1 Slashing damage"; what comes with an "or" or an "if" is left for the reader
  const from = t.search(/\b(Hit|Failure|Failed Save):/i), said = (from < 0 ? t : t.slice(from)).split(/\.\s|, or \d| or \d+ \(/)[0]
  const dmg = [...said.matchAll(/(?:\d+\s*\(([^)]*\d*d\d+[^)]*)\)|(\d*d\d+(?:\s*[+−-]\s*\d+)*)|(\d+))\s+([A-Z][a-z]+)\s+damage/g)]
  if (dmg.length && (out.attack || out.save)) out.damage = dmg.map((m) => `${dice(m[1] ?? m[2] ?? m[3])} ${m[4].toLowerCase()}`).join(' + ')
  const heal = t.match(/regains? (?:a number of )?Hit Points equal to (\d*d\d+(?:\s*[+−-]\s*\d+)*)/i)
  if (heal) out.heal = dice(heal[1])
  return out
}
/** Skills as bonuses: "Athletics +5, Perception +3". */
export const skillsOf = (s = '') => [...s.matchAll(/([A-Z][A-Za-z ]+?)\s+([+−-]\d+)/g)].map((m) => ({ name: m[1].trim(), bonus: num(m[2]) }))
