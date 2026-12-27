// Mixing potions: two of them in one bottle, or one drunk while another still works. Each one after the first is a roll
// on the rules' `potionMix` table, and the results add up. A Mixed Potion has them in `mix` on its item; one that
// hasn't been decided is rolled when someone drinks it.
import { gain } from './casts'
import { itemOf } from './compute'
import { effectOn, isSwitch, lastsFor, powersOf, usedId, usedUp, type Power } from './powers'
import type { TempMode } from './temphp'
import type { Character, ItemDef, MixPart, MixStep, PotionMix, Registry } from './types'

export const mixRow = (reg: Registry, id?: string): PotionMix | undefined => reg.rules.potionMix?.find((r) => r.id === id)
export const mixAt = (reg: Registry, n: number) => reg.rules.potionMix?.find((r) => n >= r.from && n <= r.to)
/** Results where one of the two is treated differently. */
export const picksOne = (r?: PotionMix) => !!r && ['one', 'double', 'forever'].includes(r.does)
/** What each potion comes to: how many times its numbers and duration (0: nothing), or for good. */
export interface Dose { times: number; forever?: boolean }
export interface Mixed { doses: Dose[]; explodes: boolean; poison: boolean }
export function mixed(reg: Registry, steps: MixStep[], first: number = 1): Mixed {
  let doses: Dose[] = Array.from({ length: first }, () => ({ times: 1 })), explodes = false, poison = false
  for (const s of steps) {
    const does = mixRow(reg, s.row)?.does ?? 'both', old = s.which !== 'new', scale = (n: number) => (d: Dose): Dose => ({ ...d, times: d.times * n }), none = scale(0)
    let add: Dose = { times: 1 }
    if (does === 'explode' || does === 'poison' || does === 'none') { doses = doses.map(none); add = none(add); explodes ||= does === 'explode'; poison ||= does === 'poison' }
    else if (does === 'half') { doses = doses.map(scale(0.5)); add = scale(0.5)(add) }
    // `which` is the one that loses its effect, is doubled, or lasts
    else if (does === 'one') { if (old) doses = doses.map(none); else add = none(add) }
    else if (does === 'double') { if (old) doses = doses.map(scale(2)); else add = scale(2)(add) }
    else if (does === 'forever') { doses = doses.map((d) => (old ? { ...d, forever: true } : none(d))); add = old ? none(add) : { ...add, forever: true } }
    doses = [...doses, add]
  }
  return { doses, explodes, poison }
}

/** What drinking a potion does. */
export const drinkOf = (it?: ItemDef): Power | undefined => powersOf(it).find((p) => p.consumes)
export const partOf = (reg: Registry, p: MixPart) => itemOf(reg, p)
/** Whether it has any number or duration to halve or double. */
export const hasNumbers = (p: Power) => !!(p.lasts || p.heal || p.temp || p.roll)
/** The potions the character is under the effects of, by their effects' ids. */
export const potionsOn = (c: Character, reg: Registry) => (c.activeEffects ?? []).flatMap((id) => { const u = usedUp(reg, id); return u?.it.type === 'potion' && u.p.consumes ? [{ id, it: u.it }] : [] })

/** A potion takes effect. `rolled`: the Hit Points it gives, already halved or doubled. `kept`: a saving throw kept its lasting effect off. */
export function sip(c: Character, reg: Registry, it: ItemDef, p: Power, d: Dose, rolled: number, maxHp: number, mode: TempMode, kept = false): Character {
  if (d.times <= 0 || (d.times < 1 && !hasNumbers(p))) return c
  let next = c
  if (isSwitch(p) && !kept) { const n = lastsFor(c, { uid: it.id, p }); next = effectOn(next, usedId(it, p), d.forever || !n ? undefined : Math.max(1, Math.floor(n * d.times))) }
  // healing that lasts raises the maximum
  if (d.forever && p.heal) {
    const others = next.statAdjust?.others ?? {}
    next = { ...next, statAdjust: { ...next.statAdjust, others: { ...others, hp: [...(others.hp ?? []), { amount: rolled, note: it.name }] } } }
  }
  return gain(next, { ...p, ...(p.temp ? { temp: Math.max(1, Math.floor(p.temp * d.times)) } : {}) }, it.name, rolled, reg, maxHp, mode)
}
/** The same for one that's already at work. */
export function change(c: Character, id: string, d: Dose): Character {
  if (d.times <= 0) return { ...c, activeEffects: (c.activeEffects ?? []).filter((x) => x !== id) }
  const left = c.effectRounds?.[id]
  if (!left || left < 0) return c
  const { [id]: _was, ...others } = c.effectRounds!
  void _was
  return { ...c, effectRounds: d.forever ? others : { ...others, [id]: Math.max(1, Math.floor(left * d.times)) } }
}
/** A Mixed Potion with this in it. */
export const mixInto = (it: ItemDef, mix: NonNullable<ItemDef['mix']>): ItemDef => ({ ...it, mix })
