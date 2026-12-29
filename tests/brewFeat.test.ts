import { describe, it, expect } from 'vitest'
import { buildRegistry, slug } from '../src/engine/loader'
import { emptyFeat, featFile, featForm, featOf, featSiteFile, prerequisiteOf } from '../src/engine/brew/feat'
import { requiresCheck, requiresText } from '../src/engine/prereq'
import { compute } from '../src/engine/compute'
import { newCharacter } from '../src/state'

const reg = buildRegistry()
const ab = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id
/** A feat as its file has it: what the loader adds taken away. */
const asWritten = (d: Record<string, unknown>) => { const { source: _s, switchedOff: _o, ...rest } = d; if (rest.id === slug(String(rest.name))) delete rest.id; return rest }

describe('the homebrew editor: feats', () => {
  it('every feat in the app comes back the same through the form', () => {
    for (const d of Object.values(reg.feats)) {
      const was = JSON.parse(JSON.stringify(asWritten(d as never)))
      expect(featOf(featForm(was, reg)), d.name).toEqual(was)
    }
  })
  it('builds a prerequisite and its check from ways', () => {
    const r = [{ level: 4, scores: { str: 13 }, class: { fighter: 1 } }, { class: { rogue: 5 } }, { anyScore: { str: 13, dex: 13 }, note: 'Can see' }]
    expect(requiresText(r, reg)).toBe('Level 4+, Fighter, Strength 13+; or Rogue 5+; or Strength or Dexterity 13+, Can see')
    expect(requiresCheck(r, 'x')).toBe('(level.total >= 4 && class.fighter >= 1 && score.str >= 13) || (class.rogue >= 5) || ((score.str >= 13 || score.dex >= 13))')
    expect(requiresCheck([{ proficient: { of: ['skill.arcana', 'skill.history'], count: 1 } }, { expertise: { total: { kind: 'skill', count: 2 } } }], 'x')).toBe('((has.skill.arcana + has.skill.history) >= 1) || (experts.skill >= 2)')
  })
  it("reads a feat's written prerequisite into parts, and keeps it as it was while they're the same", () => {
    const f = featForm({ name: 'GWM', prerequisite: 'Level 4+, Strength 13+', prerequisiteCheck: 'level >= 4 && score.str >= 13', features: [{ name: 'GWM' }] }, reg)
    expect(f.requires).toEqual([{ level: 4, scores: { str: 13 } }])
    expect(featOf(f).prerequisiteCheck).toBe('level >= 4 && score.str >= 13')
    const changed = featOf({ ...f, requires: [{ level: 8, scores: { str: 13 } }] })
    expect([changed.requires, changed.prerequisiteCheck]).toEqual([[{ level: 8, scores: { str: 13 } }], undefined])
    expect(featForm({ name: 'Y', prerequisite: 'Elf', prerequisiteCheck: 'species.elf', features: [{ name: 'Y' }] }, reg).requires).toEqual([{ formula: { check: 'species.elf', text: 'Elf' } }])
  })
  it('the check works on a character', () => {
    const feat = featOf({ ...emptyFeat(), name: 'Picky', requires: [{ proficient: { total: { kind: 'skill', count: 2 } }, dm: true }] })
    const r = buildRegistry([{ name: 'p.yaml', text: featFile(feat) }]), ft = r.feats.picky
    expect(ft.prerequisite).toBe("Proficiency with at least 2 skills, Your DM's permission")
    const c = { ...newCharacter(r.rules.abilities.map((a) => a.id)), classId: 'fighter', level: 1, choices: {} } as never
    const k = compute(c, r)
    expect([k.evalF(ft.prerequisiteCheck!), k.evalF(ft.prerequisiteDm!) > 0]).toEqual([0, k.stat('profs.skill') >= 2])
    const allowed = compute({ ...(c as object), settings: { dmAllows: ['picky'] } } as never, r)
    expect(allowed.evalF('dm.picky')).toBe(1)
  })
  it('what it makes loads, and works on a character', () => {
    const f = { ...emptyFeat(), name: 'Iron Hide', category: 'general', description: 'Tough skin.',
      benefits: [{ kind: 'asi', abilities: ['str', 'con'], amount: 1 }, { kind: 'bonus', stat: 'ac', value: '1' }, { kind: 'uses', name: 'Iron Hide', max: 'prof', reset: 'long rest' },
        { kind: 'defense', as: 'resist', types: ['fire'] }, { kind: 'skills', choose: 2, grant: 'proficiency', filter: [] }] } as never
    const feat = featOf(f), r = buildRegistry([{ name: 'iron.yaml', text: featFile(feat) }])
    expect(r.errors).toEqual([])
    expect(r.feats.iron_hide.features[0].choices?.map((c) => c.id)).toEqual(['asi', 'skills'])
    expect(featSiteFile(feat).path).toBe('content/feats/iron_hide.yaml')
    // choices come after effects once it's saved
    const key = (x: unknown) => JSON.stringify(x)
    expect(featForm(feat, reg).benefits.map(key).sort()).toEqual((f as { benefits: unknown[] }).benefits.map(key).sort())
  })
})

describe('the homebrew page', () => {
  it("every kind's starting YAML loads", async () => {
    const { TEMPLATES } = await import('../src/ui/HomebrewTab')
    for (const [kind, text] of Object.entries(TEMPLATES)) expect(buildRegistry([{ name: `${kind}.yaml`, text }]).errors, kind).toEqual([])
  })
})
