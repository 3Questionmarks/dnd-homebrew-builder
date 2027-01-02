// The homebrew editor's spells: written the way content/spells has them. The form works on the spell's own fields;
// what it doesn't show (summons, forms, tables…) is kept as it was, and what it does while it lasts is the feat
// form's table of modifiers.
import { stringify } from 'yaml'
import { DAMAGE_TYPES } from '../dice'
import { slug } from '../loader'
import { roundsIn } from '../spells'
import type { Effect, SpellDef, SpellLater, SpellStep } from '../types'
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
  /** what it does is chosen from these when it's cast (its `picks`, with what each rolls in `forms`): the first is the spell's own */
  choices?: Choice[]
  /** how it's different at higher levels: `at`, with `roundsAt` and `freeAt` read in */
  steps: SpellStep[]
  later: LaterRow[]
  gives: Gives
  swap: '' | 'replaces' | 'alongside'
  of: string
  needs: string[]
  needsBooks?: string[]
}

/** One of the things a spell does that's picked when it's cast: damage, healing or temporary Hit Points */
export interface Choice { name: string; damage: DamageRow[]; heal: string; temp: string }

const TYPE = new RegExp(`^(.*?)\\s*\\b(${DAMAGE_TYPES.join('|')})$`, 'i')
/** "8d6 fire + 5d6 radiant" in rows, and back */
export function damageRows(s: unknown): DamageRow[] {
  if (typeof s !== 'string' || !s.trim()) return []
  return s.split('+').map((p) => p.trim()).filter(Boolean).map((p) => { const m = p.match(TYPE); return m ? { dice: m[1].trim(), type: m[2].toLowerCase() } : { dice: p, type: '' } })
}
export const damageText = (rows: DamageRow[]) => rows.filter((r) => r.dice.trim()).map((r) => `${r.dice.trim()}${r.type ? ` ${r.type}` : ''}`).join(' + ') || undefined

const OWN = ['kind', 'damage', 'upcast', 'later', 'effects', 'replaces', 'alongside', 'needsHomebrew', 'needsBooks', 'at', 'roundsAt', 'freeAt']
const ROLLED = ['damage', 'heal', 'temp']
const LATER = ['name', 'takes', 'rolls', 'note']

export const emptySpell = (): SpellForm => ({
  doc: { name: '', level: 1, school: 'evocation', classes: [], time: 'action', range: '60 feet', components: 'VS', duration: 'Instantaneous', description: '' },
  damage: [], upcast: [], steps: [], later: [], gives: { mods: [], groups: [] }, swap: '', of: '', needs: [],
})

export function spellForm(d: Record<string, unknown>): SpellForm {
  const swap = d.replaces ? 'replaces' : d.alongside ? 'alongside' : ''
  const later = Array.isArray(d.later) ? (d.later as SpellLater[]).map((l) => ({
    name: String(l.name ?? ''), takes: (l.takes ?? '') as LaterRow['takes'], rolls: !!l.rolls, note: String(l.note ?? ''),
    rest: Object.fromEntries(Object.entries(l).filter(([k]) => !LATER.includes(k))),
  })) : []
  // a choice of what it rolls, when its forms change nothing else
  const forms = d.forms as SpellDef['forms'], picks = Array.isArray(d.picks) ? d.picks.map(String) : []
  const rolled = !!forms && picks.length > 1 && Object.values(forms).every((x) => Object.keys(x ?? {}).every((k) => ROLLED.includes(k)))
  const names = Array.isArray(d.pickNames) ? d.pickNames.map(String) : picks
  const choices = rolled ? picks.map((p, i): Choice => {
    const x = (i === 0 ? forms![p] ?? {} : forms![p] ?? {}) as Record<string, unknown>, own = (k: string) => (k in x ? x[k] : d[k])
    return { name: names[i] ?? p, damage: damageRows(own('damage')), heal: String(own('heal') ?? ''), temp: String(own('temp') ?? '') }
  }) : undefined
  // the steps: its own, then how long it lasts and whether it needs Concentration from some levels on
  const steps: SpellStep[] = (Array.isArray(d.at) ? d.at as SpellStep[] : []).map((s) => ({ ...s }))
  const bySlot = (slot: number) => { let s = steps.find((x) => x.slot === slot && x.level === undefined); if (!s) { s = { slot }; steps.push(s) } return s }
  for (const [l, r] of Object.entries((d.roundsAt ?? {}) as Record<string, number>)) Object.assign(bySlot(+l), { rounds: r })
  if (typeof d.freeAt === 'number') Object.assign(bySlot(d.freeAt), { concentration: false })
  const keep = rolled ? ['picks', 'pickNames', 'forms', ...ROLLED] : []
  return {
    doc: Object.fromEntries(Object.entries(d).filter(([k]) => !OWN.includes(k) && !keep.includes(k))),
    damage: rolled ? [] : damageRows(d.damage), upcast: damageRows(d.upcast), choices, steps: Array.isArray(d.at) || d.roundsAt || d.freeAt ? steps : [], later,
    gives: givesOf((Array.isArray(d.effects) ? d.effects : []) as Effect[], []),
    swap, of: swap ? String(d[swap]) : '', needs: [],
  }
}

