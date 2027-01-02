// Spells the character has going: what each was cast with, how it's tracked, and what it lets them do on later turns.
// Each is known by an active effect. One that's on its caster is that effect ("spell:hex"); any other gives the caster
// one of its own, "caster:polymorph@4", with a countdown apart from whoever it was cast on. A second Charm Person is
// "caster:charm_person@1#2". What it was cast with is in settings.casting under the same id.
import { tidyCasts } from './casts'
import { slotLeft, takeAction, KIND_NAME, type Kind } from './actions'
import type { Computed } from './compute'
import { effectDef, oneMore } from './effects'
import { effectOn } from './powers'
import { formOf, pickName } from './spellEffects'
import { grow, rollsAt, spellsOf, type CastRolls, type MySpell } from './spells'
import { leaveForm, takeForm } from './shape'
import { because } from './why'
import type { Character, Registry, SpellDef, SpellLater } from './types'

export interface Casting { /** the spell, by MySpell.key */ key: string; level: number; type?: string; /** what was picked for it */ pick?: string; /** who it was cast on */ to?: string; /** what it put on others ends with it, by this (online/party.ts); Concentration sees to its own */ group?: string }

const CASTER = 'caster:'
/** The spell as it is at this slot level, and for a caster of this character level: some last longer, or no longer need
 *  Concentration, and its steps (`at`) change what they say, the last one reached winning. */
export function atLevel(d: SpellDef, level: number, charLevel?: number): SpellDef {
  const longer = Object.entries(d.roundsAt ?? {}).filter(([l]) => +l <= level).sort((a, b) => +b[0] - +a[0])[0]?.[1], free = !!d.freeAt && level >= d.freeAt
  let out = longer || free ? { ...d, rounds: longer ?? d.rounds, concentration: free ? false : d.concentration } : d
  const steps = (d.at ?? []).filter((s) => (s.slot !== undefined ? level >= s.slot : s.level !== undefined && charLevel !== undefined && charLevel >= s.level))
    .sort((a, b) => (a.slot ?? a.level ?? 0) - (b.slot ?? b.level ?? 0))
  for (const { slot: _s, level: _l, ...p } of steps) out = { ...out, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) }
  return out
}
/** What can be done with it on later turns. One the player made that rolls something rolls it again. */
export const laterOf = (d: SpellDef): SpellLater[] => d.later ?? (!d.page && !d.onHit && (d.rounds ?? 0) > 1 && d.damage ? [{ name: 'Roll Again', rolls: true }] : [])
/** Whether casting it leaves the caster something to keep track of. */
export const tracked = (d: SpellDef) => !!(d.rounds || d.concentration || laterOf(d).some((l) => l.by !== 'target'))

