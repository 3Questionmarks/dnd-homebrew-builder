import { describe, expect, it } from 'vitest'
import { splitRewards } from '../src/engine/rewards'
import type { QuestRewards } from '../src/engine/types'

const split = (rewards: QuestRewards, worth: Record<string, number> = {}, who = ['a', 'b', 'c', 'd'], more = {}) =>
  Object.fromEntries(splitRewards({ rewards, ...more }, who, (id) => worth[id] ?? 0).map((s) => [s.id, s]))
const coins = (s: ReturnType<typeof split>) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.coins]))

describe('sharing out rewards', () => {
  it('gives each character a share, and the party one when it has one', () => {
    expect(coins(split({ coins: { gp: 500 } }))).toEqual({ a: { gp: 125 }, b: { gp: 125 }, c: { gp: 125 }, d: { gp: 125 }, party: {} })
    expect(coins(split({ coins: { gp: 500 }, shares: { party: 1 } }))).toEqual({ a: { gp: 100 }, b: { gp: 100 }, c: { gp: 100 }, d: { gp: 100 }, party: { gp: 100 } })
  })
  it('changes coins down, and leaves what will not split to the party', () => {
    expect(coins(split({ coins: { gp: 1 } }, {}, ['a', 'b', 'c']))).toEqual({ a: { sp: 3, cp: 3 }, b: { sp: 3, cp: 3 }, c: { sp: 3, cp: 3 }, party: { cp: 1 } })
  })
  it('counts an item in its share', () => {
    const s = split({ coins: { gp: 300 }, items: [{ id: 'x', to: 'a' }] }, { x: 5000 }, ['a', 'b'])
    expect(coins(s)).toEqual({ a: { gp: 125 }, b: { gp: 175 }, party: {} })
    expect(s.a).toMatchObject({ items: ['x'], worth: 17500, over: 0 })
  })
  it('divides the rest between the others when an item is worth more than a share', () => {
    const s = split({ coins: { gp: 100 }, items: [{ id: 'x', to: 'a' }, { id: 'y', to: 'b' }] }, { x: 100000, y: 1000 }, ['a', 'b', 'c'])
    expect(coins(s)).toEqual({ a: {}, b: { gp: 45 }, c: { gp: 55 }, party: {} })
    expect(s.a.over).toBeGreaterThan(0); expect(s.b.over).toBeLessThan(0)
  })
  it('gives the party what nobody has, and everything when nobody has a share', () => {
    expect(split({ coins: { gp: 10 }, items: [{ id: 'x' }, { id: 'y', to: 'gone' }] }, { x: 100 }, ['a']).party.items).toEqual(['x', 'y'])
    expect(coins(split({ coins: { pp: 3 }, shares: { a: 0 } }, {}, ['a']))).toEqual({ a: {}, party: { pp: 3 } })
  })
  it('keeps the coins as they are for one alone, and is only for whoever the quest is for', () => {
    expect(coins(split({ coins: { pp: 3 } }, {}, ['a', 'b'], { for: 'b' }))).toEqual({ a: {}, b: { pp: 3 }, party: {} })
  })
  it('never loses or makes money', () => {
    for (let n = 1; n < 400; n += 7) {
      const s = split({ coins: { gp: n, cp: n % 9 }, shares: { a: 2, b: 3, party: 1 }, items: [{ id: 'x', to: 'c' }] }, { x: n * 13 })
      expect(Object.values(s).reduce((t, x) => t + (x.coins.gp ?? 0) * 100 + (x.coins.sp ?? 0) * 10 + (x.coins.cp ?? 0), 0)).toBe(n * 100 + (n % 9))
    }
  })
})
