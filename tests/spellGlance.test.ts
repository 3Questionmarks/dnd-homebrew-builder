import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { rollsAt, spellsOf } from '../src/engine/spells'
import { newCharacter } from '../src/state'
import { buildRegistry } from '../src/engine/loader'
import { glanceOf, oneType } from '../src/ui/spells/show'
import { diceType } from '../src/ui/RichText'

const reg = buildRegistry([])
const at = (id: string) => {
  const c = { ...newCharacter(reg.rules.abilities), settings: { spells: { list: [{ id: 'a', spell: id, ability: 'int' }] } } } as ReturnType<typeof newCharacter>, comp = compute(c, reg)
  const s = spellsOf(c, comp, reg).find((x) => x.key.endsWith('a'))!, rolls = rollsAt(s, s.level, comp, c.level)
  return { list: Object.fromEntries(glanceOf(s, rolls, comp, reg).map((g) => [g.name, [g.text, g.ability?.abbr].filter(Boolean).join(' ')])), type: oneType(rolls) }
}

describe("a spell's numbers on the hotbar", () => {
  it('has its save, damage, range and area', () => {
    const { list, type } = at('fireball')
    expect(list).toMatchObject({ Save: expect.stringMatching(/^DC \d+ DEX$/), Damage: '8d6 fire', Range: '150 ft.' })
    expect(list.Area).toContain('Sphere'); expect(list.Duration).toBeUndefined(); expect(type).toBe('fire')
  })
  it('says how many times it rolls, and how long it lasts', () => {
    expect(at('magic_missile').list.Damage).toMatch(/^3 × 1d4 ?\+ ?1 force$/)
    expect(at('bless').list.Concentration).toMatch(/1 minute/)
    expect(at('ice_knife').type).toBeUndefined()
  })
})
describe('the damage type of dice in a text', () => {
  it('is the word after them, or the only one of the spell', () => {
    expect(diceType('taking ', ' Fire damage on a failed save', 'cold')).toBe('fire')
    expect(diceType('The damage increases by ', ' for each spell slot level above 3.', 'fire')).toBe('fire')
    expect(diceType('regains ', ' Hit Points', 'fire')).toBe('heal')
    expect(diceType('The target regains Hit Points equal to ', ' plus your spellcasting ability modifier.')).toBe('heal')
    expect(diceType('The healing increases by ', ' for each spell slot level above 1.', 'fire')).toBe('heal')
    expect(diceType('It regains ', ' expended charges daily at dawn')).toBeUndefined()
    expect(diceType('You regain Hit Points, and the target takes ', ' damage')).toBeUndefined()
    expect(diceType('The damage increases by ', ' for each', undefined)).toBeUndefined()
  })
})
