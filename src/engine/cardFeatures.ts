// What a card leaves on whoever draws it for good is a feature of theirs, not an effect: it's in the list of features,
// where it can be changed or removed. What runs out by itself, or is a condition, is an effect like any other.
import { effectDef } from './effects'
import { powersOf, usedUp, type Power } from './powers'
import type { Character, Effect, Feature, ItemDef, Registry } from './types'

/** Whether this power of a card has no end. */
export const isLasting = (it: ItemDef, p: Power) => !!it.card && !!p.consumes && !p.lasts && !p.untilRest && !p.conditions && !p.passes && !!(p.effects || p.note)

/** The feature a card leaves. `on`: the id its effect would have. `more`: what else it did for good. */
export const cardFeature = (reg: Registry, it: ItemDef, id: string, on?: string, more: Effect[] = []): Feature =>
  ({ id, name: it.name, description: it.card!.text, effects: [...more, ...(on ? effectDef(reg, on)?.effects ?? [] : [])], ...(on ? { card: on } : {}) })

/** Cards drawn before these were features: their effects and changed scores become some. The same character when there's nothing to change. */
export function settleCards(c0: Character, reg: Registry): Character {
  let c = c0
  for (const on of c0.activeEffects ?? []) {
    const u = usedUp(reg, on)
    if (!u || !isLasting(u.it, u.p)) continue
    // the part that was a feature already
    const had = c.customFeatures.find((f) => !f.card && f.name === u.it.name), made = cardFeature(reg, u.it, had?.id ?? on, on, had?.effects)
    const { [on]: _was, ...effectRounds } = c.effectRounds ?? {}
    void _was
    c = { ...c, activeEffects: c.activeEffects!.filter((x) => x !== on), effectRounds, customFeatures: had ? c.customFeatures.map((f) => (f === had ? { ...had, ...made } : f)) : [...c.customFeatures, made] }
  }
  const adj = c0.abilityAdjust, others = adj?.others
  if (!others) return c
  const notes = new Set(Object.values(others).flatMap((l) => l.flatMap((x) => (x.dur ? [] : x.note))))
  for (const it of Object.values(reg.items)) {
    const d = it.card?.does
    if (!notes.has(it.name) || !(d?.raise || d?.lower || d?.scores) || powersOf(it).some((p) => p.untilRest)) continue
    const mine = (l: { note: string; dur?: unknown }) => l.note === it.name && !l.dur, now = c.abilityAdjust!
    // the first of each ability came from the first of these cards, and so on
    const times = Math.max(...Object.values(now.others!).map((l) => l.filter(mine).length)), feats: Feature[] = []
    for (let i = 0; i < times; i++) {
      const add: Record<string, number> = {}
      for (const [a, l] of Object.entries(now.others!)) {
        const x = l.filter(mine)[i], from = l.filter(mine).length - (now.maxOthers?.[a]?.filter(mine).length ?? 0), top = now.maxOthers?.[a]?.filter(mine)[i - from]
        if (x) { add[`score.${a}`] = x.amount; if (top) add[`max.${a}`] = top.amount }
      }
      let id = `card:${it.id}`
      for (let n = 2; [...c.customFeatures, ...feats].some((f) => f.id === id); n++) id = `card:${it.id}#${n}`
      feats.push(cardFeature(reg, it, id, undefined, [{ add }]))
    }
    const without = <T extends { note: string; dur?: unknown }>(rec?: Record<string, T[]>) => rec && Object.fromEntries(Object.entries(rec).map(([a, l]) => [a, l.filter((x) => !mine(x))]))
    c = { ...c, abilityAdjust: { ...now, others: without(now.others), ...(now.maxOthers ? { maxOthers: without(now.maxOthers) } : {}) }, customFeatures: [...c.customFeatures, ...feats] }
  }
  return c
}
