import { describe, expect, it } from 'vitest'
import { allotted, restHours, resumeRest, stopRest, type RestProgress } from '../src/engine/restProgress'
import type { Character } from '../src/engine/types'

const noDrop = (c: Character) => c
const base = (rp: Partial<RestProgress>): Character => ({
  hp: { current: 10, temp: 0 }, resourcesUsed: { 'Second Wind': 2 }, hitDiceUsed: 3, inventory: [],
  restProgress: { kind: 'long', hours: 0, total: 8, interruptions: 0, maxHp: 40, finish: { exhaustion: 1, partial: false, dropMods: [], endEffects: [], temps: null },
    items: [{ k: 'hp', label: 'HP', units: 30, cost: 0.1, given: 0 }, { k: 'hd', label: 'HD', units: 3, cost: 1, given: 0 }, { k: 'res:Second Wind', label: 'SW', units: 2, cost: 0.5, given: 0 }], ...rp },
} as unknown as Character)

describe('hour-by-hour rests', () => {
  it('spreads points over the hours, first item first', () => {
    const c = base({})
    // 30×0.1 + 3 + 1 = 7 points over 8 hours
    expect(allotted(c.restProgress!, 1)).toEqual({ hp: 8, hd: 0, 'res:Second Wind': 0 })
    expect(allotted(c.restProgress!, 4).hp).toBe(30)
  })
  it('gives everything and finishes at the end', () => {
    let c = { ...base({}), exhaustion: 2 } as Character
    c = restHours(c, 3, noDrop)
    expect(c.hp.current).toBeGreaterThan(10)
    expect(c.restProgress?.hours).toBe(3)
    c = restHours(c, 8, noDrop)
    expect(c.restProgress).toBeUndefined()
    expect(c.hp.current).toBeNull()
    expect(c.hitDiceUsed).toBeUndefined()
    expect(c.resourcesUsed['Second Wind']).toBeUndefined()
    expect(c.exhaustion).toBe(1)
  })
  it('adds an hour per resumed interruption', () => {
    const c = resumeRest({ ...base({}), restProgress: { ...base({}).restProgress!, paused: true } } as Character, true)
    expect(c.restProgress!.total).toBe(9)
    expect(c.restProgress!.paused).toBe(false)
  })
  it('a Full Rest stopped after 8 hours counts as a Long Rest', () => {
    let c = base({ kind: 'full', total: 48, asLong: { hpGain: 20, hdBack: 1, resources: ['Second Wind'] } })
    c = restHours(c, 8, noDrop)
    c = stopRest(c, true, noDrop)
    expect(c.restProgress).toBeUndefined()
    expect(c.longRestsTaken).toBe(1)
    expect(c.resourcesUsed['Second Wind']).toBeUndefined()
  })
})
