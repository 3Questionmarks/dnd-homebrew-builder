import { describe, expect, it } from 'vitest'
import { barterOf, chargedFor, paidFor } from '../src/engine/barter'
import { buildRegistry } from '../src/engine/loader'
import { newCharacter } from '../src/state'

const reg = buildRegistry([])
const at = (passive: number, vendorAttitude = 0, options: Record<string, unknown> = {}) => barterOf({
  ...newCharacter(reg.rules.abilities.map((a) => a.id)), ownRules: true, vendorAttitude,
  settings: { options: { sellAdjust: true, ...options } as never },
}, reg, passive)

describe('bartering', () => {
  it('leaves prices alone when switched off, whatever the attitude', () => {
    expect(at(18, 100, { sellAdjust: false })).toMatchObject({ on: false, buyPct: 100, sellPct: 50 })
  })
  it('can be left out of one sale without changing the rule', () => {
    const c = { ...newCharacter(reg.rules.abilities.map((a) => a.id)), ownRules: true, vendorAttitude: 100, settings: { options: { sellAdjust: true } as never } }
    expect(barterOf(c, reg, 15, true)).toMatchObject({ allowed: true, on: false, buyPct: 100, sellPct: 50 })
    expect(barterOf(c, reg, 15)).toMatchObject({ allowed: true, on: true, buyPct: 75, sellPct: 100 })
  })
  it('charges the listed price at a neutral vendor', () => {
    expect(at(10)).toMatchObject({ buyPct: 100, sellPct: 50 })
  })
  it('moves both prices by the same divisor', () => {
    expect(at(12, 40)).toMatchObject({ buyPct: 80, sellPct: 62.5 })
    expect(at(10, -100)).toMatchObject({ buyPct: 125, sellPct: 40 })
    expect(at(8)).toMatchObject({ buyPct: 110, sellPct: 45.5 })
  })
  it('stops at the lowest and highest prices', () => {
    expect(at(25, 100)).toMatchObject({ persuasion: 5, buyPct: 75, sellPct: 100 })
    expect(at(25, 100, { buyMinPct: 100 }).buyPct).toBe(100)
    expect(at(40, 100, { buyMinPct: 0, sellPersuasionCap: null }).buyPct).toBe(0)
  })
  it('keeps to whole copper without rounding errors', () => {
    expect(chargedFor(100, 110)).toBe(110)
    expect(chargedFor(5, 90)).toBe(5)
    expect(paidFor(1000, 57.1)).toBe(571)
    expect(paidFor(5, 50)).toBe(2)
  })
})
