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
    expect([f.abilities, f.skills, f.tool, f.feat, f.gold, f.altGold]).toEqual([['str', 'dex', 'con'], ['athletics', 'intimidation'], { kind: 'gaming', name: 'Gaming Set' }, 'savage_attacker', 14, 50])
  })
  it('makes a new one the app reads and a character can take', () => {
    const f = { ...emptyBackground(), name: 'Smuggler', abilities: ['dex', 'int', 'cha'], skills: ['deception', 'sleight_of_hand'], tool: { one: 'thieves_tools' }, feat: 'lucky', items: ['Dagger', '2 Pouch'], gold: 10 }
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
    expect(bgForm(parse(text))).toMatchObject({ abilities: ['dex', 'int', 'cha'], tool: { one: 'thieves_tools' }, feat: 'lucky' })
  })
})
