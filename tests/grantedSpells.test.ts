import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { spellsOf } from '../src/engine/spells'
import type { Character, Feature } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry([]), abilities = reg.rules.abilities.map((a) => a.id)
// like Magic Initiate: two Wizard cantrips and a level 1 Wizard spell, once a Long Rest without a slot, with an ability the player picks
const initiate: Feature = {
  name: 'Arcane Initiate',
  choices: [
    { id: 'ability', name: 'Spellcasting ability', from: 'abilities', spellAbility: true, filter: ['int', 'wis', 'cha'] },
    { id: 'cantrips', name: 'Cantrips', from: 'spells', choose: 2, level: 0, lists: ['wizard'] },
    { id: 'spell', name: 'Level 1 spell', from: 'spells', level: 1, lists: ['wizard'], spell: { free: { by: 'number', n: 1, per: 'long' } } },
  ],
  effects: [{ spells: [{ spell: 'light', ability: 'cha' }] }],
}
const make = (choices: Record<string, string[]>): Character => ({ ...newCharacter(abilities), level: 3, classId: 'fighter', baseScores: { str: 10, dex: 10, con: 10, int: 16, wis: 12, cha: 8 }, customFeatures: [initiate], choices })

describe('spells features give', () => {
  it('a choice of spells offers only those of its levels and lists', () => {
    const k = compute(make({}), reg), c = k.choices.find((x) => x.key.endsWith('/cantrips'))!
    expect(c.options.length).toBeGreaterThan(5)
    expect(c.options.every((o) => reg.spells[o.id!].level === 0 && reg.spells[o.id!].classes?.includes('wizard'))).toBe(true)
    expect(k.choices.find((x) => x.key.endsWith('/ability'))!.options.map((o) => o.name)).toEqual(['Intelligence', 'Wisdom', 'Charisma'])
  })
  it('are on the Spells tab without being added, cast with the ability picked, with their free uses', () => {
    const k0 = compute(make({}), reg), key = (s: string) => k0.choices.find((x) => x.key.endsWith(`/${s}`))!.key
    const c = make({ [key('ability')]: ['int'], [key('cantrips')]: ['fire_bolt', 'mage_hand'], [key('spell')]: ['magic_missile'] })
    const k = compute(c, reg), mine = spellsOf(c, k, reg)
    expect(mine.map((s) => s.def.name).sort()).toEqual(['Fire Bolt', 'Light', 'Mage Hand', 'Magic Missile'])
    const mm = mine.find((s) => s.def.name === 'Magic Missile')!
    expect([mm.ability, mm.source, mm.own?.given]).toEqual(['int', 'Arcane Initiate', true])
    // its own ability goes before the one picked
    expect(mine.find((s) => s.def.name === 'Light')!.ability).toBe('cha')
    expect(k.resources.find((r) => r.name.startsWith('Magic Missile'))).toMatchObject({ max: 1, reset: 'long rest' })
    expect(mine.find((s) => s.def.name === 'Fire Bolt')!.dc.total).toBe(8 + 2 + 3)
  })
})

describe('spells in the homebrew editor', () => {
  it('a feature that gives spells, and choices of them, comes back the same through the table', async () => {
    const { givesOf, partsOf } = await import('../src/engine/brew/mods')
    const was = JSON.parse(JSON.stringify(initiate)), g = givesOf(was.effects, was.choices)
    expect(g.mods.map((m) => m.type)).toEqual(['spell', 'chooseSpellAbility', 'chooseSpell', 'chooseSpell'])
    const back = partsOf(g)
    expect(back).toEqual({ effects: was.effects, choices: was.choices })
  })
})

describe('Magic Initiate', () => {
  it('gives the spells chosen from its list, cast with the ability chosen', () => {
    for (const l of ['cleric', 'druid', 'wizard']) expect(reg.feats[`magic_initiate_${l}`]?.category).toBe('origin')
    const c0: Character = { ...make({}), customFeatures: [{ name: 'Origin', choices: [{ id: 'feat', name: 'Feat', from: 'feats', filter: ['magic_initiate_cleric'] }] }] }
    const k0 = compute(c0, reg), key = (s: string) => k0.choices.find((x) => x.key.endsWith(`/${s}`))!.key
    expect(k0.choices.find((x) => x.key.endsWith('/spell'))!.options.every((o) => reg.spells[o.id!].classes?.includes('cleric') && reg.spells[o.id!].level === 1)).toBe(true)
    const c = { ...c0, choices: { [key('ability')]: ['wis'], [key('cantrips')]: ['guidance', 'sacred_flame'], [key('spell')]: ['bless'] } }
    const k = compute(c, reg), mine = spellsOf(c, k, reg)
    expect(mine.map((s) => s.def.name).sort()).toEqual(['Bless', 'Guidance', 'Sacred Flame'])
    expect(mine.every((s) => s.ability === 'wis' && s.source === 'Magic Initiate (Cleric)')).toBe(true)
    expect(k.resources.find((r) => r.name.startsWith('Bless'))).toMatchObject({ max: 1, reset: 'long rest' })
  })
})

describe('Acolyte', () => {
  it('gives Magic Initiate (Cleric), not Tough', () => {
    const c: Character = { ...make({}), customFeatures: [], backgroundId: 'acolyte' }
    const k = compute(c, reg)
    expect(k.choices.find((x) => x.key.startsWith('bg:') && x.choice.from === 'feats')?.selected).toEqual(['magic_initiate_cleric'])
    expect(k.choices.some((x) => x.key.endsWith('/cantrips') && x.choice.lists?.includes('cleric'))).toBe(true)
  })
})
