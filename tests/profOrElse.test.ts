import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { newCharacter } from '../src/state'
import { givesOf, partsOf } from '../src/engine/brew/mods'

const FILE = `
kind: background
id: tester
name: Tester
features:
  - name: Skill Proficiencies
    effects: [{ proficiency: [skill.athletics] }]
  - name: Keen
    effects: [{ proficiencyOrExpertise: [skill.athletics, skill.insight] }]
  - name: Lore
    choices: [{ id: skills, name: Skills, from: skills, filter: [athletics, history], ifHave: another }]
`
const reg = buildRegistry([{ name: 'b.yaml', text: FILE }])
const char = (choices: Record<string, string[]> = {}) => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), backgroundId: 'tester', choices })

describe('proficiency, or something else if they have it', () => {
  it('gives Expertise where they are proficient already, proficiency elsewhere', () => {
    expect(reg.errors).toEqual([])
    const c = compute(char(), reg)
    const has = (k: 'proficiency' | 'expertise', id: string) => c.effects.some((e) => e.effect[k]?.includes(id))
    expect([has('expertise', 'skill.athletics'), has('expertise', 'skill.insight'), has('proficiency', 'skill.insight')]).toEqual([true, false, true])
  })
  it('asks for another in place of one they have, and gives the rest', () => {
    const c = compute(char(), reg), ch = c.choices.find((x) => x.key === 'bg:tester/lore/skills')!
    expect(ch.choice.choose).toBe(2)
    expect(ch.selected).toEqual(['history'])
    expect(ch.options.some((o) => o.id === 'athletics')).toBe(false)
    const d = compute(char({ 'bg:tester/lore/skills': ['history', 'stealth'] }), reg)
    expect(d.effects.some((e) => e.effect.proficiency?.includes('skill.stealth'))).toBe(true)
  })
  it('gives all of them, with no choice, when they have none', () => {
    const r = buildRegistry([{ name: 'b.yaml', text: FILE.replace('effects: [{ proficiency: [skill.athletics] }]', 'description: x').replace('skill.athletics, skill.insight', 'skill.insight') }])
    const c = compute({ ...char(), backgroundId: 'tester' }, r), ch = c.choices.find((x) => x.key === 'bg:tester/lore/skills')!
    expect(ch.selected).toEqual(['athletics', 'history'])
    expect(ch.options.length).toBe(2)
  })
  it('the modifier rows write and read them', () => {
    const g = givesOf([{ proficiencyOrExpertise: ['skill.insight'] }], [{ id: 'skills', name: 'Skills', from: 'skills', filter: ['history'], ifHave: 'another' }])
    expect(g.mods.map((m) => [m.type, m.sub])).toEqual([['proficiencyOrExpertise', 'skill.insight'], ['proficiencyOrAnother', 'skill.history']])
    const p = partsOf(g)
    expect(p).toEqual({ effects: [{ proficiencyOrExpertise: ['skill.insight'] }], choices: [{ id: 'skills', name: 'Skills', from: 'skills', filter: ['history'], ifHave: 'another' }] })
  })
})
