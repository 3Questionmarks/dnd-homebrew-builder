import { describe, expect, it } from 'vitest'
import { compute, SENSE_KINDS, SPEED_KINDS, type Computed } from '../src/engine/compute'
import type { Part } from '../src/engine/explain'
import { buildRegistry } from '../src/engine/loader'
import type { Character, Feature } from '../src/engine/types'
import { newCharacter } from '../src/state'
import { toolInfo } from '../src/ui/tools'

const reg = buildRegistry()
const make = (over: Partial<Character> = {}): Character => ({
  ...newCharacter(reg.rules.abilities.map((a) => a.id)), level: 5, classId: 'fighter', subclassId: 'champion', speciesId: 'dwarf', backgroundId: 'soldier',
  baseScores: { str: 16, dex: 14, con: 14, int: 8, wis: 12, cha: 10 }, ...over,
})
const homebrew = (effects: Feature['effects'], name = 'House rule'): Feature => ({ name, id: 'x', effects })
const says = (parts: Part[]) => parts.map((p) => `${p.dice ?? p.amount} ${p.label}`)
const STATS = [...reg.rules.abilities.flatMap((a) => [a.id, `score.${a.id}`, `max.${a.id}`, `save.${a.id}`]), ...reg.rules.skills.flatMap((s) => [`skill.${s.id}`, `passive.${s.id}`, `skill.${s.id}.con`]),
  'prof', 'ac', 'hp', 'initiative', 'speed', 'critRange', 'attunementSlots', 'attacksPerAction', ...SPEED_KINDS.map((k) => `speed.${k}`), ...SENSE_KINDS.map((k) => `sense.${k}`)]
/** Every number is its parts added up, with nothing left unexplained. */
const check = (c: Computed) => {
  for (const s of STATS) {
    const parts = c.explain(s)
    expect(parts.reduce((n, p) => n + p.amount, 0), s).toBeCloseTo(c.stat(s))
    expect(parts.filter((p) => p.label === 'Other'), s).toEqual([])
  }
  for (const a of c.attacks) {
    if (a.toHit !== null) expect(a.hitParts.reduce((n, p) => n + p.amount, 0), a.name).toBe(a.toHit)
    expect([...a.hitParts, ...a.damageParts].filter((p) => p.label === 'Other'), a.name).toEqual([])
  }
}

describe('what a number is made of', () => {
  it('adds up for every class, with effects, conditions and changes made by hand', () => {
    for (const classId of Object.keys(reg.classes)) for (const speciesId of Object.keys(reg.species)) for (const level of [1, 5, 9]) {
      check(compute(make({ classId, subclassId: undefined, speciesId, level }), reg))
      check(compute(make({
        classId, subclassId: undefined, speciesId, level, activeEffects: ['raging', 'hasted'], exhaustion: 2,
        profOverride: { 'skill.stealth': 'half', 'skill.arcana': 'expertise', initiative: 'half', 'save.wis': 'expertise' },
        statAdjust: { others: { ac: [{ amount: 1, note: 'Blessing' }], speed: [{ amount: 5, note: '' }], 'skill.stealth': [{ amount: -2, note: '' }] }, override: { 'save.cha': 9 }, baseSet: { speed: 40 }, matchWalk: { 'speed.climb': true } },
        abilityAdjust: { others: { str: [{ amount: 6, note: 'Potion' }] }, override: { int: 19 } },
        inventory: [{ uid: 'a', itemId: 'breastplate', qty: 1, equipped: true }, { uid: 'b', itemId: 'shield', qty: 1, equipped: true }],
      }), reg))
    }
  })

  it('names what adds to a weapon attack and its damage', () => {
    const c = compute(make({
      customFeatures: [homebrew([{ add: { attack: 2 } }], 'Sharp Eye')],
      inventory: [{ uid: 'c', itemId: 'longsword', qty: 1, equipped: true, edits: { bonus: 1, rarity: 'rare', extraDamage: [{ dice: '1d6', type: 'fire' }] } }],
    }), reg)
    const a = c.attacks.find((x) => x.name === 'Longsword')!
    expect(a.toHit).toBe(9)
    expect(says(a.hitParts)).toEqual(['3 Strength', '3 Proficiency', '2 Sharp Eye', '1 Magic weapon'])
    expect(says(a.damageParts)).toEqual(['1d8 Longsword', '3 Strength', '1 Magic weapon', '1d6 Longsword'])
    expect(says(a.altDamageParts!)[0]).toBe('1d10 Longsword')
  })

  it('takes a homebrew formula apart, and says whose it is', () => {
    const c = compute(make({ customFeatures: [homebrew([{ override: { savingThrow: '1 + mod + con + (proficient ? prof : 0)', proficiencyBonus: '1 + level' } }])] }), reg)
    expect(says(c.explain('save.wis'))).toEqual(['1 House rule', '1 Wisdom', '2 Constitution'])
    expect(c.explain('prof')).toMatchObject([{ amount: 6, label: 'Level 5', sub: 'House rule' }])
    check(c)
  })

  it('names the feature an unarmored Armor Class comes from, and how far armor lets Dexterity count', () => {
    expect(says(compute(make({ classId: 'barbarian', subclassId: undefined }), reg).explain('ac'))).toEqual(['10 Unarmored Defense', '2 Dexterity', '2 Constitution'])
    expect(says(compute(make({ inventory: [{ uid: 'a', itemId: 'breastplate', qty: 1, equipped: true }] }), reg).explain('ac'))).toEqual(['14 Breastplate', '2 Dexterity (up to 2)'])
  })

  it('explains numbers in rules text, like a save DC', () => {
    const c = compute(make(), reg)
    expect(says(c.explainF('8 + str + prof'))).toEqual(['8 Base', '3 Strength', '3 Proficiency'])
    expect(says(c.explainF('level >= 9 ? 3 : 2'))).toEqual(['2 Level 5'])
    expect(says(c.explainF('ceil(level / 2)'))).toEqual(['3 Level 5 ÷ 2, rounded up'])
  })

  it('explains tools, and numbers set by hand', () => {
    const char = make({ profOverride: { 'tool.thieves_tools': 'expertise' }, statAdjust: { others: { 'tool.thieves_tools': [{ amount: 1, note: 'Fine picks' }] }, override: { ac: 20 } } }), c = compute(char, reg)
    const t = toolInfo('thieves_tools', char, reg, c)
    expect(says(t.parts)).toEqual(['2 Dexterity', '6 Proficiency', '1 Fine picks'])
    expect(t.bonus).toBe(9)
    expect(says(c.explain('ac'))).toEqual(['20 Set by hand'])
  })
})
