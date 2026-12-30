// Every effect that can be put on a character by hand, in the sections the Conditions editor lists them by.
import { lasting, pickName, spellEffectId } from './spellEffects'
import type { Registry, SpellDef } from './types'

export type EffectGroup = 'General' | 'Features' | 'Spells' | 'Automatic'
export interface EffectChoice {
  /** the effect's id; for a spell that needs a number, without it */ id: string; name: string; group: EffectGroup
  /** a spell's level, which its section goes by */ level?: number
  /** the spell, when the effect is one's */ spell?: SpellDef
  /** a number has to be given with it: what `amount` is in the spell (Heroism) */ amount?: boolean
  /** one of these is picked for it (Guidance's skill), each its own effect */ picks?: { id: string; name: string }[]
}

const forTarget = (d: SpellDef) => !!d.later?.some((l) => l.by === 'target')
/** Whether a spell's effect can be put on by hand: one that changes your form, or that you use with its caster's numbers, comes from being cast. */
const byHand = (d: SpellDef) => !d.switchedOff && lasting(d) && !d.shape && !forTarget(d)
/** Every `applies` in some content. */
function applied(x: unknown, out: Set<string>) {
  if (Array.isArray(x)) x.forEach((v) => applied(v, out))
  else if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (k === 'applies' && typeof v === 'string') out.add(v); else applied(v, out) }
  return out
}

export function effectChoices(reg: Registry): EffectChoice[] {
  const spells = Object.values(reg.spells).filter(byHand), out: EffectChoice[] = []
  // an action anyone can take (Dash) is general, even when a feature lets you take it some other way
  const actions = applied(reg.glossary, new Set()), features = [...applied([reg.classes, reg.subclasses, reg.species, reg.feats, reg.backgrounds], new Set())].filter((id) => !actions.has(id))
  // a spell's own effect from the rules, and what comes after it (Haste, then Lethargic)
  const ofSpell = new Map<string, SpellDef>()
  for (const d of spells) if (d.gives) { ofSpell.set(d.gives, d); const after = reg.rules.effects?.find((e) => e.id === d.gives)?.after; if (after) ofSpell.set(after, d) }
  for (const e of reg.rules.effects ?? []) {
    if (e.pick || e.readies) continue
    const spell = ofSpell.get(e.id)
    out.push({ id: e.id, name: spell?.gives === e.id ? spell.name : e.name, group: e.group ?? (e.auto ? 'Automatic' : spell ? 'Spells' : features.includes(e.id) ? 'Features' : 'General'), ...(spell && !e.auto ? { spell, level: spell.level } : {}) })
  }
  for (const d of spells) {
    if (d.gives) continue
    const picks = d.picks?.length && JSON.stringify(d.effects ?? []).includes('{pick}') ? d.picks.map((p) => ({ id: spellEffectId(d, d.level, p).replace(/\+\d+$/, ''), name: pickName(reg, d, p) })) : undefined
    out.push({ id: spellEffectId(d, d.level).replace(/\+\d+$/, ''), name: d.name, group: 'Spells', level: d.level, spell: d, ...(d.amount ? { amount: true } : {}), ...(picks ? { picks } : {}) })
  }
  return out.sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.name.localeCompare(b.name))
}
/** The id of one that needs a number, with it. */
export const withAmount = (c: EffectChoice, n: number) => (c.amount ? `${c.id}+${Math.round(n)}` : c.id)

/** Every effect, for homebrew to name (Only while, Doesn't end): the same as the Effects menu, a spell's effect as `spell:<its id>` */
export function effectOptions(reg: Registry): { id: string; name: string; group: string }[] {
  const seen = new Set<string>(), out: { id: string; name: string; group: string }[] = []
  for (const c of effectChoices(reg)) {
    const id = c.id.startsWith('spell:') ? `spell:${c.id.slice(6).split(/[~@!+]/, 1)[0]}` : c.id
    if (seen.has(id)) continue
    seen.add(id)
    out.push({ id, name: c.name, group: c.group === 'Spells' ? `Spells · ${c.level ? `Level ${c.level}` : 'Cantrips'}` : c.group })
  }
  // those the menu leaves out (one picked for a skill, Ready)
  for (const e of reg.rules.effects ?? []) if (!seen.has(e.id)) { seen.add(e.id); out.push({ id: e.id, name: e.name, group: 'General' }) }
  const order = (g: string) => (g === 'General' ? 0 : g === 'Features' ? 1 : g.startsWith('Spells') ? 2 : 3)
  return out.sort((a, b) => order(a.group) - order(b.group))
}
/** Whether an effect that's on is the one named: Bless's "spell:bless@1" is "spell:bless" */
export const isEffect = (on: string, named: string) => on === named || on.split(/[:#]/, 1)[0] === named || (named.startsWith('spell:') && on.startsWith('spell:') && on.slice(6).split(/[~@!+]/, 1)[0] === named.slice(6))
