// Death and coming back, and what spells take off a creature: conditions, curses, poisons, other spells. A spell that
// does it at once is sent to others as its effect ("spell:revivify@3"), which never stays on: applyCast sees to it here.
import { cardRest } from './cardRest'
import { cure, woken } from './casts'
import { endCondition } from './compute'
import { nowOf } from './clock'
import { dayOf, yearDays } from './calendar'
import { cursesOn, liftCurse } from './curses'
import { exhMax } from './exhaustion'
import { settingsOf } from './settings'
import type { Character, CharacterSettings, Registry, SpellDef } from './types'

const own = (c: Character, patch: Partial<CharacterSettings>): Character => ({ ...c, settings: { ...c.settings, ...patch } })
/** Three failed death saves at 0 Hit Points, or too much Exhaustion. The effect `dead` in rules.yaml says the same. */
export const isDead = (c: Character, reg: Registry) => (c.hp.current === 0 && (c.deathSaves?.fail ?? 0) >= 3) || (c.exhaustion ?? 0) >= exhMax(settingsOf(c, reg).options)
export const kill = (c: Character): Character => ({ ...c, hp: { ...c.hp, current: 0, temp: 0, tempSources: c.hp.tempSources && [] }, deathSaves: { success: 0, fail: 3 } })
/** How long it has been dead by its own clock, in seconds, or undefined when that isn't known. */
export const deadFor = (c: Character, reg: Registry) => (isDead(c, reg) && c.settings?.diedAt !== undefined ? Math.max(0, nowOf(c) - c.settings.diedAt) : undefined)
/** The longest a spell can bring someone back after, in seconds. */
/** A year is the calendar's, leap days left out. */
export const reviveWithin = (c: Character, w: NonNullable<NonNullable<SpellDef['restores']>['within']>, reg: Registry) =>
  w.n * (w.unit === 'minute' ? 60 : w.unit === 'hour' ? 3600 : w.unit === 'day' ? dayOf(c) : yearDays(settingsOf(c, reg).calendar) * dayOf(c))
/** Dead too long for it: an unknown time of death never is. */
export const tooLongDead = (secs: number | undefined, c: Character, r: SpellDef['restores'], reg: Registry) => !!r?.within && secs !== undefined && secs > reviveWithin(c, r.within, reg)
/** Keep the time of death on the sheet, by its clock: set when it dies, gone once it isn't dead. */
export const tidyDied = (c: Character, reg: Registry): Character => {
  const dead = isDead(c, reg), at = c.settings?.diedAt
  return dead === (at !== undefined) ? c : own(c, { diedAt: dead ? nowOf(c) : undefined })
}
/** Not dead after all, such as after a mistake: it doesn't count as being revived. */
export const undie = (c: Character, reg: Registry): Character => ({ ...c, deathSaves: { success: 0, fail: 0 }, exhaustion: Math.max(0, Math.min(c.exhaustion ?? 0, exhMax(settingsOf(c, reg).options) - 1)) || undefined })

export const timesRevived = (c: Character) => c.settings?.revived ?? 0
export const setRevived = (c: Character, n: number): Character => own(c, { revived: Math.max(0, Math.floor(n) || 0) || undefined })
/** Back from the dead with this many Hit Points. */
export function revive(c: Character, hp: number, maxHp: number, reg: Registry): Character {
  // one level of Exhaustion fewer, and no longer attuned to anything but what has cursed them
  const back = undie({ ...c, exhaustion: (c.exhaustion ?? 0) - 1 }, reg), now = Math.min(maxHp, Math.max(1, hp))
  return setRevived({ ...back, conditions: woken(back, reg), hp: { ...c.hp, current: now >= maxHp ? null : now }, deathSaves: undefined, inventory: c.inventory.some((e) => e.attuned && !e.cursed) ? c.inventory.map((e) => (e.attuned && !e.cursed ? { ...e, attuned: undefined } : e)) : c.inventory,
    activeEffects: (c.activeEffects ?? []).filter((x) => x !== 'stable' && x !== 'dead') }, timesRevived(c) + 1)
}
/** A Long Rest takes 1 off what being raised from the dead costs. */
export const restRaised = (c: Character, kind: 'short' | 'long' | 'full'): Character => (kind !== 'short' && c.settings?.raised ? own(c, { raised: c.settings.raised - 1 || undefined }) : c)

/** The spell in the id of one that acts at once, with what was picked for it. */
export function restoring(reg: Registry, id: string | undefined): { def: SpellDef; pick?: string; level: number } | undefined {
  const m = id?.match(/^spell:([^~@]+)(?:~([^@]+))?(?:@(\d+))?/), def = m && Object.hasOwn(reg.spells, m[1]) ? reg.spells[m[1]] : undefined
  return m && def && (def.restores || def.dispels) ? { def, pick: m[2], level: m[3] ? +m[3] : def.level } : undefined
}
/** Whether that's all there is to it, so that nothing stays on. */
export const atOnce = (d: SpellDef) => !!(d.restores || d.dispels) && !d.effects?.length && !d.conditions?.length && !d.gives

