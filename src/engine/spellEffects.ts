// What a spell does while it lasts is an active effect like any other: "spell:<spell>", with what was chosen for it and
// the level it was cast at where those make a difference: "spell:protection_from_energy~fire", "spell:aid@3".
import { fillPick } from './traits'
import type { Effect, EffectDef, Registry, SpellDef } from './types'

const SPELL = 'spell:'
const usesSlot = (d: SpellDef) => /\bslot\b/.test(JSON.stringify(d.effects ?? []))
/** Whoever it's cast on can do something with it, at its caster's level and save DC. */
const forTarget = (d: SpellDef) => !!d.later?.some((l) => l.by === 'target')
export const spellEffectId = (d: SpellDef, level: number, pick?: string, dc = 0) => d.gives ?? `${SPELL}${d.id}${pick && (d.picks ?? (forTarget(d) ? d.types : undefined))?.includes(pick) ? `~${pick}` : ''}${usesSlot(d) || forTarget(d) || d.dispels ? `@${level}` : ''}${forTarget(d) ? `!${dc}` : ''}`
/** The same for every choice and level: casting it again replaces it. */
export const sameSpell = (a: string, b: string) => a === b || (a.startsWith(SPELL) && a.split(/[~@]/, 1)[0] === b.split(/[~@]/, 1)[0])
/** Whether it does something while it lasts that the sheet can keep. */
export const lasting = (d: SpellDef) => !!(d.gives || forTarget(d) || d.effects?.length || d.conditions?.length || (d.on === 'self' && d.rounds))

/** What the caster of a spell that's on something else has: "Polymorph - Caster". See ongoing.ts. */
export function casterEffect(reg: Registry, id: string): EffectDef | undefined {
  const m = id.match(/^caster:([^~@#]+)(?:~([^@#]*))?@(\d+)(?:#\d+)?$/), d = m && Object.hasOwn(reg.spells, m[1]) ? reg.spells[m[1]] : undefined
  const named = () => { try { return decodeURIComponent(m![2]) } catch { return m![2] } }
  return m && (d || m[2]) ? { id, name: `${d?.name ?? named()} - Caster`, description: d?.description, link: d?.link, page: d?.page } : undefined
}
export function spellEffect(reg: Registry, id: string): EffectDef | undefined {
  const m = id.match(/^spell:([^~@]+)(?:~([^@]+))?(?:@(\d+))?(?:!\d+)?$/), d = m ? reg.spells[m[1]] : undefined
  if (!m || !d) return undefined
  const named = m[2] && (d.pickNames?.[d.picks?.indexOf(m[2]) ?? -1] ?? reg.rules.abilities.find((a) => a.id === m[2])?.name ?? m[2][0].toUpperCase() + m[2].slice(1))
  const level = m[3] ?? String(d.level), slotted = (x: unknown): unknown => (typeof x === 'string' ? x : Array.isArray(x) ? x.map(slotted)
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, typeof v === 'string' && k !== 'note' ? v.replace(/\bslot\b/g, level) : slotted(v)])) : x)
  return {
    id, name: named ? `${d.name} (${named})` : d.name, description: d.description, duration: d.rounds, link: d.link, page: d.page,
    effects: (d.effects ?? []).filter((e) => m[2] || !JSON.stringify(e).includes('{pick}')).map((e) => slotted(m[2] ? fillPick(e, m[2], named) : e) as Effect),
    conditions: d.conditions, endsOn: d.endsOn, untilTurn: d.untilTurn, cast: { name: d.name, concentration: d.concentration, targets: d.targets ?? 1 },
  }
}
