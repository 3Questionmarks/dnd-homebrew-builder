import { describe, expect, it } from 'vitest'
import { d20, rerollDie, rollStrict } from '../src/engine/dice'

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

import { describeExpr } from '../src/engine/dice'
describe('readable roll names', () => {
  it('describes AnyDice formulas', () => {
    expect(describeExpr('[highest 1 of 2d20] + 5')).toBe('d20 with Advantage + 5')
    expect(describeExpr('[lowest 1 of 2d8]')).toBe('d8 with Disadvantage')
    expect(describeExpr('[highest 3 of 4d6]')).toBe('4d6, keep highest 3')
    expect(describeExpr('[reroll 2 or below on 2d6 up to 1 times] + 3')).toBe('2d6 (reroll 2 or lower once) + 3')
    expect(describeExpr('[treat 1 or below as 2 on 4d4]')).toBe('4d4 (1s count as 2)')
    expect(describeExpr('[highest 1 of [reroll 1 or below on 2d20]]')).toBe('d20 with Advantage (reroll 1s once)')
    expect(describeExpr('1d20+2')).toBe('d20+2')
    expect(describeExpr('d%')).toBe('d100')
    expect(describeExpr('[reroll 1 or below on d6 up to 0 times]')).toBe('d6 (reroll 1s every time)')
  })
})

import { exprDist } from '../src/engine/diceDist'
describe('roll distributions', () => {
  const close = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(1e-9)
  it('works out common formulas exactly', () => {
    close(exprDist('2d6 + 3')!.mean, 10)
    close(exprDist('2d6')!.p.get(7)!, 6 / 36)
    close(exprDist('[highest 1 of 2d20]')!.mean, 13.825)
    close(exprDist('[lowest 1 of 2d20]')!.mean, 7.175)
    close(exprDist('[highest 3 of 4d6]')!.mean, 12.244598765432098)
    close(exprDist('[reroll 2 or below on d6]')!.mean, (1 + 2) * (2 / 6) / 6 + (3 + 4 + 5 + 6) * (1 + 2 / 6) / 6)
    close(exprDist('[reroll 1 or below on d6 up to 0 times]')!.mean, 4)
    close(exprDist('[treat 1 or below as 2 on d4]')!.mean, 2.75)
    expect(exprDist('2d6')!.sampled).toBe(false)
  })
  it('rejects nonsense', () => { expect(exprDist('2d6 +')).toBeNull() })
})

describe('typed damage', () => {
  it('splits a roll by damage type', async () => {
    const { rollStrict, critExpr, splitTyped } = await import('../src/engine/dice')
    expect(splitTyped('2d6 + 3 slashing + 1d6 fire')).toEqual([{ expr: '2d6 + 3', type: 'slashing' }, { expr: '1d6', type: 'fire' }])
    expect(splitTyped('2d6 + 3')).toBeNull()
    const r = rollStrict('4 slashing + 2 fire')
    expect(r.total).toBe(6)
    expect(r.split).toEqual([{ type: 'slashing', total: 4 }, { type: 'fire', total: 2 }])
    expect(critExpr('2d6 + 3 slashing + 1d6 fire', 'normal')).toBe('4d6 + 3 slashing + 2d6 fire')
    expect(critExpr('2d6 + 3 slashing + 1d6 fire', 'crunchy')).toBe('2d6 + 3 + 12 slashing + 1d6 + 6 fire')
  })
})

import { rerollD20 } from '../src/engine/dice'
describe('rerolling the d20', () => {
  const of = (detail: string, total: number) => ({ id: 1, label: 'Save', expr: '', time: 0, detail, total })
  it('keeps the new result of a single d20', () => {
    for (let i = 0; i < 50; i++) { const r = rerollD20(of('1d20[9] + 4 + 1d4[2]', 15))!; expect(r.total).toBe(r.natural! + 6); expect(r.natural).toBeGreaterThan(0) }
  })
  it('rerolls the lower of two, and keeps the higher or lower as before', () => {
    for (let i = 0; i < 50; i++) {
      const a = rerollD20(of('[highest 1 of 2d20[3, 12] → 12] + 4', 16))!, d = rerollD20(of('[lowest 1 of 2d20[12, 3] → 3] - 1', 2))!
      expect(a.total).toBeGreaterThanOrEqual(16); expect(a.total).toBe(a.natural! + 4)
      expect(d.natural).toBeLessThanOrEqual(12); expect(d.total).toBe(d.natural! - 1)
    }
  })
  it('can be rerolled again', () => expect(rerollD20(rerollD20(of('[highest 1 of 2d20[3, 12] → 12]', 12))!)!.label).toBe('Save (reroll)'))
})

it('remembers each die it rolled, for showing them', () => {
  const adv = rollStrict('[highest 1 of 2d20] + 1d4 + 2'), d = adv.dice!
  expect(d.map((x) => x.sides)).toEqual([20, 20, 4])
  expect(d.filter((x) => !x.dropped).reduce((n, x) => n + x.value, 2)).toBe(adv.total)
  expect(d.filter((x) => x.dropped)).toHaveLength(1)
  const typed = rollStrict('2d6 + 3 slashing + 1d8 fire')
  expect(typed.dice!.reduce((n, x) => n + x.value, 3)).toBe(typed.total)
  for (let i = 0; i < 30; i++) {
    const r = rollStrict('[reroll 3 or below on 2d6 up to 0 times]')
    expect(r.dice!.every((x) => x.value > 3)).toBe(true)
    const e = rollStrict('[explode 3d4]')
    expect(e.dice!.reduce((n, x) => n + x.value, 0)).toBe(e.total)
  }
  expect(rollStrict('d{5,7}').dice![0].faces).toEqual([5, 7])
  expect(rerollDie(rollStrict('4d6'), 1)!.dice).toHaveLength(1)
})
