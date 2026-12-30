import { describe, it, expect } from 'vitest'
import { buildRegistry, slug } from '../src/engine/loader'
import { emptyFeat, featFile, featForm, featOf, featSiteFile, prerequisiteOf } from '../src/engine/brew/feat'
import { modernNeed, requiresCheck, requiresText, type Requires } from '../src/engine/prereq'
import { actionOf, emptyAction, featureOf } from '../src/engine/brew/actions'
import type { Choice, Effect, Feature } from '../src/engine/types'
import { givesOf, partsOf } from '../src/engine/brew/mods'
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
    expect(f.requires).toEqual([{ level: 4, abilities: { of: [{ ability: 'str', min: 13 }] } }])
    expect(featOf(f).prerequisiteCheck).toBe('level >= 4 && score.str >= 13')
    const changed = featOf({ ...f, requires: [{ level: 8, scores: { str: 13 } }] })
    expect([changed.requires, changed.prerequisiteCheck]).toEqual([[{ level: 8, scores: { str: 13 } }], undefined])
    expect(featForm({ name: 'Y', prerequisite: 'Elf', prerequisiteCheck: 'species.elf', features: [{ name: 'Y' }] }, reg).requires).toEqual([{ formula: { check: 'species.elf', text: 'Elf' } }])
  })
  it('levels from and to, a class with its subclass, scores with and or or, spell slots of a level, subspecies', () => {
    const r: Requires = [{ level: 4, levelMax: 10, classes: [{ class: 'fighter', level: 3, subclass: 'champion' }], abilities: { of: [{ ability: 'str', min: 13 }, { ability: 'dex', max: 12 }] } },
      { abilities: { of: [{ ability: 'str', min: 13 }, { ability: 'dex', min: 13 }], any: true }, slots: 3 }, { levelMax: 5, subspecies: ['elf.drow'] }]
    expect(requiresText(r, reg)).toBe('Level 4–10, Champion Fighter 3+, Strength 13+ and Dexterity 12 or lower; or Strength or Dexterity 13+, Spell slots of level 3 or higher; or Level 5 or lower, Drow (Elf)')
    expect(requiresCheck(r, 'x')).toBe('(level.total >= 4 && level.total <= 10 && class.fighter >= 3 && subclass.champion && ((score.str >= 13) && (score.dex <= 12))) || (((score.str >= 13) || (score.dex >= 13)) && (slots.3 + slots.4 + slots.5 + slots.6 + slots.7 + slots.8 + slots.9) >= 1) || (level.total <= 5 && (species.elf.drow))')
    expect(modernNeed({ class: { rogue: 5 }, anyScore: { str: 13, dex: 13 } })).toEqual({ classes: [{ class: 'rogue', level: 5 }], abilities: { of: [{ ability: 'str', min: 13 }, { ability: 'dex', min: 13 }], any: true } })
  })
  it('languages read as speaking them', () => {
    const r = buildRegistry()
    expect(requiresText([{ proficient: { of: ['language.draconic', 'skill.arcana'] } }], r)).toBe('Proficiency with Arcana, Can speak Draconic')
    expect(requiresText([{ proficient: { of: ['language.draconic', 'language.elvish'], count: 1 } }], r)).toBe('Can speak Draconic or Elvish')
    expect(requiresText([{ proficient: { total: { kind: 'language', count: 3 } } }], r)).toBe('Can speak at least 3 languages')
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
      gives: { groups: [], mods: [
        { type: 'chooseScore', sub: '', value: '1', count: 1, from: ['str', 'con'] }, { type: 'bonus', sub: 'ac', value: '1' }, { type: 'uses', sub: 'Iron Hide', value: 'prof', reset: 'long rest' },
        { type: 'resist', sub: 'fire', value: '' }, { type: 'chooseSkill', sub: '', value: '', count: 2, from: [], grant: 'proficiency' }] } } as never
    const feat = featOf(f), r = buildRegistry([{ name: 'iron.yaml', text: featFile(feat) }])
    expect(r.errors).toEqual([])
    expect(r.feats.iron_hide.features[0].choices?.map((c) => c.id)).toEqual(['asi', 'skills'])
    expect(featSiteFile(feat).path).toBe('content/feats/iron_hide.yaml')
    expect(r.feats.iron_hide.features[0].effects).toEqual([{ add: { ac: 1 } }, { resource: { name: 'Iron Hide', max: 'prof', reset: 'long rest' } }, { defense: ['resist.fire'] }])
    // and back: the same rows
    const back = featForm(feat, reg).gives.mods.map((m) => [m.type, m.sub, m.value].join(' '))
    expect(back).toEqual(['bonus ac 1', 'resist fire ', 'chooseScore  1', 'chooseSkill  '])
    // its own uses are the feat's, under Actions
    expect(featForm(feat, reg).act.uses).toEqual({ name: 'Iron Hide', max: 'prof', reset: 'long rest', at: 1 })
  })
  it('options give their own modifiers, and rows of one effect stay one effect', () => {
    const f = { ...emptyFeat(), name: 'Elemental Gift', gives: { mods: [
      { type: 'bonus', sub: 'speed', value: '10', when: '!armored', g: 1 }, { type: 'advantage', sub: 'initiative', value: '', when: '!armored', g: 1 }, { type: 'bonus', sub: 'ac', value: '1', g: 2 },
    ], groups: [{ id: '', name: 'Element', count: 1, rest: {}, options: [
      { name: 'Fire', description: 'Heat.', mods: [{ type: 'resist', sub: 'fire', value: '' }], groups: [], rest: {} },
      { name: 'Cold', description: '', mods: [{ type: 'resist', sub: 'cold', value: '' }, { type: 'chooseLanguage', sub: '', value: '', count: 1, from: [] }], groups: [], rest: {} },
    ] }] } } as never
    const feat = featOf(f), r = buildRegistry([{ name: 'e.yaml', text: featFile(feat) }]), x = r.feats.elemental_gift.features[0]
    expect(r.errors).toEqual([])
    expect(x.effects).toEqual([{ when: '!armored', add: { speed: 10 }, advantage: ['initiative'] }, { add: { ac: 1 } }])
    expect(x.choices).toEqual([{ id: 'element', name: 'Element', options: [
      { name: 'Fire', description: 'Heat.', effects: [{ defense: ['resist.fire'] }] },
      { name: 'Cold', effects: [{ defense: ['resist.cold'] }], choices: [{ id: 'languages', name: 'Languages', from: 'languages' }] },
    ] }])
  })
})

