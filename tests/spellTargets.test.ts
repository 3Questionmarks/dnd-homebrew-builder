import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { countOf, healsArea, pickTarget, setOthers, type Targets } from '../src/engine/spellTargets'

const reg = buildRegistry(), none: Targets = { me: false, party: [], others: 0 }
describe('who a spell goes on', () => {
  it('switches when it reaches one creature', () => {
    let t = pickTarget(none, 'me', 1)
    t = pickTarget(t, { party: 'a' }, 1); expect(t).toEqual({ me: false, party: ['a'], others: 0 })
    t = pickTarget(t, 'others', 1); expect(t).toEqual({ me: false, party: [], others: 1 })
    expect(countOf(pickTarget(t, 'others', 1))).toBe(0)
  })
  it('takes no more than it reaches', () => {
    let t = pickTarget(pickTarget(none, 'me', 3), { party: 'a' }, 3)
    t = setOthers(pickTarget(t, 'others', 3), 9, 3); expect(t.others).toBe(1)
    expect(pickTarget(t, { party: 'b' }, 3)).toBe(t)
    expect(pickTarget(t, 'me', 3).me).toBe(false)
  })
  it('knows the group heals from those that heal an area', () => {
    expect(Object.fromEntries(['mass_healing_word', 'mass_cure_wounds', 'prayer_of_healing'].map((x) => [x, reg.spells[x].targets]))).toEqual({ mass_healing_word: 6, mass_cure_wounds: 6, prayer_of_healing: 5 })
    expect(Object.values(reg.spells).filter(healsArea).map((d) => d.id)).toEqual(['conjure_celestial'])
    expect(reg.spells.mass_heal.split).toBe(true)
  })
})
