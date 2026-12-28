// What a cast from someone else in the campaign does to a sheet, how to take it back off, and which casts to ask about
// first. A sheet remembers which casts its effects came from, so the right one ends. online/casts.ts moves them about.
import { endCondition } from './compute'
import { damageTemp, gainTemp, type TempMode } from './temphp'
import { effectDef } from './effects'
import { usedUp } from './powers'
import { endNotices } from './timed'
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
  const cast = w.effect ? effectDef(reg, w.effect)?.cast : undefined
  if (w.effect && !fromDm && (!cast || cast.harmful)) return true
  return !!w.heal && c.hp.current === 0 && (c.deathSaves?.fail ?? 0) >= 3 // the dead aren't healed by most things
}

/** Regain hit points. From 0 HP it wakes you: death saves start over, and Unconscious ends unless you added it yourself. */
export function heal(c: Character, n: number, maxHp: number, reg: Registry): Character {
  const hp = { ...c.hp, current: Math.min(maxHp, (c.hp.current ?? maxHp) + n) }
  if (c.hp.current !== 0) return { ...c, hp }
  return { ...c, hp, deathSaves: undefined, activeEffects: (c.activeEffects ?? []).filter((x) => x !== 'stable' && !effectDef(reg, x)?.effects?.some((e) => e.deathSaveAgain)),
    conditions: (c.conditions ?? []).some((x) => bare(x) === 'unconscious') ? c.conditions : endCondition(reg, c.conditions, 'unconscious') }
}

/** End these conditions, however they came about. Exhaustion goes altogether. */
export function cure(c: Character, ids: string[] | undefined, reg: Registry): Character {
  return (ids ?? []).reduce((x, id) => (id === 'exhaustion' ? { ...x, exhaustion: 0 } : (x.conditions ?? []).some((k) => bare(k) === id) ? { ...x, conditions: endCondition(reg, x.conditions, id) } : x), c)
}

/** What using an item does to you at once: `rolled` Hit Points, Temporary Hit Points, conditions that end. */
export function gain(c: Character, p: ItemPower, name: string, rolled: number, reg: Registry, maxHp: number, mode: TempMode): Character {
  const healed = p.heal && rolled > 0 ? heal(c, rolled, maxHp, reg) : c, next = p.gold ? { ...healed, currency: { ...healed.currency, gp: (healed.currency.gp ?? 0) + p.gold } } : healed
  return cure(p.temp ? { ...next, hp: gainTemp(next.hp, mode, p.temp, name) } : next, p.cures, reg)
}

/** What damage an item dealt gives back: as many Temporary Hit Points, or half as many Hit Points. */
export function gainBack(c: Character, gives: ItemPower['gives'], dealt: number, name: string, reg: Registry, maxHp: number, mode: TempMode): Character {
  if (!gives || dealt <= 0) return c
  return gives === 'temp' ? { ...c, hp: gainTemp(c.hp, mode, dealt, name) } : heal(c, Math.floor(dealt / 2), maxHp, reg)
}

export function applyCast(c: Character, cast: Cast, reg: Registry, maxHp: number, mode: TempMode): { char: Character; undo: CastUndo } {
  const w = cast.what, undo: CastUndo = {}, on = keyOf(w)
  let next = c
  if (w.heal) {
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

/** Take back everything a cast did. What has been lost since (damage to the hit points it gave) isn't taken twice. */
export function undoCast(c: Character, cast: Cast, undo: CastUndo, reg: Registry, maxHp: number, mode: TempMode): Character {
  let next = dropCasts(c, [cast.id], reg)
  if (undo.temp) {
    const { before, after } = undo.temp
    next = { ...next, hp: next.hp.temp === after.temp ? { ...next.hp, temp: before.temp, tempSources: before.tempSources } : damageTemp(next.hp, mode, Math.min(next.hp.temp, Math.max(0, after.temp - before.temp))).hp }
  }
  if (undo.healed) {
    const current = Math.max(0, (next.hp.current ?? maxHp) - undo.healed)
    next = { ...next, hp: { ...next.hp, current } }
    if (current === 0) next = { ...next, deathSaves: undo.down?.deathSaves ?? { success: 0, fail: 0 }, ...(undo.down && { conditions: undo.down.conditions, activeEffects: [...(next.activeEffects ?? []), ...(undo.down.stable ? ['stable'] : [])] }) }
  }
  return next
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