describe('the homebrew editor: actions', () => {
  it('every feature in the app comes back the same as an action', () => {
    const all = [...Object.values(reg.classes), ...Object.values(reg.subclasses), ...Object.values(reg.species), ...Object.values(reg.feats)].flatMap((x) => (x as { features?: Feature[] }).features ?? [])
    expect(all.length).toBeGreaterThan(50)
    for (const ft of all) { const was = JSON.parse(JSON.stringify(ft)); expect(featureOf(actionOf(was)), ft.name).toEqual(was) }
  })
  it('a feat with an action: uses, a save, and something it does to others', () => {
    const f = { ...emptyFeat(), name: 'Dragon Gift', actions: [{ ...emptyAction(), name: 'Breath of Fire', description: 'You exhale fire.',
      uses: { name: '', max: 'prof', reset: 'long rest' }, attack: { def: { name: 'Breath of Fire', damageOnly: true, damage: '2d6', damageType: 'fire', range: '15 ft. cone', notes: 'DC {8 + prof + con} Dexterity saving throw, half damage on a success' } } },
      { ...emptyAction(), name: 'Warm Words', action: 'bonus', target: [{ temp: 'prof', targets: '2' }] }] } as never
    const feat = featOf(f), r = buildRegistry([{ name: 'd.yaml', text: featFile(feat) }])
    expect(r.errors).toEqual([])
    const [, breath, words] = r.feats.dragon_gift.features
    expect(breath).toMatchObject({ name: 'Breath of Fire', action: 'action', effects: [{ resource: { name: 'Breath of Fire', max: 'prof', reset: 'long rest' } }, { attack: { name: 'Breath of Fire', damageOnly: true, damage: '2d6' } }] })
    expect(words).toMatchObject({ action: 'bonus', target: { temp: 'prof', targets: 2 } })
  })
})

