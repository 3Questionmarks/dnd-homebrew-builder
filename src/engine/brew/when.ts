// "Only while": a modifier's `when` formula as parts the editor can show, each true or not (all of them needed),
// and back. A formula it can't read as parts stays whole as one of your own.
import { effectOptions } from '../effectList'
import type { Registry } from '../types'

export type WhenPart = { not?: boolean } & (
  | { k: 'armored' }
  | { k: 'armor'; t: 'light' | 'medium' | 'heavy' }
  | { k: 'shield' }
  | { k: 'twoWeapons' }
  | { k: 'effect'; id: string }
  | { k: 'condition'; id: string }
  | { k: 'level'; n: number }
  | { k: 'classLevel'; n: number }
  | { k: 'formula'; f: string }
)

/** one part as a formula */
function partFormula(p: WhenPart): string {
  if (p.k === 'level' || p.k === 'classLevel') return `${p.k === 'level' ? 'level.total' : 'level'} ${p.not ? '<' : '>='} ${p.n}`
  if (p.k === 'formula') return p.not ? `!(${p.f})` : p.f.includes('||') ? `(${p.f})` : p.f
  const name = p.k === 'armored' ? 'armored' : p.k === 'armor' ? `armor.${p.t}` : p.k === 'shield' ? 'shield' : p.k === 'twoWeapons' ? 'twoWeapons' : `${p.k}.${p.id.replace(':', '.')}`
  return p.not ? `!${name}` : name
}

/** The formula for some parts, all of them needed; none is always. */
export const whenFormula = (parts: WhenPart[]): string | undefined => {
  const ok = parts.filter((p) => p.k !== 'formula' || p.f.trim())
  return ok.length ? ok.map(partFormula).join(' && ') : undefined
}

/** one piece of a formula as a part, if it's one the editor knows */
function partOf(s: string): WhenPart | undefined {
  const t = s.trim(), not = t.startsWith('!') && !t.startsWith('!='), x = not ? t.slice(1).trim() : t
  let m: RegExpMatchArray | null
  if ((m = x.match(/^level(\.total)?\s*(>=|<)\s*(\d+)$/)) && !not) return { k: m[1] ? 'level' : 'classLevel', n: +m[3], ...(m[2] === '<' ? { not: true } : {}) }
  if (x === 'armored') return { k: 'armored', ...(not ? { not } : {}) }
  if ((m = x.match(/^armor\.(light|medium|heavy)$/))) return { k: 'armor', t: m[1] as 'light', ...(not ? { not } : {}) }
  if (x === 'shield') return { k: 'shield', ...(not ? { not } : {}) }
  if (x === 'twoWeapons') return { k: 'twoWeapons', ...(not ? { not } : {}) }
  if ((m = x.match(/^effect\.spell\.([a-z0-9_]+)$/))) return { k: 'effect', id: `spell:${m[1]}`, ...(not ? { not } : {}) }
  if ((m = x.match(/^(effect|condition)\.([a-z0-9_]+)$/))) return { k: m[1] as 'effect', id: m[2], ...(not ? { not } : {}) }
  return undefined
}

/** A `when` formula as parts: pieces joined by && at the top, each one the editor knows; otherwise the whole of it as your own */
export function whenParts(f: string | number | undefined): WhenPart[] {
  if (f === undefined || String(f).trim() === '') return []
  const s = String(f)
  // split on && outside brackets; || or brackets at the top make it one formula
  const pieces: string[] = []
  let depth = 0, start = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(') depth++
    else if (s[i] === ')') depth--
    else if (depth === 0 && s.startsWith('&&', i)) { pieces.push(s.slice(start, i)); start = i + 2; i++ }
  }
  pieces.push(s.slice(start))
  const parts = pieces.map(partOf)
  return parts.every(Boolean) ? (parts as WhenPart[]) : [{ k: 'formula', f: s.trim() }]
}

const ARMOR = { light: 'light', medium: 'medium', heavy: 'heavy' }
/** What a part says: "Wearing heavy armor", "Not raging", "Level 5+" */
export function whenPartText(p: WhenPart, reg: Registry): string {
  switch (p.k) {
    case 'armored': return p.not ? 'Wearing no armor' : 'Wearing armor'
    case 'armor': return `${p.not ? 'Not wearing' : 'Wearing'} ${ARMOR[p.t]} armor`
    case 'shield': return p.not ? 'Without a shield' : 'Holding a shield'
    case 'twoWeapons': return p.not ? 'Not a weapon in each hand' : 'A weapon in each hand'
    case 'effect': { const n = effectOptions(reg).find((e) => e.id === p.id)?.name ?? p.id; return p.not ? `Not ${n.toLowerCase()}` : n }
    case 'condition': { const n = Object.values(reg.glossary).find((g) => g.category === 'condition' && g.id === p.id)?.name ?? p.id; return p.not ? `Not ${n}` : n }
    case 'level': return p.not ? `Below level ${p.n}` : `Level ${p.n}+`
    case 'classLevel': return p.not ? `Below class level ${p.n}` : `Class level ${p.n}+`
    case 'formula': return p.not ? `Not ${p.f}` : p.f
  }
}

/** All of a `when` as words: "Always" with none */
export const whenText = (f: string | number | undefined, reg: Registry) => {
  const parts = whenParts(f)
  return parts.length ? parts.map((p) => whenPartText(p, reg)).join(', ') : 'Always'
}
