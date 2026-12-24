import { describe, expect, it } from 'vitest'
import { evenCoins, rewardParts } from '../src/engine/rewards'
import type { QuestRewards } from '../src/engine/types'

const ALL = ['a', 'b', 'c', 'd']
const at = (worth: Record<string, number>) => (id: string) => worth[id] ?? 0
const even = (rewards: QuestRewards, who = ALL, worth: Record<string, number> = {}, more = {}) => evenCoins({ rewards, ...more }, who, at(worth))
const parts = (rewards: QuestRewards, who = ALL, worth: Record<string, number> = {}, more = {}) => Object.fromEntries(rewardParts({ rewards, ...more }, who, at(worth)).map((s) => [s.id, s]))

describe('dividing rewards by hand', () => {
  it('leaves everything with the party until it is divided, or with whoever the quest is for', () => {
    expect(parts({ coins: { gp: 500 } }).party.coins).toEqual({ gp: 500 })
    const s = parts({ coins: { pp: 3 } }, ['a', 'b'], {}, { for: 'b' })
    expect(s.b.coins).toEqual({ pp: 3 }); expect(s.party.coins).toEqual({})
  })
  it('gives the party what nobody has, and items that belong to someone who left', () => {
    const s = parts({ coins: { gp: 100, sp: 5 }, split: { a: { gp: 60 }, b: { sp: 5 } }, items: [{ id: 'x', to: 'a' }, { id: 'y', to: 'gone' }, { id: 'z' }] }, ['a', 'b'], { x: 50 })
    expect(s.a).toMatchObject({ coins: { gp: 60 }, items: ['x'], worth: 6050 })
    expect(s.party).toMatchObject({ coins: { gp: 40 }, items: ['y', 'z'] })
  })
  it('never gives out more than the quest pays', () => {
    const s = parts({ coins: { gp: 50 }, split: { a: { gp: 40 }, b: { gp: 40, pp: 1 } } }, ['a', 'b'])
    expect([s.a.coins, s.b.coins, s.party.coins]).toEqual([{ gp: 40 }, { gp: 10 }, {}])
  })
})

describe('evening out the coins', () => {
  it('goes by the number of shares', () => {
    expect(even({ coins: { gp: 500 } })).toEqual({ a: { gp: 125 }, b: { gp: 125 }, c: { gp: 125 }, d: { gp: 125 } })
    const r = { coins: { gp: 500 }, shares: { party: 1 } }, split = even(r)
    expect(split).toEqual({ a: { gp: 100 }, b: { gp: 100 }, c: { gp: 100 }, d: { gp: 100 } })
    expect(parts({ ...r, split }).party.coins).toEqual({ gp: 100 })
    expect(even({ coins: { gp: 90 }, shares: { a: 2 } }, ['a', 'b'])).toEqual({ a: { gp: 60 }, b: { gp: 30 } })
  })
  it('never changes a coin for smaller ones', () => {
    expect(even({ coins: { gp: 5 } }, ['a', 'b', 'c'])).toEqual({ a: { gp: 1 }, b: { gp: 1 }, c: { gp: 1 } })
    expect(even({ coins: { pp: 1 } }, ['a', 'b'])).toEqual({})
  })
  it('shares out each kind of coin, and makes up the difference with smaller ones', () => {
    expect(even({ coins: { pp: 2, gp: 20 } }, ['a', 'b'])).toEqual({ a: { pp: 1, gp: 10 }, b: { pp: 1, gp: 10 } })
    expect(even({ coins: { pp: 1, gp: 30 } }, ['a', 'b'])).toEqual({ a: { pp: 1, gp: 10 }, b: { gp: 20 } })
  })
  it('counts what someone\'s items are worth, and divides the rest when that is more than a share', () => {
    expect(even({ coins: { gp: 300 }, items: [{ id: 'x', to: 'a' }] }, ['a', 'b'], { x: 5000 })).toEqual({ a: { gp: 125 }, b: { gp: 175 } })
    expect(even({ coins: { gp: 100 }, items: [{ id: 'x', to: 'a' }, { id: 'y', to: 'b' }] }, ['a', 'b', 'c'], { x: 100000, y: 1000 })).toEqual({ b: { gp: 45 }, c: { gp: 55 } })
  })
  it('leaves it all to the party when nobody has a share', () => expect(even({ coins: { pp: 3 }, shares: { a: 0 } }, ['a'])).toEqual({}))
  it('never loses, makes or changes a coin, and is as even as the coins allow', () => {
    for (let n = 1; n < 400; n += 7) {
      const r: QuestRewards = { coins: { pp: n % 5, gp: n, cp: 400 }, shares: { party: 1 } }, s = parts({ ...r, split: even(r) })
      for (const k of ['pp', 'gp', 'cp']) expect(Object.values(s).reduce((t, x) => t + (x.coins[k] ?? 0), 0)).toBe(r.coins![k])
      const w = ALL.map((x) => s[x].worth); expect(Math.max(...w) - Math.min(...w)).toBeLessThanOrEqual(1)
    }
  })
})
