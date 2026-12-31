import { describe, expect, it } from 'vitest'
import { actionOf, featureOf } from '../src/engine/brew/actions'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { newCharacter } from '../src/state'

const r = buildRegistry()
const atk = (a: object) => compute({ ...newCharacter(r.rules.abilities.map((x) => x.id)), level: 5, baseScores: { str: 16, dex: 10, con: 14, int: 10, wis: 10, cha: 10 },
  customFeatures: [{ id: 'f', name: 'Gift', effects: [{ attack: { name: 'Blast', damage: '1d6', damageType: 'fire', addAbilityToDamage: false, ...a } }] }] } as never, r).attacks.find((x) => x.name === 'Blast')!

describe('attacks with more damage', () => {
  it('adds damage of other types', () => {
    const a = atk({ more: [{ damage: '1d8', damageType: 'cold' }] })
    expect(a.damage).toBe('1d6 fire + 1d8 cold')
    expect(a.damageChoices).toBeUndefined()
  })
  it('or offers a choice, each with what goes with it', () => {
    const a = atk({ more: [{ damage: '1d8', damageType: 'cold' }, { damage: '2d6', damageType: 'acid', or: true }, { damage: '1d4', damageType: 'poison' }] })
    expect(a.damageChoices?.map((c) => c.damage)).toEqual(['1d6 fire + 1d8 cold', '2d6 acid + 1d4 poison'])
    expect(a.damage).toBe('1d6 fire + 1d8 cold')
    expect(a.notes).toContain('or 2d6 acid + 1d4 poison')
  })
})

describe('a saving throw after a hit', () => {
  it('has its DC, and what failing gives', () => {
    const a = atk({ after: { save: { ability: 'con' }, conditions: ['poisoned'], applies: 'dodging' } })
    expect(a.after).toEqual({ dc: 8 + 3 + 2, ability: 'con', conditions: ['condition:poisoned'], effect: 'dodging' })
    expect(a.notes).toMatch(/on a hit: DC 13 Constitution saving throw, failed: Poisoned and /)
  })
  it('hits automatically and gives a condition', () => {
    const a = atk({ damageOnly: true, conditions: ['prone'] })
    expect([a.toHit, a.conditions]).toEqual([null, ['condition:prone']])
  })
  it('the form keeps them', () => {
    const attack = { name: 'Blast', damage: '1d6', damageType: 'fire', more: [{ damage: '1d8', damageType: 'cold', or: true }], after: { save: { ability: 'con' }, conditions: ['poisoned'] } }
    expect(featureOf(actionOf({ name: 'Blast', action: 'action', attack } as never)).attack).toEqual(attack)
  })
})
