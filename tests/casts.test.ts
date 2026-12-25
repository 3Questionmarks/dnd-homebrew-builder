import { describe, expect, it } from 'vitest'
import { applyCast, asksFirst, dropCasts, tidyCasts, undoCast, type Cast } from '../src/engine/casts'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { effectDef, endedByRoll } from '../src/engine/effects'
import { fromDm } from '../src/online/casts'
import { newTurn } from '../src/engine/turns'
import { slotLeft, takeAction, tookIt } from '../src/engine/actions'
import { ownPicks, usesOf, waysFor } from '../src/ui/UseOn'
import { newCharacter } from '../src/state'
import type { Character } from '../src/engine/types'

const reg = buildRegistry()
const char = (p: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), hp: { current: 10, temp: 0 }, ...p })
const cast = (what: Cast['what'], id = 'a', by = 'Mira'): Cast => ({ id, by, what })
const apply = (c: Character, x: Cast) => applyCast(c, x, reg, 20, 'standard')
const HASTE = { name: 'Haste', effect: 'hasted', rounds: 10 }

describe('a cast on a sheet', () => {
  it('turns the effect on with its rounds and who it came from', () => {
    const c = apply(char(), cast(HASTE)).char
    expect(c).toMatchObject({ activeEffects: ['hasted'], effectRounds: { hasted: 10 }, effectFrom: [{ uid: 'a', on: 'e:hasted', by: 'Mira' }] })
    expect(compute(c, reg).stat('ac')).toBe(compute(char(), reg).stat('ac') + 2)
    expect(apply(char(), cast({ name: 'Bardic Inspiration', effect: 'inspired', die: 8 })).char).toMatchObject({ inspirationDie: 8, effectRounds: { inspired: -1 } })
  })
  it("ends only what that cast put on", () => {
    let c = apply(apply(char(), cast(HASTE)).char, cast(HASTE, 'b', 'Tom')).char
    c = dropCasts(c, ['a'], reg)
    expect(c.activeEffects).toEqual(['hasted'])
    c = dropCasts(c, ['b'], reg)
    expect(c.activeEffects).toEqual([]); expect(c.effectFrom).toBeUndefined()
    const own = dropCasts(apply(char({ activeEffects: ['hasted'] }), cast(HASTE)).char, ['a'], reg)
    expect(own.activeEffects).toEqual(['hasted'])
    expect(dropCasts(own, ['zzz'], reg)).toBe(own)
  })
  it('heals up to the maximum, and undoing takes back only what it gave', () => {
    const c = char({ hp: { current: 15, temp: 0 } }), r = apply(c, cast({ name: 'Cure Wounds', heal: 9 }))
    expect(r.char.hp.current).toBe(20)
    expect(undoCast(r.char, cast({ name: 'Cure Wounds', heal: 9 }), r.undo, reg, 20, 'standard').hp.current).toBe(15)
  })
  it('wakes someone at 0 HP, and undoing puts them back', () => {
    const c = char({ hp: { current: 0, temp: 0 }, deathSaves: { success: 1, fail: 2 } }), x = cast({ name: 'Healing Word', heal: 4 }), r = apply(c, x)
    expect(r.char.hp.current).toBe(4); expect(r.char.deathSaves).toBeUndefined()
    expect(undoCast(r.char, x, r.undo, reg, 20, 'standard')).toMatchObject({ hp: { current: 0 }, deathSaves: { success: 1, fail: 2 } })
  })
  it('keeps the higher temporary hit points, and undoes them even after damage', () => {
    const x = cast({ name: 'Heroism', temp: 5 }), had = char({ hp: { current: 10, temp: 8 } })
    expect(apply(had, x).char.hp.temp).toBe(8)
    const r = apply(char({ hp: { current: 10, temp: 2 } }), x)
    expect(r.char.hp.temp).toBe(5)
    expect(undoCast(r.char, x, r.undo, reg, 20, 'standard').hp.temp).toBe(2)
    expect(undoCast({ ...r.char, hp: { current: 10, temp: 1 } }, x, r.undo, reg, 20, 'standard').hp).toMatchObject({ current: 10, temp: 0 })
  })
  it('asks first about conditions, effects that are not meant for allies, and the dead', () => {
    expect(asksFirst(HASTE, char(), reg)).toBe(false)
    expect(asksFirst({ name: 'Hold Person', condition: 'paralyzed' }, char(), reg)).toBe(true)
    expect(asksFirst({ name: '?', effect: 'raging' }, char(), reg)).toBe(true)
    expect(asksFirst({ name: '?', effect: 'nothing' }, char(), reg)).toBe(true)
    expect(asksFirst({ name: 'Cure Wounds', heal: 5 }, char({ hp: { current: 0, temp: 0 }, deathSaves: { success: 0, fail: 3 } }), reg)).toBe(true)
  })
  it('adds and removes conditions', () => {
    const c = apply(char({ conditions: ['prone'] }), cast({ name: 'Hold Person', condition: 'paralyzed' })).char
    expect(c.conditions).toEqual(['prone', 'paralyzed'])
    expect(dropCasts(c, ['a'], reg).conditions).toEqual(['prone'])
  })
  it('forgets where an effect came from once it is off', () => {
    const c = apply(char(), cast(HASTE)).char
    expect(tidyCasts(c)).toBe(c)
    expect(tidyCasts({ ...c, activeEffects: [] }).effectFrom).toBeUndefined()
    expect(tidyCasts(char({ concentratingOn: { id: 'g', name: 'Haste' }, activeEffects: [] })).concentratingOn).toBeUndefined()
  })
})

