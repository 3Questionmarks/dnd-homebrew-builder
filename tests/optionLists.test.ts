import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import type { Character } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = (text = '') => buildRegistry(text ? [{ name: 'hb.yaml', text }] : [])
const make = (r: ReturnType<typeof reg>, more: Partial<Character> = {}): Character => ({ ...newCharacter(r.rules.abilities.map((a) => a.id)), level: 1, classId: 'fighter', backgroundId: 'acolyte', ...more })
const style = (r: ReturnType<typeof reg>, c: Character) => compute(c, r).choices.find((x) => x.key === 'class:fighter/fighting_style/style')!
const opt = (name: string, more = '') => `- kind: option\n  list: Fighting Style\n  name: ${name}\n${more}  features: [{ name: ${name}, effects: [{ add: { hp: 3 } }] }]\n`

describe('lists of options', () => {
  it("the Fighter's fighting styles come from the list, and work as before", () => {
    const r = reg(), c = make(r, { choices: { 'class:fighter/fighting_style/style': ['archery'] } })
    expect(style(r, c).options.map((o) => o.id)).toEqual(['archery', 'defense', 'dueling', 'great_weapon_fighting', 'two_weapon_fighting'])
    expect(r.options.archery.listName).toBe('Fighting Style')
    expect(compute(c, r).effects.some((e) => e.effect.add?.['attack.ranged'] === 2 && e.source === 'Archery')).toBe(true)
  })
  it('homebrew joins the list, and can say who can take it', () => {
    const r = reg(opt('Shield Wall') + opt('Holy Guard', '  for: [paladin]\n') + opt('Old Ways', '  for: [subclass:champion]\n'))
    const ids = (c: Character) => style(r, c).options.map((o) => o.id)
    expect(ids(make(r))).toContain('shield_wall')
    expect(ids(make(r))).not.toContain('holy_guard')
    expect(ids(make(r))).not.toContain('old_ways')
    expect(r.options.holy_guard.for).toEqual(['class:paladin'])
  })
  it('what offers the list can leave some out, or pick as something else', () => {
    const r = reg(opt('Holy Guard', '  for: [paladin]\n  tags: [defensive]\n') + opt('Shield Wall', '  tags: [defensive]\n') + opt('Quick Shot'))
    const pick = (more: object) => compute({ ...make(r), customFeatures: [{ name: 'X', choices: [{ id: 'pick', from: 'options', list: 'fighting_style', ...more }] }] }, r).choices.find((x) => x.key.endsWith('/pick'))!.options.map((o) => o.id)
    expect(pick({ tags: ['defensive'], exclude: ['shield_wall'], as: 'class:paladin' })).toEqual(['holy_guard'])
    expect(pick({ tags: ['defensive'], as: 'class:fighter' })).toEqual(['shield_wall'])
  })
  it("an option taken in one place isn't offered in another, unless it's repeatable", () => {
    const r = reg(), c = make(r, { choices: { 'class:fighter/fighting_style/style': ['archery'] }, customFeatures: [{ name: 'Extra', choices: [{ id: 'more', from: 'options', list: 'fighting_style' }] }] })
    expect(compute(c, r).choices.find((x) => x.key === 'custom/extra/more')!.options.map((o) => o.id)).not.toContain('archery')
  })
  it('a replacement takes its place in the list', () => {
    const r = reg(opt('Better Archery', '  replaces: archery\n'))
    const ids = style(r, make(r)).options.map((o) => o.id)
    expect(ids).toContain('better_archery')
    expect(ids).not.toContain('archery')
  })
  it('Battle Master maneuvers come from their list', () => {
    const r = reg(), c = make(r, { level: 3, subclassId: 'battle_master' })
    expect(compute(c, r).choices.find((x) => x.key.endsWith('/maneuvers'))!.options).toHaveLength(7)
  })
})

describe('a feat taken more than once', () => {
  const brew = (different: boolean) => reg(`- kind: feat\n  name: Trained\n  category: general\n  repeatable: true\n${different ? '  differentChoices: true\n' : ''}  features:\n    - name: Trained\n      choices: [{ id: asi, from: abilities }]\n`)
  const char = (r: ReturnType<typeof reg>) => make(r, {
    customFeatures: [{ name: 'One', choices: [{ id: 'f', from: 'feats', filter: ['trained'] }] }, { name: 'Two', choices: [{ id: 'f', from: 'feats', filter: ['trained'] }] }],
    choices: { 'custom/one/f/0/feat/trained/asi': ['str'] },
  })
  const second = (r: ReturnType<typeof reg>) => compute(char(r), r).choices.find((x) => x.key === 'custom/two/f/0/feat/trained/asi')!.options.map((o) => o.id)
  it('can make the same choice again, unless it asks for different ones each time', () => {
    expect(second(brew(false))).toContain('str')
    expect(second(brew(true))).not.toContain('str')
    expect(second(brew(true))).toContain('dex')
  })
})