/** How long it lasts, as the form picks it */
export type DurKind = 'instant' | 'time' | 'turn' | 'dispelled' | 'triggered' | 'special' | 'own'
export const UNITS = ['round', 'minute', 'hour', 'day'] as const
export function durationOf(doc: Record<string, unknown>): { kind: DurKind; n: number; unit: typeof UNITS[number] } {
  const t = String(doc.duration ?? '').trim(), m = t.match(/^(?:up to )?(\d+) (round|minute|hour|day)s?$/i)
  if (doc.untilTurn) return { kind: 'turn', n: 1, unit: 'round' }
  if (m) return { kind: 'time', n: +m[1], unit: m[2].toLowerCase() as typeof UNITS[number] }
  const kind: DurKind = !t || /^instantaneous$/i.test(t) ? 'instant' : /^until dispelled$/i.test(t) ? 'dispelled' : /^until dispelled or triggered$/i.test(t) ? 'triggered' : /^special$/i.test(t) ? 'special' : 'own'
  return { kind, n: 1, unit: 'minute' }
}
/** The duration written out: its words, the rounds it lasts and whether it's until your next turn ends */
export function withDurationOf(doc: Record<string, unknown>, kind: DurKind, n = 1, unit: typeof UNITS[number] = 'minute', own?: string): Record<string, unknown> {
  const { untilTurn: _, ...rest } = doc
  const words = kind === 'time' ? `${n} ${unit}${n === 1 ? '' : 's'}` : kind === 'turn' ? '1 round' : kind === 'dispelled' ? 'Until dispelled' : kind === 'triggered' ? 'Until dispelled or triggered' : kind === 'special' ? 'Special' : kind === 'own' ? own ?? String(doc.duration ?? '') : 'Instantaneous'
  return { ...withDuration(rest, words), ...(kind === 'turn' ? { untilTurn: true } : {}) }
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
  const damage = f.choices ? undefined : damageText(f.damage), upcast = damageText(f.upcast)
  // steps that only say how long it lasts, or that it needs no Concentration, are written as the content files have them
  const steps = f.steps.map((s) => { const a = s.afflicts?.filter((x) => x.conditions?.length || x.effect); const { afflicts: _, ...rest } = s; return a?.length ? { ...rest, afflicts: a } : rest })
    .filter((s) => Object.keys(s).some((k) => k !== 'slot' && k !== 'level'))
  const plain = steps.length > 0 && steps.every((s) => s.slot !== undefined && s.level === undefined && Object.keys(s).every((k) => k === 'slot' || k === 'rounds' || (k === 'concentration' && s.concentration === false)))
    && steps.filter((s) => s.concentration === false).length <= 1
  const roundsAt = plain ? Object.fromEntries(steps.filter((s) => s.rounds !== undefined).map((s) => [s.slot!, s.rounds!])) : {}
  const freeAt = plain ? steps.find((s) => s.concentration === false)?.slot : undefined
  const choice = choicesOf(f.choices)
  return {
    name, level, ...doc, ...choice,
    ...(Object.keys(roundsAt).length ? { roundsAt } : {}), ...(freeAt !== undefined ? { freeAt } : {}), ...(!plain && steps.length ? { at: steps } : {}),
    // cantrips' damage grows with character level
    ...(level === 0 && damage && f.doc.cantrip === undefined && !f.doc.timesCantrip ? { cantrip: true } : {}), ...(level !== 0 ? { cantrip: undefined } : {}),
    ...(damage ? { damage } : {}), ...(upcast && level > 0 ? { upcast } : {}),
    ...(later.length ? { later } : {}), ...(fx.length ? { effects: fx } : {}),
    ...(f.swap && f.of ? { [f.swap]: f.of } : {}),
    ...(f.needs.length ? { needsHomebrew: f.needs } : {}), ...(f.needsBooks?.length ? { needsBooks: f.needsBooks } : {}),
  }
}

/** The choices as the content files have them: the first is the spell's own, the others change what it rolls */
function choicesOf(cs?: Choice[]): Record<string, unknown> {
  if (!cs?.length) return {}
  const ids = cs.map((c, i) => slug(c.name) || `choice_${i + 1}`), rolls = (c: Choice) => ({ damage: damageText(c.damage), heal: c.heal.trim() || undefined, temp: c.temp.trim() || undefined })
  const first = rolls(cs[0])
  const forms = Object.fromEntries(cs.slice(1).map((c, i) => { const r = rolls(c); return [ids[i + 1], Object.fromEntries(ROLLED.filter((k) => r[k as keyof typeof r] !== first[k as keyof typeof first]).map((k) => [k, r[k as keyof typeof r] ?? null]))] }))
  return { ...Object.fromEntries(Object.entries(first).filter(([, v]) => v)), picks: ids, pickNames: cs.map((c) => c.name), forms }
}

const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
export const spellFile = (s: Record<string, unknown>) => stringify({ kind: 'spell', ...clean(s) }, { lineWidth: 0 })
