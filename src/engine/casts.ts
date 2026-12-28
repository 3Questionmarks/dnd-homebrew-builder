// What a cast from someone else in the campaign does to a sheet, how to take it back off, and which casts to ask about
// first. A sheet remembers which casts its effects came from, so the right one ends. online/casts.ts moves them about.
import { compute, endCondition } from './compute'
import { damageTemp, gainTemp, type TempMode } from './temphp'
import { effectDef } from './effects'
import { usedUp } from './powers'
import { atOnce, isDead, rested, restedId, restore, restoring, revive, skipGivenRest } from './restore'
import { endShape } from './shape'
import { lasting, sameSpell, spellOfEffect } from './spellEffects'
import { endNotices } from './timed'
import { because } from './why'
import type { Character, EffectDef, ItemPower, Registry } from './types'

/** What is cast, with the caster's numbers already worked out. */
export interface CastWhat {
  /** "Haste" */
  name: string
  /** an effect's id, from rules.yaml */
  effect?: string
  /** a condition's id */
  condition?: string
  /** how long the effect lasts */
  rounds?: number
  heal?: number
  temp?: number
  /** sides of the Bardic Inspiration die */
  die?: number
}
export interface Cast { id: string; by: string; what: CastWhat }
/** What's needed to take a cast back. */
export interface CastUndo {
  healed?: number
  /** it had been at 0 HP */
  down?: { deathSaves?: Character['deathSaves']; conditions?: string[]; stable: boolean }
  temp?: { before: Character['hp']; after: Character['hp'] }
  /** the sheet before a spell that takes things off, or brings back the dead */
  was?: Pick<Character, 'hp' | 'conditions' | 'exhaustion' | 'deathSaves' | 'activeEffects' | 'effectRounds' | 'abilityAdjust' | 'statAdjust' | 'inventory'> & { revived?: number; raised?: number; hpAdjust?: { amount: number; note: string }[] }
}

const bare = (id: string) => id.replace(/^condition:/, '')
const isOn = (c: Character, on: string) => (on.startsWith('c:') ? (c.conditions ?? []).some((x) => bare(x) === on.slice(2)) : (c.activeEffects ?? []).includes(on.slice(2)))
const keyOf = (w: CastWhat) => (w.effect ? `e:${w.effect}` : w.condition ? `c:${bare(w.condition)}` : null)

/** The effects that are meant for others. */
export const castable = (reg: Registry): EffectDef[] => (reg.rules.effects ?? []).filter((e) => e.cast)
/** Whether the player is asked before it's applied: anything from another player that isn't plainly a help. What the DM
 * gives goes straight on, as the DM can change the sheet anyway; the player can still undo it. */
export function asksFirst(w: CastWhat, c: Character, reg: Registry, fromDm = false): boolean {
  if (w.condition && !fromDm) return true
  const spell = restoring(reg, w.effect)
  // whoever it is has to be willing to come back
  if (spell && atOnce(spell.def)) return !fromDm && (!!spell.def.dispels || spell.def.restores?.revives !== undefined)
  const cast = w.effect ? effectDef(reg, w.effect)?.cast : undefined
  if (w.effect && !fromDm && (!cast || cast.harmful)) return true
  return !!w.heal && isDead(c, reg) // the dead aren't healed by most things
}

/** Regain hit points. From 0 HP it wakes you: death saves start over, and Unconscious ends unless you added it yourself. */
export function heal(c: Character, n: number, maxHp: number, reg: Registry): Character {
  if (isDead(c, reg)) return revive(c, n, maxHp, reg)
  const hp = { ...c.hp, current: Math.min(maxHp, (c.hp.current ?? maxHp) + n) }
  if (c.hp.current !== 0) return { ...c, hp }
  return { ...c, hp, deathSaves: undefined, activeEffects: (c.activeEffects ?? []).filter((x) => x !== 'stable' && !effectDef(reg, x)?.effects?.some((e) => e.deathSaveAgain)),
    conditions: woken(c, reg) }
}
/** The conditions once you come round: Unconscious ends, unless you added it yourself, and you're still Prone. */
export const woken = (c: Character, reg: Registry) => ((c.conditions ?? []).some((x) => bare(x) === 'unconscious') ? c.conditions : endCondition(reg, c.conditions, 'unconscious'))

