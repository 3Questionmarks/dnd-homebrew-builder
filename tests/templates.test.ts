import { beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { allRules } from '../src/engine/campaignRules'
import { buildRegistry } from '../src/engine/loader'
import { settingsOf } from '../src/engine/settings'
import { applyRequired, applyTemplate, makeTemplate, mergeTemplates, useOf, type RuleTemplate } from '../src/engine/templates'
import type { Character, CharacterSettings, Registry } from '../src/engine/types'
import { Computer } from './support/computer'
import { makeDb, signUp } from './support/db'

const reg = buildRegistry(), every = allRules(reg)
const st = (s: object, r: Registry = reg) => settingsOf({ settings: s, ownRules: true, ownDisplay: true } as unknown as Character, r)
const house = st({ hpMode: 'manual', units: 'metric', xp: 900, options: { coinWeight: false, encumbrance: 'none', exhaustionRule: 'r2014' }, currencyDefs: [{ id: 'gp', cp: 100 }], currencyLook: { gp: { name: 'Septim' } } })


describe('using a template', () => {
  it('brings over every rule and nothing that is not one', () => {
    const t = JSON.parse(JSON.stringify(makeTemplate('t', 'House', house, every, reg))) as RuleTemplate
    const mine = st({ xp: 5, units: 'imperial' }), use = useOf(t, mine, reg)
    expect(use.changes.sort()).toEqual(['currency', 'exhaustion', 'hp', 'option.coinWeight', 'option.encumbrance'].sort())
    const next = applyTemplate(t, mine, use.changes, reg)
    expect(next).toMatchObject({ hpMode: 'manual', xp: 5, units: 'imperial', currencyLook: { gp: { name: 'Septim' } }, options: { coinWeight: false, encumbrance: 'none', exhaustionRule: 'r2014' } })
    expect(useOf(t, next, reg).changes).toEqual([])
  })
  it('changes nothing it was not saved with', () => {
    const t = makeTemplate('t', 'HP', house, ['hp'], reg)
    expect(useOf(t, st({}), reg).changes).toEqual(['hp'])
    expect(applyTemplate(t, st({}), ['hp'], reg).options).toEqual(st({}).options)
  })
  it('a rule left out keeps its value', () => {
    const t = makeTemplate('t', 'House', house, every, reg)
    expect(applyTemplate(t, st({}), ['option.coinWeight'], reg)).toMatchObject({ hpMode: 'fixed', options: { coinWeight: false, encumbrance: 'standard' } })
  })
  it('one from before an option existed gives its default', () => {
    const t = makeTemplate('t', 'Old', house, every, reg)
    delete t.values.options!.encumbrance
    expect(applyTemplate(t, st({ options: { encumbrance: 'none' } }), every, reg).options.encumbrance).toBe('standard')
  })
  it('leaves the rules a campaign sets, and says which', () => {
    const t = makeTemplate('t', 'House', house, every, reg), use = useOf(t, st({}), reg, ['hp'])
    expect(use.changes).not.toContain('hp'); expect(use.locked).toEqual(['Hit point type'])
  })
  it('names rules from homebrew that is not here', () => {
    const own = buildRegistry([{ name: 'a.yaml', text: 'kind: rules\noptions:\n  - { id: gritty, name: Gritty wounds, type: toggle, default: false }' }])
    const t = makeTemplate('t', 'Gritty', st({ options: { gritty: true } }, own), allRules(own), own)
    expect(useOf(t, st({}, own), own).changes).toEqual(['option.gritty'])
    expect(useOf(t, st({}), reg)).toMatchObject({ changes: [], missing: ['Gritty wounds'] })
  })
  it('sets which rules are required only for its own rules', () => {
    const t = makeTemplate('t', 'HP', house, ['hp', 'scores'], reg, ['hp', 'dice'])
    expect(t.required).toEqual(['hp'])
    expect(applyRequired(t, ['scores', 'dice'], ['hp', 'scores'])).toEqual(['dice', 'hp'])
  })
})

describe('templates on two computers', () => {
  const t = (id: string, saved = 1): RuleTemplate => ({ id, name: `${id}${saved}`, saved, rules: {}, values: {} as CharacterSettings })
  const names = (l: RuleTemplate[]) => l.map((x) => x.name).sort()
  it('keeps additions from both, the later change, and deletions', () => {
    expect(names(mergeTemplates([t('a'), t('gone')], [t('a', 2), t('b'), t('gone')], [t('a', 3), t('c')]))).toEqual(['a3', 'b1', 'c1'])
  })
  it('one deleted on one and changed on the other is kept', () => {
    expect(names(mergeTemplates([t('a')], [], [t('a', 2)]))).toEqual(['a2'])
  })
  it('a save from an older version of the app, with no templates, deletes none', () => {
    expect(names(mergeTemplates([t('a')], [t('a')], undefined))).toEqual(['a1'])
  })
})

describe('with a real database', () => {
  let db: PGlite
  beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60000)
  it('follow the player, and so does deleting one', async () => {
    const user = await signUp(db, 'ann', 'long-enough'), a = new Computer(db, user), b = new Computer(db, user)
    const t = makeTemplate('t', 'House', house, every, reg)
    a.acc = { ...a.acc, templates: [t] }
    await a.engine.run(); await b.engine.run()
    expect(b.acc.templates).toMatchObject([{ name: 'House' }])
    expect(useOf(b.acc.templates![0], house, reg).changes).toEqual([])
    b.acc = { ...b.acc, templates: [] }
    await b.engine.run(); await a.engine.run()
    expect(a.acc.templates).toEqual([])
  })
})
