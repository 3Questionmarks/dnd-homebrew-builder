import { describe, expect, it } from 'vitest'
import { applyCast, asksFirst, dropCasts, tidyCasts, undoCast, type Cast } from '../src/engine/casts'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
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