/** End these conditions, however they came about. Exhaustion goes altogether. */
export function cure(c: Character, ids: string[] | undefined, reg: Registry): Character {
  return (ids ?? []).reduce((x, id) => (id === 'exhaustion' ? { ...x, exhaustion: 0 } : (x.conditions ?? []).some((k) => bare(k) === id) ? { ...x, conditions: endCondition(reg, x.conditions, id) } : x), c)
}

/** What using an item does to you at once: `rolled` Hit Points, Temporary Hit Points, conditions that end. */
export function gain(c: Character, p: ItemPower, name: string, rolled: number, reg: Registry, maxHp: number, mode: TempMode): Character {
  const healed = p.heal && rolled > 0 ? heal(c, rolled, maxHp, reg) : c, next = p.gold ? { ...healed, currency: { ...healed.currency, gp: (healed.currency.gp ?? 0) + p.gold } } : healed
  return because(c, cure(p.temp ? { ...next, hp: gainTemp(next.hp, mode, p.temp, name) } : next, p.cures, reg), name, { max: maxHp })
}

/** What damage an item dealt gives back: as many Temporary Hit Points, or half as many Hit Points. */
export function gainBack(c: Character, gives: ItemPower['gives'], dealt: number, name: string, reg: Registry, maxHp: number, mode: TempMode): Character {
  if (!gives || dealt <= 0) return c
  return because(c, gives === 'temp' ? { ...c, hp: gainTemp(c.hp, mode, dealt, name) } : heal(c, Math.floor(dealt / 2), maxHp, reg), name, { max: maxHp })
}

/** Whether the effect adds to the Hit Point maximum. */
export const raisesMax = (reg: Registry, effect: string) => !!effectDef(reg, effect)?.effects?.some((e) => e.add?.hp)

export function applyCast(c: Character, cast: Cast, reg: Registry, maxHp: number, mode: TempMode): { char: Character; undo: CastUndo } {
  const r = castOnto(c, cast, reg, maxHp, mode)
  return { ...r, char: because(c, r.char, cast.what.name, { by: cast.by, max: maxHp }) }
}
function castOnto(c: Character, cast: Cast, reg: Registry, maxHp: number, mode: TempMode): { char: Character; undo: CastUndo } {
  // Aid: the maximum goes up with it, and is what the healing goes up to
  const w = cast.what, undo: CastUndo = {}, on = keyOf(w), more = !!w.heal && !!w.effect && raisesMax(reg, w.effect)
  let next = c
  if (w.heal && !(w.effect && more)) {
    if (c.hp.current === 0) undo.down = { deathSaves: c.deathSaves, conditions: c.conditions, stable: (c.activeEffects ?? []).includes('stable') }
    next = heal(next, w.heal, maxHp, reg)
    undo.healed = next.hp.current! - (c.hp.current ?? maxHp)
  }
  if (w.temp) {
    const hp = gainTemp(next.hp, mode, w.temp, w.name)
    undo.temp = { before: next.hp, after: hp }
    next = { ...next, hp }
  }
  // someone gave them a potion, or put an ointment on them
  if (w.effect) next = cure(next, usedUp(reg, w.effect)?.p.cures, reg)
  const spell = restoring(reg, w.effect)
  if (spell) {
    next = restore(next, spell.def, spell.pick, spell.level, reg, maxHp)
    undo.was = { hp: c.hp, conditions: c.conditions, exhaustion: c.exhaustion, deathSaves: c.deathSaves, activeEffects: c.activeEffects, effectRounds: c.effectRounds, abilityAdjust: c.abilityAdjust, statAdjust: c.statAdjust, inventory: c.inventory, revived: c.settings?.revived, raised: c.settings?.raised, hpAdjust: c.settings?.hpAdjust }
    if (atOnce(spell.def)) return { char: next, undo }
  }
  // a spell with nothing that stays and nothing to do at once leaves nothing on them (Dispel Magic, sent by a copy that ended spells itself)
  const sd = w.effect && !spell ? spellOfEffect(reg, w.effect) : undefined
  if (sd && !lasting(sd)) return { char: next, undo }
  // a new form takes the place of the one before, with its own Hit Points
  if (w.effect && spellOfEffect(reg, w.effect)?.shape) next = endShape({ ...next, activeEffects: next.activeEffects?.filter((x) => !sameSpell(x, w.effect!)) }, reg)
  if (on) {
    const from = next.effectFrom ?? [], id = on.slice(2)
    // it was already on by hand: it stays when this cast ends
    const own = isOn(next, on) && !from.some((f) => f.on === on) ? [{ uid: `self:${on}`, on, by: '' }] : []
    next = { ...next, effectFrom: [...from, ...own, { uid: cast.id, on, by: cast.by }] }
    if (w.condition) { if (!isOn(c, on)) next.conditions = [...(next.conditions ?? []).map(bare), id] }
    else {
      const had = isOn(c, on) ? c.effectRounds?.[id] : undefined
      next.activeEffects = [...new Set([...(next.activeEffects ?? []), id])]
      next.effectsOff = (next.effectsOff ?? []).filter((x) => x !== id)
      // -1 = no limit; the longer of the two when it was on already
      next.effectRounds = { ...next.effectRounds, [id]: had === -1 || !w.rounds ? -1 : Math.max(had ?? 0, w.rounds) }
      if (w.die) next.inspirationDie = w.die
    }
  }
  if (more && !isDead(c, reg)) {
    if (c.hp.current === 0) undo.down = { deathSaves: c.deathSaves, conditions: c.conditions, stable: (c.activeEffects ?? []).includes('stable') }
    next = heal(next, w.heal!, compute(next, reg).stat('hp'), reg)
    undo.healed = next.hp.current! - (c.hp.current ?? maxHp)
  }
  return { char: next, undo }
}

