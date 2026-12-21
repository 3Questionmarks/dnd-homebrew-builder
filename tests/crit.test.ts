import { describe, expect, it } from 'vitest'
import { critRoll } from '../src/engine/dice'

describe('crit rules', () => {
  it('crunchy adds the dice maximum', () => {
    for (let i = 0; i < 50; i++) { const r = critRoll('2d6+3', 'x', 'crunchy'); expect(r.total).toBeGreaterThanOrEqual(17); expect(r.total).toBeLessThanOrEqual(27) }
  })
  it('crunchy average adds the rounded-down average', () => {
    for (let i = 0; i < 50; i++) { const r = critRoll('1d8+2', 'x', 'crunchyAvg'); expect(r.total).toBeGreaterThanOrEqual(7); expect(r.total).toBeLessThanOrEqual(14) }
  })
  it('floor: extra dice are at least the average (or the set floor)', () => {
    for (let i = 0; i < 50; i++) { expect(critRoll('2d6', 'x', 'floor').total).toBeGreaterThanOrEqual(9) }
    for (let i = 0; i < 50; i++) { const t = critRoll('2d6', 'x', 'floor', 6).total; expect(t).toBeGreaterThanOrEqual(14); expect(t).toBeLessThanOrEqual(24) }
  })
  it('normal doubles the dice', () => {
    for (let i = 0; i < 50; i++) { const r = critRoll('1d4', 'x', 'normal'); expect(r.total).toBeGreaterThanOrEqual(2); expect(r.total).toBeLessThanOrEqual(8) }
  })
})