describe('the homebrew editor: the modifiers table', () => {
  it("every effect and choice in the app's content comes back the same through it, and only items' own keys are left as YAML", () => {
    const lists: { effects?: Effect[]; choices?: Choice[]; at: string }[] = []
    const walk = (v: unknown, at: string) => {
      if (Array.isArray(v)) v.forEach((x) => walk(x, at))
      else if (v && typeof v === 'object') {
        const o = v as Record<string, unknown>
        if (Array.isArray(o.effects)) lists.push({ effects: o.effects as Effect[], at })
        if (Array.isArray(o.choices)) lists.push({ choices: o.choices as Choice[], at })
        for (const x of Object.values(o)) walk(x, at)
      }
    }
    for (const [kind, rec] of Object.entries({ classes: reg.classes, subclasses: reg.subclasses, species: reg.species, backgrounds: reg.backgrounds, feats: reg.feats, items: reg.items, spells: reg.spells })) for (const [id, d] of Object.entries(rec)) walk(d, `${kind}:${id}`)
    walk(reg.rules.effects, 'rules')
    expect(lists.length).toBeGreaterThan(300)
    const ITEM_ONLY = ['carried', 'needs', 'studied', 'withoutAttunement', 'strengthens']
    for (const l of lists) {
      const was = JSON.parse(JSON.stringify(l.effects ?? l.choices)), g = l.effects ? givesOf(was, []) : givesOf([], was), back = partsOf(g)
      expect(l.effects ? back.effects : back.choices, l.at).toEqual(was)
      for (const m of g.mods.filter((x) => x.type === 'raw')) expect(ITEM_ONLY.some((k) => new RegExp(`^${k}:`, 'm').test(m.value)), `${l.at}: ${m.value}`).toBe(true)
    }
  })
})

describe('the homebrew page', () => {
  it("every kind's starting YAML loads", async () => {
    const { TEMPLATES } = await import('../src/ui/HomebrewTab')
    for (const [kind, text] of Object.entries(TEMPLATES)) expect(buildRegistry([{ name: `${kind}.yaml`, text }]).errors, kind).toEqual([])
  })
})

describe('choices unlocked by level, with actions in their options', () => {
  it('reads and writes the picks, the words and the actions', async () => {
    const { givesOf, partsOf } = await import('../src/engine/brew/mods')
    const c = { id: 'gift', name: 'Gift', description: 'Pick gifts.', short: 'Gifts', levels: [1, 1, 8], levelsBy: 'character' as const, allowDuplicates: true,
      options: [{ name: 'Fire', short: 'Burns', features: [{ name: 'Flame Burst', action: 'action' as const, description: 'Burst.' }] }, { name: 'Ice' }] }
    const g = givesOf([], [c])
    expect(g.groups[0]).toMatchObject({ unlock: [1, 1, 8], unlockBy: 'character', twice: true, description: 'Pick gifts.', short: 'Gifts' })
    expect(g.groups[0].options[0].actions?.[0].name).toBe('Flame Burst')
    const back = partsOf(g).choices[0]
    expect(back).toMatchObject({ levels: [1, 1, 8], levelsBy: 'character', allowDuplicates: true, description: 'Pick gifts.', short: 'Gifts' })
    expect(back.options?.[0]).toMatchObject({ short: 'Burns', features: [{ name: 'Flame Burst', action: 'action' }] })
  })
  it("keeps an option's prerequisite", async () => {
    const { givesOf, partsOf } = await import('../src/engine/brew/mods')
    const c = { id: 'g', options: [{ name: 'Big', prerequisite: 'Fighter 5+', prerequisiteCheck: 'class.fighter >= 5' }, { name: 'Small' }] }
    const g = givesOf([], [c])
    expect(g.groups[0].options[0].pre).toEqual({ text: 'Fighter 5+', check: 'class.fighter >= 5' })
    expect(partsOf(g).choices[0].options?.[0]).toMatchObject({ prerequisite: 'Fighter 5+', prerequisiteCheck: 'class.fighter >= 5' })
  })
  it('the sheet offers the picks reached, and the picked option gives its actions', () => {
    const r = buildRegistry()
    const gifted = { id: 'gifted', name: 'Gifted', choices: [{ id: 'gift', name: 'Gift', levels: [1, 1, 8], levelsBy: 'character',
      options: [{ name: 'Fire', features: [{ name: 'Flame Burst', action: 'action' }] }, { name: 'Ice' }, { name: 'Wind' }] }] }
    const ch = (level: number, picks: string[]) => compute({ ...newCharacter(r.rules.abilities.map((a) => a.id)), level, classId: 'fighter', customFeatures: [gifted],
      choices: { 'custom/gifted/gift': picks } } as never, r)
    const at = (level: number, picks: string[]) => { const c = ch(level, picks); return { c, gift: c.choices.find((x) => x.choice.id === 'gift') } }
    expect(at(1, []).gift?.choice.choose).toBe(2)
    expect(at(8, []).gift?.choice.choose).toBe(3)
    const lv1 = at(1, ['fire', 'ice', 'wind'])
    expect(lv1.gift?.selected).toEqual(['fire', 'ice'])
    expect(lv1.c.features.some((f) => f.feature.name === 'Flame Burst')).toBe(true)
  })
})