/** The effect for the caster of a spell that isn't on them. It carries the name of one only this character has. */
export const casterId = (reg: Registry, d: SpellDef, level: number) => `${CASTER}${d.id}${Object.hasOwn(reg.spells, d.id) ? '' : `~${encodeURIComponent(d.name)}`}@${level}`
const sameCaster = (a: string, b: string) => a.split(/[~@#]/, 1)[0] === b.split(/[~@#]/, 1)[0]
/** Start tracking it for its caster. Cast again on others it goes on beside the first; anything else takes the first's place. */
export function track(c: Character, reg: Registry, s: MySpell, d: SpellDef, on: string | undefined, cast: Casting & { others?: boolean }): { char: Character; id: string } {
  const { others, ...casting } = cast, active = c.activeEffects ?? [], fresh = casterId(reg, d, cast.level), many = !d.concentration && (others || !!d.save)
  let next = on || many ? c : { ...c, activeEffects: active.filter((x) => !sameCaster(x, fresh)) }
  const id = on ?? (many ? oneMore(active, fresh) : fresh)
  if (!on) next = effectOn(next, id, d.rounds ?? -1)
  const left = Object.fromEntries(Object.entries(next.settings?.casting ?? {}).filter(([k, x]) => x.group || next.activeEffects?.includes(k)))
  return { id, char: { ...next, settings: { ...next.settings, casting: { ...left, [id]: { ...casting, key: s.key } } } as Character['settings'] } }
}
/** What a spell made is gone when the spell is. In someone else's hands it stays, as only its caster knows. */
export function settleMade(c: Character): Character {
  const over = (e: Character['inventory'][number]) => !!e.made && e.made.by === c.id && !c.activeEffects?.includes(e.made.on)
  return c.inventory.some(over) ? { ...c, inventory: c.inventory.filter((e) => !over(e)) } : c
}
/** Spells that are over but still have to be ended for those they were cast on. */
export const toEnd = (c: Character) => Object.entries(c.settings?.casting ?? {}).filter(([id, x]) => x.group && !c.activeEffects?.includes(id)).flatMap(([id, x]) => x.group!.split(',').map((group) => ({ id, group })))
export const forget = (c: Character, ids: string[]): Character => ({ ...c, settings: { ...c.settings, casting: Object.fromEntries(Object.entries(c.settings?.casting ?? {}).filter(([k]) => !ids.includes(k))) } as Character['settings'] })
export const endOngoing = (c: Character, id: string): Character => ({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => x !== id) })

// ---------- what it lets you do ----------

export interface LaterAct { l: SpellLater; /** what it rolls, if anything */ rolls?: CastRolls; /** the spell, for its numbers */ s: MySpell; why: string }
export interface OngoingSpell { id: string; name: string; def: SpellDef; to?: string; /** rounds, or -1 without a limit */ left: number; acts: LaterAct[]; /** it can be ended at any time, as it takes Concentration */ stop?: boolean }

/** What was cast on this character by someone else, with that caster's save DC. */
function given(reg: Registry, id: string): { s: MySpell; level: number; type?: string } | undefined {
  const m = id.match(/^spell:([^~@]+)(?:~([^@]+))?@(\d+)!(\d+)$/), def = m && Object.hasOwn(reg.spells, m[1]) ? reg.spells[m[1]] : undefined
  if (!m || !def) return undefined
  const none = { total: 0, parts: [] }
  return { s: { key: id, def, edit: {}, source: '', ability: '', level: +m[3], dc: { total: +m[4], parts: [{ amount: +m[4], label: "The caster's save DC" }] }, hit: none }, level: +m[3], type: m[2] }
}
/** What one of its later uses rolls. `waited`: rounds since it was cast. */
export function laterRolls(s: MySpell, l: SpellLater, level: number, comp: Computed, charLevel: number, type: string | undefined, waited: number, pick?: string): CastRolls | undefined {
  const def = formOf(s.def, pick)
  if (l.rolls) return rollsAt({ ...s, def: { ...def, also: undefined, ...(l.grows && def.damage ? { damage: grow(def.damage, l.grows, waited) } : {}) } }, level, comp, charLevel, type)
  if (!l.damage && !l.heal && !l.save && !l.attack) return undefined
  const { name, attack, save, saved, types, heal, addMod, upcast } = l, damage = l.fades ? l.damage?.replace(/^\d+/, (n) => String(Math.max(1, +n - Math.max(0, waited - 1)))) : l.damage
  const r = rollsAt({ ...s, edit: {}, def: { id: def.id, name, level: def.level, attack, save, saved, damage, types, heal, addMod, upcast } }, level, comp, charLevel, type)
  return { ...r, parts: r.parts.map((p) => ({ ...p, name })) }
}

/** The spells going that there's something to do with, the newest last. */
export function ongoingOf(char: Character, comp: Computed, reg: Registry): OngoingSpell[] {
  const on = char.activeEffects ?? [], casting = char.settings?.casting ?? {}
  if (!on.some((id) => casting[id] || id.includes('!'))) return []
  const mine = spellsOf(char, comp, reg)
  return on.flatMap((id): OngoingSpell[] => {
    const left = char.effectRounds?.[id] ?? -1, cast = casting[id], s = cast && mine.find((x) => x.key === cast.key), from = given(reg, id)
    const act = (s: MySpell, level: number, type: string | undefined, l: SpellLater): LaterAct => {
      const total = atLevel(s.def, level).rounds, waited = total && left > 0 ? Math.max(0, total - left) : 0, stopped = l.takes && comp.economyBlocked[l.takes]
      return { l, s, rolls: laterRolls(s, l, level, comp, char.level, type, waited, cast?.pick), why: !l.takes || slotLeft(char, comp, l.takes) ? '' : stopped?.length ? `No ${KIND_NAME[l.takes]}s: ${stopped.join(', ')}` : `No ${KIND_NAME[l.takes]}s left this turn` }
    }
    const formed = (d: SpellDef) => on.some((x) => x.startsWith(`spell:${d.id}~`))
    // a change of form is one thing to do for each of the others
    const each = (l: SpellLater): (SpellLater & { pick?: string })[] => (l.repick ? (s!.def.picks ?? []).filter((x) => x !== cast.pick).map((x) => ({ ...l, name: pickName(reg, s!.def, x), pick: x })) : [l])
    const acts = [...(s ? laterOf(s.def).filter((l) => l.by !== 'target' && (l.inForm === undefined || l.inForm === formed(s.def))).flatMap(each).map((l) => act(s, cast.level, cast.type, l)) : []), ...(from ? laterOf(from.s.def).filter((l) => l.by === 'target').map((l) => act(from.s, from.level, from.type, l)) : [])]
    const def = s?.def ?? from?.s.def, stop = !!s && !!atLevel(s.def, cast.level).concentration
    return (acts.length || stop) && def ? [{ id, name: def.name, def, to: cast?.to, left, acts, ...(stop ? { stop } : {}) }] : []
  })
}

/** What this character is concentrating on that isn't one of their spells going (a feature's), which can be ended too. */
export function concentratingApart(char: Character, list: Pick<OngoingSpell, 'id' | 'name'>[]): { name: string; left: number } | undefined {
  const on = char.concentratingOn
  if (!on || on.id === char.settings?.longCast?.id || !char.activeEffects?.includes('concentrating') || list.some((o) => holding(char, o))) return undefined
  return { name: on.name, left: char.effectRounds?.concentrating ?? -1 }
}
const holding = (c: Character, o: Pick<OngoingSpell, 'id' | 'name'>) => { const on = c.concentratingOn; return !!on && (on.by === o.id || !!on.holds?.includes(o.id) || on.name.replace(/ \(readied\)$/, '') === o.name) }
/** End it early: a spell going (with its Concentration, if that's what it takes), or with no spell the Concentration alone. */
export function endEarly(c: Character, o?: Pick<OngoingSpell, 'id' | 'name'>): Character {
  const conc = !o || holding(c, o), name = o?.name ?? c.concentratingOn?.name ?? 'Concentration'
  return because(c, tidyCasts({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => x !== o?.id && !(conc && x === 'concentrating')) }), `Ended ${name}`)
}

