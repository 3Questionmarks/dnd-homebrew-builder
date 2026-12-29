import { describe, it, expect } from 'vitest'
import { buildRegistry, slug } from '../src/engine/loader'
import { emptyFeat, featFile, featForm, featOf, featSiteFile, prerequisiteOf } from '../src/engine/brew/feat'

const reg = buildRegistry()
const ab = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id
/** A feat as its file has it: what the loader adds taken away. */
const asWritten = (d: Record<string, unknown>) => { const { source: _s, switchedOff: _o, ...rest } = d; if (rest.id === slug(String(rest.name))) delete rest.id; return rest }

describe('the homebrew editor: feats', () => {
  it('every feat in the app comes back the same through the form', () => {
    for (const d of Object.values(reg.feats)) {
      const was = JSON.parse(JSON.stringify(asWritten(d as never)))
      expect(featOf(featForm(was, ab), ab), d.name).toEqual(was)
    }
  })
  it('builds a prerequisite and its check', () => {
    const f = { ...emptyFeat(), name: 'X', level: 4, abilities: [{ id: 'str', min: 13 }, { id: 'dex', min: 13 }], anyAbility: true, otherPre: 'Spellcasting Feature' }
    expect(prerequisiteOf(f, ab)).toEqual({ text: 'Level 4+, Strength or Dexterity 13+, Spellcasting Feature', check: 'level >= 4 && (score.str >= 13 || score.dex >= 13)' })
    const back = featForm(featOf(f, ab), ab)
    expect([back.level, back.abilities, back.anyAbility, back.otherPre, back.rawPre]).toEqual([4, f.abilities, true, 'Spellcasting Feature', undefined])
  })
  it('keeps a prerequisite it can\'t take apart', () => {
    const f = featForm({ name: 'Y', prerequisite: 'Elf', prerequisiteCheck: 'species.elf', features: [{ name: 'Y' }] }, ab)
    expect(f.rawPre).toEqual({ text: 'Elf', check: 'species.elf' })
  })
  it('what it makes loads, and works on a character', () => {
    const f = { ...emptyFeat(), name: 'Iron Hide', category: 'general', description: 'Tough skin.',
      benefits: [{ kind: 'asi', abilities: ['str', 'con'], amount: 1 }, { kind: 'bonus', stat: 'ac', value: '1' }, { kind: 'uses', name: 'Iron Hide', max: 'prof', reset: 'long rest' },
        { kind: 'defense', as: 'resist', types: ['fire'] }, { kind: 'skills', choose: 2, grant: 'proficiency', filter: [] }] } as never
    const feat = featOf(f, ab), r = buildRegistry([{ name: 'iron.yaml', text: featFile(feat) }])
    expect(r.errors).toEqual([])
    expect(r.feats.iron_hide.features[0].choices?.map((c) => c.id)).toEqual(['asi', 'skills'])
    expect(featSiteFile(feat).path).toBe('content/feats/iron_hide.yaml')
    // choices come after effects once it's saved
    const key = (x: unknown) => JSON.stringify(x)
    expect(featForm(feat, ab).benefits.map(key).sort()).toEqual((f as { benefits: unknown[] }).benefits.map(key).sort())
  })
})

describe('the homebrew page', () => {
  it("every kind's starting YAML loads", async () => {
    const { TEMPLATES } = await import('../src/ui/HomebrewTab')
    for (const [kind, text] of Object.entries(TEMPLATES)) expect(buildRegistry([{ name: `${kind}.yaml`, text }]).errors, kind).toEqual([])
  })
})
