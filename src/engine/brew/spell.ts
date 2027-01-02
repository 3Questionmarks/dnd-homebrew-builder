// The homebrew editor's spells: written the way content/spells has them. The form works on the spell's own fields;
// what it doesn't show (summons, forms, tables…) is kept as it was, and what it does while it lasts is the feat
// form's table of modifiers.
import { stringify } from 'yaml'
import { DAMAGE_TYPES } from '../dice'
import { slug } from '../loader'
import { roundsIn } from '../spells'
import type { Effect, SpellLater } from '../types'
import { givesOf, partsOf, type Gives } from './mods'

/** One part of its damage: "8d6 fire" */
export interface DamageRow { dice: string; type: string }
/** What it lets you do on later turns, as the form shows it: the rest of each is kept */
export interface LaterRow { name: string; takes: '' | 'action' | 'bonus' | 'reaction'; rolls: boolean; note: string; rest: Record<string, unknown> }
export interface SpellForm {
  /** every field of the spell but these below, as written */
  doc: Record<string, unknown>
  damage: DamageRow[]
  upcast: DamageRow[]
  later: LaterRow[]
  gives: Gives
  swap: '' | 'replaces' | 'alongside'
  of: string
  needs: string[]
  needsBooks?: string[]
}

const TYPE = new RegExp(`^(.*?)\\s*\\b(${DAMAGE_TYPES.join('|')})$`, 'i')
/** "8d6 fire + 5d6 radiant" in rows, and back */
export function damageRows(s: unknown): DamageRow[] {
  if (typeof s !== 'string' || !s.trim()) return []
  return s.split('+').map((p) => p.trim()).filter(Boolean).map((p) => { const m = p.match(TYPE); return m ? { dice: m[1].trim(), type: m[2].toLowerCase() } : { dice: p, type: '' } })
}
export const damageText = (rows: DamageRow[]) => rows.filter((r) => r.dice.trim()).map((r) => `${r.dice.trim()}${r.type ? ` ${r.type}` : ''}`).join(' + ') || undefined

const OWN = ['kind', 'damage', 'upcast', 'later', 'effects', 'replaces', 'alongside', 'needsHomebrew', 'needsBooks']
const LATER = ['name', 'takes', 'rolls', 'note']

export const emptySpell = (): SpellForm => ({
  doc: { name: '', level: 1, school: 'evocation', classes: [], time: 'action', range: '60 feet', components: 'VS', duration: 'Instantaneous', description: '' },
  damage: [], upcast: [], later: [], gives: { mods: [], groups: [] }, swap: '', of: '', needs: [],
})

export function spellForm(d: Record<string, unknown>): SpellForm {
  const swap = d.replaces ? 'replaces' : d.alongside ? 'alongside' : ''
  const later = Array.isArray(d.later) ? (d.later as SpellLater[]).map((l) => ({
    name: String(l.name ?? ''), takes: (l.takes ?? '') as LaterRow['takes'], rolls: !!l.rolls, note: String(l.note ?? ''),
    rest: Object.fromEntries(Object.entries(l).filter(([k]) => !LATER.includes(k))),
  })) : []
  return {
    doc: Object.fromEntries(Object.entries(d).filter(([k]) => !OWN.includes(k))),
    damage: damageRows(d.damage), upcast: damageRows(d.upcast), later,
    gives: givesOf((Array.isArray(d.effects) ? d.effects : []) as Effect[], []),
    swap, of: swap ? String(d[swap]) : '', needs: [],
  }
}

/** Duration changed: the rounds it lasts, worked out from it, unless they can't be */
export function withDuration(doc: Record<string, unknown>, duration: string): Record<string, unknown> {
  const { rounds: _, ...rest } = doc, n = roundsIn(duration)
  return { ...rest, duration, ...(n ? { rounds: n } : {}) }
}

const empty = (v: unknown) => v === undefined || v === null || v === '' || v === false || (Array.isArray(v) && !v.length)
/** The spell as the content files have it */
export function spellOf(f: SpellForm): Record<string, unknown> {
  const doc = Object.fromEntries(Object.entries(f.doc).filter(([, v]) => !empty(v)))
  const name = String(f.doc.name ?? '').trim()
  if (doc.id && doc.id === slug(name)) delete doc.id
  const level = Number(f.doc.level ?? 0)
  const fx = partsOf(f.gives).effects
  const later = f.later.filter((l) => l.name.trim()).map((l) => ({ name: l.name.trim(), ...(l.takes ? { takes: l.takes } : {}), ...(l.rolls ? { rolls: true } : {}), ...(l.note.trim() ? { note: l.note.trim() } : {}), ...l.rest }))
  const damage = damageText(f.damage), upcast = damageText(f.upcast)
  return {
    name, level, ...doc,
    // cantrips' damage grows with character level
    ...(level === 0 && damage && f.doc.cantrip === undefined && !f.doc.timesCantrip ? { cantrip: true } : {}), ...(level !== 0 ? { cantrip: undefined } : {}),
    ...(damage ? { damage } : {}), ...(upcast && level > 0 ? { upcast } : {}),
    ...(later.length ? { later } : {}), ...(fx.length ? { effects: fx } : {}),
    ...(f.swap && f.of ? { [f.swap]: f.of } : {}),
    ...(f.needs.length ? { needsHomebrew: f.needs } : {}), ...(f.needsBooks?.length ? { needsBooks: f.needsBooks } : {}),
  }
}

const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
export const spellFile = (s: Record<string, unknown>) => stringify({ kind: 'spell', ...clean(s) }, { lineWidth: 0 })
