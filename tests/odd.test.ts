import { describe, expect, it } from 'vitest'
import { drawn, joinStack, marked, markMagic, marksOf, oddOf, splitStack } from '../src/engine/odd'
import type { InventoryEntry } from '../src/engine/types'

const e = (o: Partial<InventoryEntry> = {}): InventoryEntry => ({ uid: 'u', itemId: 'potion_of_healing', qty: 4, ...o })
describe('marks on items that may be something else', () => {
  it('go on every magic item the DM hands out, as one lot', () => {
    const it = { id: 'x', name: 'x', type: 'potion', rarity: 'common' }, m = markMagic(e(), it)
    expect(m.odd).toHaveLength(4); expect(new Set(m.odd).size).toBe(1)
    expect(markMagic(e(), { ...it, rarity: undefined }).odd).toBeUndefined(); expect(markMagic(m, it)).toBe(m)
    expect(marked(e({ qty: 1 })).entry.odd).toEqual([expect.stringMatching(/^[0-9a-f]{10}$/)])
  })
  it('stay with their pieces when a stack is split and put together again', () => {
    for (let i = 0; i < 50; i++) {
      const s = e({ uid: `u${i}`, qty: 5, odd: ['a', 'a', 'b'] }), n = 1 + (i % 4), [part, left] = splitStack(s, n)
      expect([part.qty, left.qty]).toEqual([n, 5 - n]); expect(oddOf(part).length).toBeLessThanOrEqual(n); expect(oddOf(left).length).toBeLessThanOrEqual(5 - n)
      expect([...oddOf(joinStack(part, left))].sort()).toEqual(['a', 'a', 'b']); expect(splitStack(s, n)).toEqual([part, left])
    }
    expect(marksOf(e({ odd: ['a', 'b', 'a'] }))).toEqual([['a', 2], ['b', 1]]); expect(oddOf(e({ qty: 1, odd: ['a', 'b'] }))).toEqual(['a'])
  })
  it('come to hand about as often as a piece picked blindly would', () => {
    let hits = 0
    for (let i = 0; i < 4000; i++) if (drawn(e({ uid: `x${i}`, odd: ['bad'] }))) hits++
    expect(hits / 4000).toBeGreaterThan(0.2); expect(hits / 4000).toBeLessThan(0.3)
    expect(drawn(e({ qty: 1, odd: ['bad'] }))).toBe('bad'); expect(drawn(e())).toBeUndefined()
  })
})