/** Take off what these casts put on, unless something else keeps it there. `why` goes in the history. */
export function dropCasts(c: Character, ids: string[], reg: Registry, why?: (by: string) => string): Character {
  const gone = (c.effectFrom ?? []).filter((f) => ids.includes(f.uid))
  if (!gone.length) return c
  const left = c.effectFrom!.filter((f) => !ids.includes(f.uid))
  let next: Character = { ...c, effectFrom: left.length ? left : undefined }
  for (const f of gone) {
    if (left.some((x) => x.on === f.on) || !isOn(next, f.on)) continue
    if (why) endNotices.ended.set(f.on, why(f.by))
    if (f.on.startsWith('c:')) next = { ...next, conditions: endCondition(reg, next.conditions, f.on.slice(2)) }
    else next = { ...next, activeEffects: next.activeEffects!.filter((x) => x !== f.on.slice(2)) }
  }
  return next
}

/** What a spell took off comes back, unless it's on again. */
function putBack(c: Character, cast: Cast, was: NonNullable<CastUndo['was']>, reg: Registry, maxHp: number): Character {
  const spell = restoring(reg, cast.what.effect), full = maxHp
  if (!spell) return c
  // the same again on what they were shows what it changed
  const old: Character = { ...c, ...was, settings: { ...c.settings, revived: was.revived, raised: was.raised, ...(was.hpAdjust ? { hpAdjust: was.hpAdjust } : {}) } as Character['settings'] }, did = restore(old, spell.def, spell.pick, spell.level, reg, full)
  let next = c
  if (did.conditions !== old.conditions) next = { ...next, conditions: [...new Set([...(next.conditions ?? []), ...(old.conditions ?? [])])] }
  if (did.activeEffects !== old.activeEffects) { const gone = (old.activeEffects ?? []).filter((x) => !did.activeEffects?.includes(x)); next = { ...next, activeEffects: [...new Set([...(next.activeEffects ?? []), ...gone])], effectRounds: { ...next.effectRounds, ...Object.fromEntries(gone.flatMap((x) => (old.effectRounds?.[x] === undefined ? [] : [[x, old.effectRounds[x]]]))) } } }
  // a rest that was given and not taken yet
  if (spell.def.restores?.rest && !rested(old, spell.def)) next = { ...skipGivenRest(next), activeEffects: next.activeEffects?.filter((x) => x !== restedId(spell.def)) }
  if (did.inventory !== old.inventory) next = { ...next, inventory: next.inventory.map((e) => { const o = old.inventory.find((x) => x.uid === e.uid); return o?.attuned && !e.attuned ? { ...e, cursed: o.cursed, attuned: o.attuned } : e }) }
  if (did.abilityAdjust !== old.abilityAdjust) next = { ...next, abilityAdjust: old.abilityAdjust }
  if (did.statAdjust !== old.statAdjust) next = { ...next, statAdjust: old.statAdjust }
  if (did.exhaustion !== old.exhaustion) next = { ...next, exhaustion: (next.exhaustion ?? 0) + (old.exhaustion ?? 0) - (did.exhaustion ?? 0) }
  if (did.settings !== old.settings) next = { ...next, settings: { ...next.settings, revived: was.revived, raised: was.raised, ...(was.hpAdjust ? { hpAdjust: was.hpAdjust } : {}) } as Character['settings'] }
  // what has been lost since isn't taken twice
  if (did.hp !== old.hp) { const given = (did.hp.current ?? full) - (old.hp.current ?? full); next = { ...next, hp: { ...next.hp, current: Math.max(0, (next.hp.current ?? full) - given) } } }
  return did.deathSaves !== old.deathSaves && next.hp.current === 0 ? { ...next, deathSaves: old.deathSaves } : next
}

