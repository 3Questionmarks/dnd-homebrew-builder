import { describe, expect, it } from 'vitest'
import { d20, rollStrict } from '../src/engine/dice'

const many = (expr: string, n = 400) => Array.from({ length: n }, () => rollStrict(expr).total)

describe('AnyDice notation', () => {
  it('basic arithmetic and dice', () => {
    expect(rollStrict('3 + 4 * 2').total).toBe(11)
    expect(rollStrict('(1 + 2) * 3').total).toBe(9)
    for (const t of many('2d6 + 1')) expect(t >= 3 && t <= 13).toBe(true)
    for (const t of many('d%')) expect(t >= 1 && t <= 100).toBe(true)
    for (const t of many('d{2,4,6}')) expect([2, 4, 6]).toContain(t)
  })
  it('highest / lowest / middle', () => {
    const r = rollStrict('[highest 1 of 2d20] + 5')
    expect(r.natural).toBeGreaterThanOrEqual(1)
    expect(r.total).toBe(r.natural! + 5)
    for (const t of many('[highest 3 of 4d6]')) expect(t >= 3 && t <= 18).toBe(true)
    for (const t of many('[middle 1 of 3d20]')) expect(t >= 1 && t <= 20).toBe(true)
  })
  it('reroll and treat-as', () => {
    for (const t of many('[reroll 1 or below on d20 up to 0 times]')) expect(t).toBeGreaterThan(1)
    for (const t of many('[treat 2 or below as 3 on 2d6]')) expect(t).toBeGreaterThanOrEqual(6)
  })
  it('old shorthand and d20() output parse', () => {
    expect(rollStrict('2d20kh1+4').total).toBeGreaterThanOrEqual(5)
    expect(d20(3, 'advantage')).toBe('[highest 1 of 2d20] + 3')
    expect(rollStrict(d20(-1, 'disadvantage')).natural).toBeDefined()
  })
  it('reports syntax errors', () => {
    expect(() => rollStrict('2d6 +')).toThrow()
    expect(() => rollStrict('[frobnicate d6]')).toThrow()
  })
})

import { critExpr } from '../src/engine/dice'
describe('crit formulas', () => {
  it('doubles dice, or adds max / average', () => {
    expect(critExpr('2d6+3', 'normal')).toBe('4d6+3')
    expect(critExpr('2d6+3', 'crunchy')).toBe('2d6+3 + 12')
    expect(critExpr('2d6+3', 'crunchyAvg')).toBe('2d6+3 + 7')
    expect(critExpr('2d6+3', 'floor')).toBeNull()
  })
})
