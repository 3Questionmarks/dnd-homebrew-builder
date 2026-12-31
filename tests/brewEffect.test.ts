import { afterEach, describe, expect, it } from 'vitest'
import { effectDef } from '../src/engine/effects'
import { setDayHours, setYear } from '../src/engine/timed'
import { parse } from 'yaml'
import { effectDoc, effectFile, effectForm, emptyEffect } from '../src/engine/brew/effect'
import { autoNeeds } from '../src/engine/brew/needs'
import { homebrewEntries } from '../src/engine/homebrew'
import { buildRegistry } from '../src/engine/loader'

const stone = () => ({ ...emptyEffect(), name: 'Stoneskin', icon: 'shield', description: 'Hard as rock.', duration: 10, conditions: ['restrained'],
  gives: { mods: [], groups: [] } })
const file = () => ({ name: 'effect-stoneskin.yaml', text: effectFile(stone()) })
const feat = (extra: string) => ({ name: 'f.yaml', text: `- kind: feat\n  name: Stone Form\n  category: general\n${extra}  features: []\n` })

describe('an effect of your own', () => {
  it('is a rules file with the one effect, and reads back the same', () => {
    const d = effectDoc(stone())
    expect(d).toMatchObject({ kind: 'rules', effects: [{ id: 'stoneskin', name: 'Stoneskin', icon: 'shield', duration: 10, conditions: ['restrained'] }] })
    expect(effectDoc(effectForm(parse(effectFile(stone()))))).toEqual(d)
    expect(effectDoc({ ...effectForm(d), name: 'Ironskin' }).effects).toMatchObject([{ id: 'stoneskin', name: 'Ironskin' }])
  })
  it('is in the effects list, and named after itself in My homebrew', () => {
    const r = buildRegistry([file()])
    expect(r.errors).toEqual([])
    expect(r.rules.effects?.find((e) => e.id === 'stoneskin')).toMatchObject({ name: 'Stoneskin', duration: 10 })
    expect(homebrewEntries([file()])).toMatchObject([{ name: 'Stoneskin', key: 'rules:effect-stoneskin' }])
  })
})

describe('what homebrew needs, worked out', () => {
  it('needs the homebrew effect and spell it uses', () => {
    const files = [file(), { name: 's.yaml', text: '- kind: spell\n  name: Frost Ray\n  level: 1\n  description: Cold.\n' }]
    const r = buildRegistry(files), doc = { features: [{ applies: 'stoneskin', grants: [{ spell: 'frost_ray' }, { spell: 'fire_bolt' }] }] }
    expect(autoNeeds(doc, r, homebrewEntries(files))).toEqual({ homebrew: ['rules:effect-stoneskin', 'spell:frost_ray'], books: [] })
  })
  it('needs a book that can be switched off, not one that is always on', () => {
    const r = buildRegistry(), reg = { ...r, spells: { ...r.spells, card_trick: { ...r.spells.fire_bolt, id: 'card_trick', book: 'The Book of Many Things' } } }
    const doc = { features: [{ grants: [{ spell: 'fire_bolt' }, { spell: 'card_trick' }] }] }
    expect(r.spells.fire_bolt.book).toBe("Player's Handbook (2024)")
    expect(autoNeeds(doc, reg, [])).toEqual({ homebrew: [], books: ['The Book of Many Things'] })
  })
  it('a needed homebrew effect keeps it on while it is there', () => {
    expect(buildRegistry([file(), feat('  needsHomebrew: [rules:effect-stoneskin]\n')]).feats.stone_form.switchedOff).toBeUndefined()
    expect(buildRegistry([feat('  needsHomebrew: [rules:effect-stoneskin]\n')]).feats.stone_form.switchedOff).toBe(true)
  })
  it('a needed book switched off switches it off', () => {
    const f = feat('  needsBooks: [The Book of Many Things]\n')
    expect(buildRegistry([f]).feats.stone_form.switchedOff).toBeUndefined()
    expect(buildRegistry([f], ['@The Book of Many Things/*']).feats.stone_form).toMatchObject({ switchedOff: true, unmet: ['book:The Book of Many Things'] })
  })
})

describe('effects that last days, months or years', () => {
  const cursed = (lasts: string) => ({ name: 'c.yaml', text: `kind: rules\neffects:\n  - id: cursed_long\n    name: Cursed\n    lasts: ${lasts}\n` })
  afterEach(() => { setDayHours(24); setYear(365, 12) })
  it('last that long in rounds by the calendar in use, outlasting rests', () => {
    const r = buildRegistry([cursed('{ n: 3, per: day }')])
    expect(effectDef(r, 'cursed_long')).toMatchObject({ duration: 3 * 14400, rest: 'outlasts' })
    setDayHours(30)
    expect(effectDef(r, 'cursed_long')?.duration).toBe(3 * 18000)
    setYear(360, 12)
    expect(effectDef(buildRegistry([cursed('{ n: 1, per: month }')]), 'cursed_long')?.duration).toBe(30 * 18000)
    expect(effectDef(buildRegistry([cursed('{ n: 2, per: year }')]), 'cursed_long')?.duration).toBe(2 * 360 * 18000)
  })
  it('until dispelled or permanent has no end of its own', () => {
    const d = effectDef(buildRegistry([cursed('{ per: permanent }')]), 'cursed_long')
    expect([d?.duration, d?.rest]).toEqual([undefined, undefined])
  })
  it('the form keeps it', () => {
    const f = { ...stone(), duration: undefined, lasts: { n: 2, per: 'month' as const } }
    expect(effectForm(effectDoc(f)).lasts).toEqual({ n: 2, per: 'month' })
    expect(effectDoc(f).effects).toMatchObject([{ lasts: { n: 2, per: 'month' } }])
  })
})