/** Take back everything a cast did. What has been lost since (damage to the hit points it gave) isn't taken twice. */
export function undoCast(c: Character, cast: Cast, undo: CastUndo, reg: Registry, maxHp: number, mode: TempMode): Character {
  let next = dropCasts(c, [cast.id], reg)
  if (cast.what.effect) endNotices.undone.add(cast.what.effect)
  if (undo.was) next = putBack(next, cast, undo.was, reg, maxHp)
  if (undo.temp) {
    const { before, after } = undo.temp
    next = { ...next, hp: next.hp.temp === after.temp ? { ...next.hp, temp: before.temp, tempSources: before.tempSources } : damageTemp(next.hp, mode, Math.min(next.hp.temp, Math.max(0, after.temp - before.temp))).hp }
  }
  if (undo.healed) {
    const current = Math.max(0, (next.hp.current ?? maxHp) - undo.healed)
    next = { ...next, hp: { ...next.hp, current } }
    if (current === 0) next = { ...next, deathSaves: undo.down?.deathSaves ?? { success: 0, fail: 0 }, ...(undo.down && { conditions: undo.down.conditions, activeEffects: [...(next.activeEffects ?? []), ...(undo.down.stable ? ['stable'] : [])] }) }
  }
  return because(c, next, `${cast.what.name} undone`, { max: maxHp })
}

/** Take off what the spell being concentrated on put on yourself, unless someone else's cast keeps it there. */
export function dropHeld(c: Character): Character {
  const gone = (c.concentratingOn?.holds ?? []).filter((id) => !c.effectFrom?.some((f) => f.on === `e:${id}`))
  return gone.length ? { ...c, activeEffects: (c.activeEffects ?? []).filter((x) => !gone.includes(x)) } : c
}

/** Forget where effects came from once they're off, and what was being concentrated on. The same object if there's nothing to do. */
export function tidyCasts(c0: Character): Character {
  // a readied spell that wasn't released in time, or one that was ended by the effect it's tracked by
  const on = c0.concentratingOn, over = (on?.readied && !on.holds?.some((id) => c0.activeEffects?.includes(id))) || (!!on?.by && !c0.activeEffects?.includes(on.by)), c = over ? { ...c0, activeEffects: (c0.activeEffects ?? []).filter((x) => x !== 'concentrating') } : c0
  const from = c.effectFrom?.filter((f) => isOn(c, f.on)), lost = !!c.concentratingOn && !(c.activeEffects ?? []).includes('concentrating')
  if (!lost && from?.length === c.effectFrom?.length) return c0
  return { ...(lost ? dropHeld(c) : c), effectFrom: from?.length ? from : undefined, concentratingOn: lost ? undefined : c.concentratingOn }
}
