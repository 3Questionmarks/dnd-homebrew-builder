import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { newCharacter } from '../src/state'
import { abilitiesFor, testFor } from '../src/ui/RollAsked'
import { afterRoll } from '../src/ui/useTestRoll'

const reg = buildRegistry()
const at = (over: object) => { const char = { ...newCharacter(reg.rules.abilities.map((a) => a.id)), baseScores: { str: 18, dex: 10, con: 14, int: 10, wis: 10, cha: 10 }, ...over }; return { char, comp: compute(char, reg) } }
const after = (over: object, key: string) => { const { char, comp } = at(over); return afterRoll(char, comp, testFor(key, char, comp, reg).keys) }

describe('what can change a roll', () => {
  it('offers Tactical Mind on checks, not saves, while Second Wind lasts', () => {
    const f = { classId: 'fighter', level: 5 }
    expect(after(f, 'skill.athletics')).toEqual(['Tactical Mind (+1d10)'])
    expect(after(f, 'check.int')).toEqual(['Tactical Mind (+1d10)'])
    expect(after(f, 'save.str')).toEqual([])
    expect(after({ ...f, level: 1 }, 'skill.athletics')).toEqual([])
    expect(after({ ...f, resourcesUsed: { 'Second Wind': 3 } }, 'skill.athletics')).toEqual([])
  })
  it('lists Heroic and Bardic Inspiration', () => {
    expect(after({ inspiration: true, activeEffects: ['inspired'], inspirationDie: 8 }, 'save.dex')).toEqual(['Heroic Inspiration', 'Bardic Inspiration (+1d8)'])
  })
  it('lets a raging Barbarian use Strength for Stealth, with what Strength checks get', () => {
    const calm = at({ classId: 'barbarian', level: 3 }), { char, comp } = at({ classId: 'barbarian', level: 3, activeEffects: ['raging'] })
    expect(abilitiesFor('skill.stealth', calm.comp)).toEqual(['dex'])
    expect(abilitiesFor('skill.stealth', comp)).toEqual(['dex', 'str'])
    expect(abilitiesFor('save.dex', comp)).toEqual([])
    const own = testFor('skill.stealth', char, comp, reg), str = testFor('skill.stealth', char, comp, reg, 'str')
    expect(str.mod - own.mod).toBe(4)
    expect(comp.rollMods(own.keys).adv).toEqual([])
    expect(comp.rollMods(str.keys).adv.length).toBe(1)
  })
})
