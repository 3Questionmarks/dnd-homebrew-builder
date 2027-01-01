import { describe, expect, it } from 'vitest'
import { compute, sizeOf } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { newCharacter } from '../src/state'

const reg = buildRegistry([{ name: 's.yaml', text: 'kind: species\nname: Bigfolk\nsize: Medium or Large\nfeatures: []\n' }])
const char = (speciesId: string, choices: Record<string, string[]> = {}) => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), speciesId, choices })

describe('a species of more than one size', () => {
  it('asks which, on the Build page', () => {
    const c = compute(char('human'), reg).choices.find((x) => x.key === 'species:human/size/size')
    expect(c?.choice.options?.map((o) => o.name)).toEqual(['Medium', 'Small'])
    expect(compute(char('dwarf'), reg).choices.some((x) => x.key.endsWith('/size/size'))).toBe(false)
  })
  it('is the size picked, or the first until one is', () => {
    expect(sizeOf(char('human'), reg)).toBe('Medium')
    expect(sizeOf(char('human', { 'species:human/size/size': ['small'] }), reg)).toBe('Small')
    expect(sizeOf(char('dwarf'), reg)).toBe('Medium')
  })
  it('carries as the size picked', () => {
    expect(compute(char('bigfolk'), reg).stat('carryMult')).toBe(1)
    expect(compute(char('bigfolk', { 'species:bigfolk/size/size': ['large'] }), reg).stat('carryMult')).toBe(2)
  })
})
