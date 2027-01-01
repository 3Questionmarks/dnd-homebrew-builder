import type { Way } from '../src/engine/brew/abilities'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { readFileSync } from 'fs'
import { bgFile, bgForm, bgOf, emptyBackground } from '../src/engine/brew/background'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { newCharacter } from '../src/state'

const reg = buildRegistry()
const book = (parse(readFileSync('content/backgrounds/backgrounds.yaml', 'utf8')) as Record<string, unknown>[]).filter((d) => !('defaults' in d))

describe('the background form', () => {
  it('reads every background the app has, and writes it back the same', () => {
    expect(book.length).toBeGreaterThan(0)
    for (const d of book) {
      const f = bgForm(d)
      expect(f.actions).toEqual([])
      expect(bgOf(f, reg)).toEqual(d)
    }
  })
  it('reads the parts', () => {
    const f = bgForm(book.find((d) => d.name === 'Soldier')!)
    expect([f.abilities, f.skills, f.tool, f.featWay, f.feats, f.equipment]).toEqual([['str', 'dex', 'con'], ['athletics', 'intimidation'], { kind: 'gaming', name: 'Gaming Set' }, 'one', ['savage_attacker'], [{ items: ['Spear', 'Shortbow', '20 Arrows', 'Gaming Set', "Healer's Kit", 'Quiver', "Traveler's Clothes"], gold: 14 }, { items: [], gold: 50 }]])
  })
  it('makes a new one the app reads and a character can take', () => {
    const f = { ...emptyBackground(), name: 'Smuggler', abilities: ['dex', 'int', 'cha'], skills: ['deception', 'sleight_of_hand'], tool: { one: 'thieves_tools' }, featWay: 'one' as const, feats: ['alert'], equipment: [{ items: ['Dagger', '2 Pouch'], gold: 10 }, { items: [], gold: 50 }] }
    const text = bgFile(bgOf(f, reg)), r = buildRegistry([{ name: 'b.yaml', text }])
    expect(r.errors).toEqual([])
    const bg = r.backgrounds.smuggler
    expect(bg.features.map((x) => x.name)).toEqual(['Ability Scores', 'Skill Proficiencies', 'Tool Proficiency', 'Origin Feat'])
    expect(bg.features[0].description).toBe('**Dexterity, Intelligence, Charisma.** Increase one by 2 and another one by 1, or increase all three by 1. None of these increases can raise a score above 20.')
    expect(bg.features[1].description).toBe('Deception and Sleight of Hand')
    expect(bg.startingEquipment).toEqual([{ label: 'A', items: ['Dagger', '2 Pouch'], gold: 10 }, { label: 'B', gold: 50 }])
    const c = { ...newCharacter(r.rules.abilities.map((a) => a.id)), backgroundId: 'smuggler' }
    const comp = compute(c, r)
    expect(['skill.deception', 'skill.sleight_of_hand', 'tool.thieves_tools'].every((k) => comp.proficiencies.has(k))).toBe(true)
    expect(bgForm(parse(text))).toMatchObject({ abilities: ['dex', 'int', 'cha'], tool: { one: 'thieves_tools' }, featWay: 'one', feats: ['alert'] })
  })
  it('takes its own ability increases, a choice of feats, more modifiers, tags and more equipment options', () => {
    const f = { ...emptyBackground(), name: 'Ash Born', abilityMode: 'own' as const, abilityText: '+1 Constitution',
      abilityWays: [[{ kind: 'fixed', ability: 'con', amount: 1 }]], featWay: 'choice' as const, feats: ['alert', 'savage_attacker'],
      gives: { mods: [{ type: 'resist', sub: 'fire', value: '' }], groups: [] }, tags: ['fire'],
      equipment: [{ items: ['Dagger'], gold: 5 }, { items: ['Mace'], gold: 2 }, { items: [], gold: 30 }] } as never as ReturnType<typeof emptyBackground>
    const doc = bgOf(f, reg), r = buildRegistry([{ name: 'b.yaml', text: bgFile(doc) }])
    expect(r.errors).toEqual([])
    const bg = r.backgrounds.ash_born
    expect(bg.tags).toEqual(['fire'])
    expect(bg.features.find((x) => x.name === 'Origin Feat')?.description).toBe('Choose one: Alert or Savage Attacker.')
    expect(bg.startingEquipment?.map((o) => o.label)).toEqual(['A', 'B', 'C'])
    const comp = compute({ ...newCharacter(r.rules.abilities.map((a) => a.id)), backgroundId: 'ash_born' }, r)
    expect(comp.stat('score.con')).toBe(11)
    expect(bgForm(parse(bgFile(doc)))).toMatchObject({ abilityMode: 'own', abilityText: '+1 Constitution', featWay: 'choice', feats: ['alert', 'savage_attacker'], tags: ['fire'] })
    expect(bgForm(parse(bgFile(doc))).gives.mods.length).toBe(1)
  })
  it('makes its own ability score changes: set, chosen, every other, and ways to choose between', () => {
    const six = reg.rules.abilities.map((a) => a.id)
    const make = (abilityWays: Way[]) => {
      const f = { ...emptyBackground(), name: 'Odd One', abilityMode: 'own' as const, abilityWays }
      const doc = bgOf(f, reg), r = buildRegistry([{ name: 'b.yaml', text: bgFile(doc) }])
      expect(r.errors).toEqual([])
      expect(bgForm(parse(bgFile(doc))).abilityWays).toEqual(abilityWays)
      return { r, ft: r.backgrounds.odd_one.features.find((x) => x.name === 'Ability Scores')! }
    }
    // +2 to one, −1 to another, +1 to every other score
    const a = make([[{ kind: 'pick', count: 1, amount: 2, from: [] }, { kind: 'pick', count: 1, amount: -1, from: [] }, { kind: 'rest', amount: 1 }]])
    expect(a.ft.description).toBe('+2 to one score, −1 to one score, +1 to every other score.')
    const c = compute({ ...newCharacter(six), backgroundId: 'odd_one', choices: { 'bg:odd_one/ability_scores/plus2': ['str'], 'bg:odd_one/ability_scores/minus1': ['int'] } } as never, a.r)
    expect(six.map((x) => c.stat(`score.${x}`))).toEqual([12, 11, 11, 9, 11, 11])
    // the tooltip: one line for the background, with the real change
    expect(c.explain('score.int').filter((p) => p.label === 'Odd One').map((p) => p.amount)).toEqual([-1])
    // Strength +2, Dexterity +1; or two of four by 1
    const b = make([[{ kind: 'fixed', ability: 'str', amount: 2 }, { kind: 'fixed', ability: 'dex', amount: 1 }], [{ kind: 'pick', count: 2, amount: 1, from: ['str', 'dex', 'con', 'wis'] }]])
    expect(b.ft.description).toBe('Choose one: Strength +2, Dexterity +1; or +1 to two of Strength, Dexterity, Constitution or Wisdom.')
    // a set score and one other
    make([[{ kind: 'fixed', ability: 'str', amount: 1 }, { kind: 'pick', count: 1, amount: 1, from: [] }]])
  })
})

describe('every other score, described', () => {
  it('reads as the rest, not as a change to every score', async () => {
    const { describeFeature } = await import('../src/engine/describe')
    const f = { ...emptyBackground(), name: 'Odd Two', abilityMode: 'own' as const,
      abilityWays: [[{ kind: 'fixed', ability: 'str', amount: 2 }, { kind: 'pick', count: 1, amount: -1, from: [] }, { kind: 'rest', amount: 1 }]] as Way[] }
    const r = buildRegistry([{ name: 'b.yaml', text: bgFile(bgOf(f, reg)) }])
    expect(describeFeature(r.backgrounds.odd_two.features.find((x) => x.name === 'Ability Scores')!, r)).toEqual(['+2 Strength score', '+1 to every other score'])
  })
})