/** The same spell, with something else picked for it. */
function rePick(c: Character, id: string, pick: string): Character {
  const now = id.replace(/~[^@]*/, `~${pick}`), swap = (x: string) => (x === id ? now : x), keyed = <T,>(o: Record<string, T> | undefined) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [swap(k), v])), casting = keyed(c.settings?.casting)
  if (casting?.[now]) casting[now] = { ...casting[now], pick }
  return { ...c, activeEffects: c.activeEffects?.map(swap), effectRounds: keyed(c.effectRounds), settings: { ...c.settings, casting } as Character['settings'],
    concentratingOn: c.concentratingOn && { ...c.concentratingOn, holds: c.concentratingOn.holds?.map(swap), ...(c.concentratingOn.by ? { by: swap(c.concentratingOn.by) } : {}) } }
}
/** Do one of them: it takes its action, and may switch something on or end the spell. */
export function useLater(c0: Character, comp: Computed, reg: Registry, o: Pick<OngoingSpell, 'id' | 'name' | 'def'>, l: SpellLater & { pick?: string }): Character {
  let c = l.takes ? takeAction(c0, comp, l.takes as Kind, `${o.name}: ${l.name}`) : c0
  if (l.gives && effectDef(reg, l.gives)) { const id = effectDef(reg, l.gives)!.stacks ? oneMore(c.activeEffects ?? [], l.gives) : l.gives; c = effectOn(c, id, effectDef(reg, l.gives)!.duration) }
  if (l.leaves) c = leaveForm(c, o.def)
  if (l.forms) return l.pick ? takeForm(c, o.def, l.pick) : c
  if (l.pick) c = rePick(c, o.id, l.pick)
  return l.ends ? endOngoing(c, o.id) : c
}
