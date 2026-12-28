// What a spell does while it lasts is an active effect like any other: "spell:<spell>", with what was chosen for it and
// the level it was cast at where those make a difference: "spell:protection_from_energy~fire", "spell:aid@3".
import { fillPick } from './traits'
import type { Effect, EffectDef, Registry, SpellDef } from './types'

const SPELL = 'spell:'
const usesSlot = (d: SpellDef) => !!d.amount || /\bslot\b/.test(JSON.stringify(d.effects ?? []))
/** The spell with what was picked for it. */
export const formOf = (d: SpellDef, pick: string | undefined): SpellDef => (pick && d.forms && Object.hasOwn(d.forms, pick) ? { ...d, ...d.forms[pick] } as SpellDef : d)
/** What one of its picks is called. */
export const pickName = (reg: Registry, d: SpellDef, v: string) => (d.shape ? reg.creatures[v]?.name ?? 'new form' : undefined) ?? d.pickNames?.[d.picks?.indexOf(v) ?? -1] ?? reg.rules.abilities.find((a) => a.id === v)?.name ?? reg.rules.skills.find((s) => s.id === v)?.name ?? v[0].toUpperCase() + v.slice(1)
/** Whoever it's cast on can do something with it, at its caster's level and save DC. */
const forTarget = (d: SpellDef) => !!d.later?.some((l) => l.by === 'target')
export const spellEffectId = (d: SpellDef, level: number, pick?: string, dc = 0, amount = 0) => d.gives ?? `${SPELL}${d.id}${pick && (d.shape || (d.picks ?? (forTarget(d) ? d.types : undefined))?.includes(pick)) ? `~${pick}` : ''}${usesSlot(d) || forTarget(d) || d.dispels ? `@${level}` : ''}${forTarget(d) ? `!${dc}` : ''}${d.amount ? `+${amount}` : ''}`
/** The same for every choice and level: casting it again replaces it. */
export const sameSpell = (a: string, b: string) => a === b || (a.startsWith(SPELL) && a.split(/[~@]/, 1)[0] === b.split(/[~@]/, 1)[0])
/** The spell an effect is from. */
export const spellOfEffect = (reg: Registry, id: string): SpellDef | undefined => { const m = id.match(/^spell:([^~@]+)/); return m && Object.hasOwn(reg.spells, m[1]) ? reg.spells[m[1]] : undefined }
/** Whether it does something while it lasts that the sheet can keep. */
export const lasting = (d: SpellDef) => !!(d.gives || (d.shape && !d.shape.later) || forTarget(d) || d.effects?.length || d.conditions?.length || (d.on === 'self' && d.rounds))

/** What the caster of a spell that's on something else has: "Polymorph - Caster". See ongoing.ts. */
export function casterEffect(reg: Registry, id: string): EffectDef | undefined {
  const m = id.match(/^caster:([^~@#]+)(?:~([^@#]*))?@(\d+)(?:#\d+)?$/), d = m && Object.hasOwn(reg.spells, m[1]) ? reg.spells[m[1]] : undefined
  const named = () => { try { return decodeURIComponent(m![2]) } catch { return m![2] } }
  return m && (d || m[2]) ? { id, name: `${d?.name ?? named()} - Caster`, description: d?.description, link: d?.link, page: d?.page, effects: d?.onCaster } : undefined
}
export function spellEffect(reg: Registry, id: string): EffectDef | undefined {
  const m = id.match(/^spell:([^~@]+)(?:~([^@]+))?(?:@(\d+))?(?:!\d+)?(?:\+(-?\d+))?$/), base = m ? reg.spells[m[1]] : undefined, d = base && formOf(base, m![2])
  if (!m || !d) return undefined
  const named = m[2] && pickName(reg, d, m[2])
  const level = m[3] ?? String(d.level), amount = m[4] ?? '0', slotted = (x: unknown): unknown => (typeof x === 'string' ? x : Array.isArray(x) ? x.map(slotted)
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'string' && k !== 'note' ? v.replace(/\bslot\b/g, level).replace(/\bamount\b/g, amount) : slotted(v)])) : x)
  return {
    id, name: named ? `${d.name} (${named})` : d.name, description: d.description, duration: d.rounds, link: d.link, page: d.page,
    effects: (d.effects ?? []).filter((e) => m[2] || !JSON.stringify(e).includes('{pick}')).map((e) => slotted(m[2] ? fillPick(e, m[2], named) : e) as Effect),
    conditions: d.conditions, endsOn: d.endsOn, untilTurn: d.untilTurn, cast: { name: d.name, concentration: d.concentration, targets: d.targets ?? 1 },
  }
}
