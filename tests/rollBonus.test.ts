import { describe, expect, it } from 'vitest'
import { addDamage, bonusOf, roll } from '../src/engine/dice'

describe('bonuses added to a roll', () => {
  it('splits dice from numbers', () => {
    expect(bonusOf('+1d4')).toEqual({ flat: 0, dice: ' + 1d4' })
    expect(bonusOf('2')).toEqual({ flat: 2, dice: '' })
    expect(bonusOf('1d4 - 1')).toEqual({ flat: -1, dice: ' + 1d4' })
    expect(bonusOf('-d6+3')).toEqual({ flat: 3, dice: ' - 1d6' })
  })
  it('a d4 on an attack roll adds 1 to 4', () => {
    for (let i = 0; i < 30; i++) { const r = roll(`1d20 + 5${bonusOf('1d4').dice}`, 'a'), d20 = +r.detail.match(/d20\[(\d+)\]/)![1]; expect(r.total - d20 - 5).toBeGreaterThanOrEqual(1); expect(r.total - d20 - 5).toBeLessThanOrEqual(4) }
  })
  it('a flat number adds to damage', () => {
    const expr = addDamage(['1d10 necrotic', '2'], 'necrotic')
    for (let i = 0; i < 20; i++) { const r = roll(expr, 'd'); expect(r.total).toBeGreaterThanOrEqual(3); expect(r.total).toBeLessThanOrEqual(12) }
  })
})