describe('Help', () => {
  const HELP = { name: 'Help', effect: 'helped:skill.athletics', rounds: 2 }
  const check = (c: Character, skill: string, ab: string) => compute(c, reg).rollMods(['d20', 'check', `check.${ab}`, `skill.${skill}`]).adv
  it('gives Advantage on the chosen skill only, by name', () => {
    const c = apply(char(), cast(HELP)).char
    expect(check(c, 'athletics', 'str')).toEqual(['Effect: Helped (Athletics)']); expect(check(c, 'stealth', 'dex')).toEqual([])
    expect(effectDef(reg, 'helped:tool.thieves_tools')?.description).not.toContain('{')
    expect(compute(char({ activeEffects: ['helped:nonsense'] }), reg).errors).toEqual([])
  })
  it('goes on without asking, and two people can help with two skills', () => {
    expect(asksFirst(HELP, char(), reg)).toBe(false)
    let c = apply(apply(char(), cast(HELP)).char, cast({ ...HELP, effect: 'helped:skill.stealth' }, 'b', 'Tom')).char
    expect(c.activeEffects).toEqual(['helped:skill.athletics', 'helped:skill.stealth'])
    c = dropCasts(c, ['a'], reg)
    expect(c.activeEffects).toEqual(['helped:skill.stealth'])
  })
  it('is used up by that check', () => {
    const on = ['helped:skill.athletics', 'helped:skill.stealth']
    expect(endedByRoll(reg, on, ['d20', 'check', 'check.str', 'skill.athletics'])).toEqual(['helped:skill.athletics'])
    expect(endedByRoll(reg, on, ['d20', 'save', 'save.str'])).toEqual([])
  })
  it('only offers skills and tools the helper is proficient with', () => {
    expect(usesOf(reg.glossary['action:help'].target)[0].proficient).toBe(true)
    const level: Record<string, string> = { 'skill.athletics': 'prof', 'skill.stealth': 'expertise', 'skill.arcana': 'half' }
    const comp = { ...compute(char(), reg), profLevel: (k: string) => level[k] ?? 'none' } as ReturnType<typeof compute>
    expect(ownPicks(reg, comp).map((x) => x.key)).toEqual(['skill.athletics', 'skill.stealth'])
  })
  it('distracting an enemy is a reminder on the helper until their next turn, and changes no rolls', () => {
    const c = char({ activeEffects: ['distracting'], turnBased: true }), comp = compute(c, reg)
    expect(comp.notes.map((n) => n.text).join()).toMatch(/Distracting/)
    expect(comp.rollMods(['d20', 'attack', 'attack.melee']).adv).toEqual([])
    expect(newTurn(c, reg).activeEffects).toEqual([])
    const ways = waysFor(undefined, reg, usesOf(reg.glossary['action:help'].target))
    expect(ways.map((w) => w.applies)).toEqual(['distracting']) // also with nobody else around
  })
  it("lasts through the ally's own next turn, in case the helper's never comes", () => {
    const one = newTurn(apply(char({ turnBased: true }), cast(HELP)).char, reg)
    expect(one.activeEffects).toEqual(['helped:skill.athletics'])
    expect(newTurn(one, reg).activeEffects).toEqual([])
  })
  it('from the DM, conditions and any effect go straight on', () => {
    expect(asksFirst({ name: 'Trap', condition: 'poisoned' }, char(), reg, true)).toBe(false)
    expect(asksFirst({ name: '?', effect: 'raging' }, char(), reg, true)).toBe(false)
    expect(asksFirst({ name: '?', effect: 'distracted' }, char(), reg)).toBe(true)
    expect(fromDm({ from: null, by: 'The DM' })).toBe(true); expect(fromDm({ from: null, by: 'Someone who left' })).toBe(false)
  })
})

describe('taking an action', () => {
  it('spends one action a turn, and nothing out of turn-based mode', () => {
    const c = char({ turnBased: true }), comp = compute(c, reg), one = takeAction(c, comp, 'action', 'Search')
    expect(tookIt(one, 'Search')).toBe(true); expect(slotLeft(one, comp, 'action')).toBe(false); expect(slotLeft(one, comp, 'bonus')).toBe(true)
    expect(takeAction(one, comp, 'action', 'Study')).toBe(one)
    expect(newTurn(one, reg).turnUsed).toEqual({})
    const free = char()
    expect(takeAction(free, comp, 'action', 'Search')).toBe(free); expect(slotLeft(free, comp, 'action')).toBe(true)
  })
})