const lost = <T extends { amount: number }>(l: Record<string, T[]> | undefined, keep: (k: string) => boolean) => l && Object.fromEntries(Object.entries(l).map(([k, v]) => [k, keep(k) ? v : v.filter((x) => x.amount >= 0)]))
/** It gives a Short Rest only once before a Long Rest: the effect that says so. */
export const restedId = (d: SpellDef) => `rested:${d.id}`
export const rested = (c: Character, d: SpellDef) => !!c.activeEffects?.includes(restedId(d))
/** Take the Short Rest something gave: no time goes by, and it isn't one of the rests there's a limit on. */
export const takeGivenRest = (c: Character, reg: Registry, dice: number) => { const r = cardRest(c, reg, 'short', dice); return { ...r, char: own(r.char, { restGiven: undefined }) } }
export const skipGivenRest = (c: Character): Character => own(c, { restGiven: undefined })
/** Do what the spell takes off, or gives back. The same character when there was nothing for it to do. */
export function restore(c0: Character, d: SpellDef, pick: string | undefined, level: number, reg: Registry, maxHp: number): Character {
  if (d.dispels) return dispel(c0, reg, level, pick)
  const r = d.restores
  if (!r) return c0
  const dead = isDead(c0, reg)
  let c = c0
  if (r.revives !== undefined) { if (!dead || tooLongDead(deadFor(c0, reg), c0, r, reg)) return c0; c = revive(c, r.revives === 'full' ? maxHp : r.revives, maxHp, reg); if (r.ordeal) c = own(c, { raised: 4 }) }
  // nothing else here does anything for the dead
  else if (dead) return c0
  if (r.rest && !rested(c, d)) c = own({ ...c, activeEffects: [...(c.activeEffects ?? []), restedId(d)] }, { restGiven: d.name })
  if (r.stable && c.hp.current === 0) c = { ...c, deathSaves: { success: 3, fail: c.deathSaves?.fail ?? 0 } }
  if (r.full) c = { ...c, ...(c.hp.current === 0 ? { conditions: woken(c, reg) } : {}), hp: { ...c.hp, current: null }, deathSaves: undefined, activeEffects: (c.activeEffects ?? []).filter((x) => x !== 'stable') }
  if (r.rises) c = { ...c, conditions: endCondition(reg, c.conditions, 'prone') }
  const ends = (r.conditions ?? []).map((x) => (x === '{pick}' ? pick ?? '' : x))
  if (ends.includes('exhaustion')) c = { ...c, exhaustion: Math.max(0, (c.exhaustion ?? 0) - 1) || undefined }
  if (ends.includes('scores')) c = { ...c, activeEffects: (c.activeEffects ?? []).filter((x) => !x.startsWith('drain:')), abilityAdjust: c.abilityAdjust && { ...c.abilityAdjust, others: lost(c.abilityAdjust.others, () => false) } }
  if (ends.includes('max') && c.statAdjust?.others) c = { ...c, statAdjust: { ...c.statAdjust, others: lost(c.statAdjust.others, (k) => k !== 'hp') } }
  if (ends.includes('max') && c.settings?.hpAdjust?.some((x) => x.amount < 0)) c = own(c, { hpAdjust: c.settings.hpAdjust.filter((x) => x.amount >= 0) })
  if (r.curses || ends.includes('curse')) for (const x of cursesOn(c, reg)) c = liftCurse(c, reg, x.id)
  return cure(c, ends.filter((x) => (c.conditions ?? []).some((k) => k.replace(/^condition:/, '') === x)), reg)
}

// ---------- ending spells ----------

export interface OnThem { /** the effect's id */ id: string; /** the spell */ spell: string; name: string; level: number }
/** The spells among these effects, with the level each was cast at where that's known, and otherwise its own. */
export const spellsAmong = (reg: Registry, ids: string[]): OnThem[] => ids.flatMap((id) => {
  const m = id.match(/^spell:([^~@]+)(?:[^@]*)(?:@(\d+))?/) ?? id.match(/^on:[^:]+:([^~@]+)(?:[^@]*)(?:@(\d+))?/), d = m ? (Object.hasOwn(reg.spells, m[1]) ? reg.spells[m[1]] : undefined) : Object.values(reg.spells).find((s) => s.gives === id)
  return d ? [{ id, spell: d.id, name: d.name, level: m?.[2] ? +m[2] : d.level }] : []
})
/** Dispel Magic: every spell of this level or lower ends, or just the one a check was made for. */
export function dispel(c: Character, reg: Registry, level: number, spell?: string): Character {
  const gone = spellsAmong(reg, c.activeEffects ?? []).filter((x) => (spell ? x.spell === spell : x.level <= level)).map((x) => x.id)
  return gone.length ? { ...c, activeEffects: c.activeEffects!.filter((x) => !gone.includes(x)) } : c
}
