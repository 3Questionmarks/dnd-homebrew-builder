import { describe, expect, it } from 'vitest'
import { addDamage, critExpr, critRoll, diceOf, rerollDie, roll } from '../src/engine/dice'

const types = (expr: string) => roll(expr).split?.map((s) => s.type)

describe('damage added to an attack', () => {
  it('keeps the weapon its own type', () => {
    expect(addDamage(['1d8+4', '1d6 fire'], 'slashing')).toBe('1d8+4 slashing + 1d6 fire')
    expect(roll(addDamage(['7', '4 fire + 4 cold'], 'slashing')).split).toEqual([
      { type: 'slashing', total: 7 }, { type: 'fire', total: 4 }, { type: 'cold', total: 4 }])
  })
  it('counts untyped extras as the weapon type', () => {
    expect(roll(addDamage(['7', '3', '4 fire + 2', '-1'], 'slashing')).split).toEqual([
      { type: 'slashing', total: 11 }, { type: 'fire', total: 4 }])
  })
  it('leaves a formula that already names its types alone', () => {
    expect(addDamage(['1d8+4 slashing + 1d6 fire', ''], 'slashing')).toBe('1d8+4 slashing + 1d6 fire')
  })
  it('never lets the added type claim a weapon with no type, or one of the user\'s own', () => {
    for (const main of [undefined, '', 'starlight']) {
      const r = roll(addDamage(['7', '4 fire'], main))
      expect(r.total).toBe(11)
      expect(r.split).toEqual([{ type: 'fire', total: 4 }, { type: 'other', total: 7 }])
    }
  })
  it('keeps the types on a crit, under every crit rule', () => {
    const e = addDamage(['1d8+4', '1d6 fire'], 'slashing')
    expect(types(critExpr(e, 'normal')!)).toEqual(['slashing', 'fire'])
    expect(types(critExpr(e, 'crunchy')!)).toEqual(['slashing', 'fire'])
    expect(critRoll(e, '', 'floor').split!.map((s) => s.type)).toEqual(['slashing', 'fire'])
  })
  it('rerolls a die within its own type', () => {
    for (const main of ['slashing', undefined]) {
      let r = roll(addDamage(['1d8+1d4+4', '1d6+1d10 fire'], main))
      const n = diceOf(r).length
      expect(n).toBe(4)
      for (let i = 0; i < 40; i++) {
        r = rerollDie(r, i % n)!
        const sum = (t?: string) => diceOf(r).filter((d) => d.type === t).reduce((a, d) => a + d.value, 0)
        expect(r.split!.find((s) => s.type === 'fire')!.total).toBe(sum('fire'))
        expect(r.split!.find((s) => s.type === (main ?? 'other'))!.total).toBe(sum(main) + 4)
      }
    }
  })
})
