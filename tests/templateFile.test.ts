import { LAYOUTS } from '../src/engine/equipment'
import { describe, expect, it } from 'vitest'
import { allRules } from '../src/engine/campaignRules'
import { homebrewEntries } from '../src/engine/homebrew'
import { buildRegistry, type LocalFile } from '../src/engine/loader'
import { settingsOf } from '../src/engine/settings'
import { readTemplate, templateFile } from '../src/engine/templateFile'
import { addEntries, homebrewUse, makeTemplate, useOf, type RuleTemplate } from '../src/engine/templates'
import type { Character, Registry } from '../src/engine/types'

const files: LocalFile[] = [
  { name: 'gritty.yaml', text: 'kind: rules\noptions:\n  - { id: gritty, name: Gritty wounds, default: false }' },
  { name: 'mix.yaml', text: 'defaults: { book: My book }\n---\nkind: feat\nname: Sure Foot\ndescription: "Steady: always"\n---\nkind: class\nname: Warden\nhitDie: 10\nfeatures:\n  - { level: 1, name: Watch, description: You watch. }' },
]
const plain = buildRegistry(), own = buildRegistry(files)
const st = (s: object, r: Registry = own) => settingsOf({ settings: s, ownRules: true, ownDisplay: true } as unknown as Character, r)
const house = st({ hpMode: 'rolled', options: { gritty: true, encumbrance: 'none', exhaustionRule: 'r2014' }, currencyDefs: [{ id: 'gp', cp: 100 }], currencyLook: { gp: { name: 'Septim', color: '#ffcc00' } }, craftTimes: { rope: 1.5 }, equipLayout: LAYOUTS.homebrew })
const made = makeTemplate('t', 'House', house, allRules(own), own, ['hp'], homebrewEntries(files))
const back = (change: (f: Record<string, never>) => void, reg = plain) => { const f = JSON.parse(templateFile(made)); change(f); return readTemplate(JSON.stringify(f), reg) }
const withId = (t: ReturnType<typeof back>['template']): RuleTemplate => ({ ...t, id: 'n', saved: 1 })

describe('a template as a file', () => {
  it('comes back the same, homebrew and all', () => {
    const { template, left } = back(() => {})
    expect(left).toEqual([])
    expect(template).toMatchObject({ name: 'House', required: ['hp'], rules: made.rules })
    expect(template.homebrew).toEqual(made.homebrew)
    expect(useOf(withId(template), house, own).changes).toEqual([])
  })
  it('every rule the app has now gets through', () => {
    const t = makeTemplate('t', 'All', st({}, plain), allRules(plain), plain)
    expect(readTemplate(templateFile(t), plain)).toMatchObject({ left: [], template: { rules: t.rules } })
  })
  it('its homebrew brings the rules that go with it', () => {
    const t = withId(back(() => {}).template)
    expect(homebrewUse(t, []).map((h) => h.state)).toEqual(['new', 'new', 'new'])
    expect(useOf(t, st({}, plain), plain).missing).toEqual(['Gritty wounds'])
    const after = addEntries([], t.name, t.homebrew!), reg = buildRegistry(after)
    expect(reg.errors).toEqual(plain.errors)
    expect([reg.classes.warden?.name, reg.feats.sure_foot?.book]).toEqual(['Warden', 'My book'])
    expect(useOf(t, st({}, reg), reg)).toMatchObject({ missing: [], changes: expect.arrayContaining(['option.gritty']) })
    expect(homebrewUse(t, after).map((h) => h.state)).toEqual(['same', 'same', 'same'])
  })
  it('never writes over a file, and says when a version differs', () => {
    const mine = [{ name: 'House.yaml', text: 'kind: feat\nname: Sure Foot\ndescription: Mine' }]
    expect(homebrewUse(made, mine).find((h) => h.entry.kind === 'feat')!.state).toBe('differs')
    expect(addEntries(mine, 'House', made.homebrew!).map((f) => f.name)).toEqual(['House.yaml', 'House (2).yaml'])
  })
})

describe('a file from someone else', () => {
  it('that is something else is refused', () => {
    for (const text of ['', 'hello', '[]', '{"name":"Aria"}', JSON.stringify({ format: 'rules-template', version: 1, rules: {}, values: {} })]) expect(() => readTemplate(text, plain)).toThrow()
    expect(() => back((f) => { Object.assign(f, { version: 2 }) })).toThrow('newer version')
  })
  it('leaves out rules whose settings make no sense, and keeps the rest', () => {
    const { template, left } = back((f) => { Object.assign(f.values, { calendar: { months: 'x' }, abilityRoll: { count: 1e9 }, standardArray: null, currencyLook: { gp: { color: 'url(x)' } }, hpRolls: [9], sheetBackground: { img: 'x' } }) })
    expect(left.sort()).toEqual(['Ability score method', 'Calendar', 'Currencies'])
    expect(Object.keys(template.values)).not.toEqual(expect.arrayContaining(['hpRolls'])); expect(template.values).not.toHaveProperty('sheetBackground')
    expect(template.values.hpMode).toBe('rolled')
  })
  it('gives an option its default when the value is not one it can have', () => {
    const t = withId(back((f) => { Object.assign((f.values as { options: object }).options, { encumbrance: 'nonsense', coinWeight: 'yes', big: { a: 1 } }) }).template)
    expect(useOf(t, st({}, plain), plain).next.options).toMatchObject({ encumbrance: 'standard', coinWeight: true })
    expect(t.values.options).not.toHaveProperty('big')
  })
  it('cannot reach into objects through their names', () => {
    const f = templateFile(made).replace('"rules": {', '"rules": { "__proto__": "x", "constructor": "x", "toString": "x",').replace('"options": {', '"options": { "__proto__": true,')
    const t = withId(readTemplate(f, plain).template)
    expect(({} as Record<string, unknown>).x).toBeUndefined()
    expect(Object.hasOwn(t.rules, '__proto__')).toBe(false); expect(Object.hasOwn(t.rules, 'constructor')).toBe(false)
    expect(() => useOf(t, st({}, plain), plain)).not.toThrow()
  })
  it('homebrew goes by its text, not by what the file calls it', () => {
    const { template } = back((f) => { Object.assign(f, { homebrew: [{ key: 'feat:nice', kind: 'feat', name: 'Nice', text: 'kind: rules\nformulas: { proficiencyBonus: "9" }' }] }) })
    expect(template.homebrew).toMatchObject([{ kind: 'rules', name: 'Core rules: formulas' }])
  })
  it('leaves out homebrew that is broken or would stop the app', () => {
    const bad = ['kind: feat', 'kind: feat\nname: [a]', 'not: [closed', 'kind: rules\nabilities: []', 'kind: class\nname: Bad\nhitDie: 8\nfeatures: oops', 'kind: class\nname: Worse\nhitDie: 8\nfeatures:\n  - { level: 1, name: X, effects: 5 }',
      'kind: feat\nname: One\n---\nkind: feat\nname: Two', 'x'.repeat(100_001)].map((text, i) => ({ name: `bad ${i}`, text }))
    const { template, left } = back((f) => { Object.assign(f, { homebrew: [...bad, ...made.homebrew!, 7] }) })
    expect(template.homebrew).toEqual(made.homebrew)
    expect(left).toHaveLength(bad.length + 1)
  })
})
