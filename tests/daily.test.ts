import { describe, expect, it } from 'vitest'
import { advanceClock } from '../src/engine/clock'
import { eatFood, markRest } from '../src/engine/daily'
import type { Character } from '../src/engine/types'

const base = { hp: { current: 10, temp: 0 }, inventory: [], resourcesUsed: {}, clock: { day: 0, sec: 8 * 3600 } } as unknown as Character
const H = 3600

describe('end-of-day exhaustion', () => {
  it("Xanathar's: a save every 24 hours without a Long Rest, DC +5 each time", () => {
    const c = advanceClock(base, 49 * H, { noRestExhaustion: 'xanathar' })
    expect(c.pendingSaves?.map((s) => s.dc)).toEqual([10, 15])
  })
  it('tiered: one save against every DC so far', () => {
    const c = advanceClock(base, 72 * H, { noRestExhaustion: 'tiered' })
    expect(c.pendingSaves?.map((s) => s.tiers)).toEqual([[10], [10, 15], [10, 15, 20]])
  })
  it('escalating: +1, then +2', () => {
    const c = advanceClock(base, 48 * H, { noRestExhaustion: 'escalating' })
    expect(c.exhaustion).toBe(3)
  })
  it('a rest resets the count', () => {
    let c = advanceClock(base, 20 * H, { noRestExhaustion: 'flat' })
    c = markRest(c, 28 * H)
    c = advanceClock(c, 20 * H, { noRestExhaustion: 'flat' })
    expect(c.exhaustion).toBeUndefined()
  })
  it('food: a full day eaten is fine; nothing for 5 days is +1', () => {
    const o = { noRestExhaustion: 'off', foodRule: true, noFoodExhaustion: 'phb', foodPerRest: 10 }
    let c = advanceClock(eatFood(base, 10), 20 * H, o)
    expect(c.exhaustion).toBeUndefined(); expect(c.foodBank).toBeUndefined()
    c = advanceClock(c, 5 * 24 * H, o)
    expect(c.exhaustion).toBe(1)
    // every day with nothing rolls its own save too
    expect(c.pendingSaves?.filter((x) => x.why === 'a day without food').map((x) => x.dc)).toEqual([10, 10, 10, 10, 10])
    const half = advanceClock(eatFood(base, 3), 20 * H, o)
    expect(half.pendingSaves?.[0].dc).toBe(10)
    const s = { ...o, noFoodExhaustion: 'scaled' }
    expect(advanceClock(eatFood(base, 9), 20 * H, s).pendingSaves?.[0].dc).toBe(2)
    expect(advanceClock(eatFood(base, 5), 20 * H, s).pendingSaves?.[0].dc).toBe(10)
    expect(advanceClock(eatFood(base, 7), 20 * H, s).pendingSaves?.[0].dc).toBe(6)
  })
})
