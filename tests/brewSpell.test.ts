import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { damageRows, damageText, emptySpell, spellFile, spellForm, spellOf, withDuration } from '../src/engine/brew/spell'
import { buildRegistry } from '../src/engine/loader'

const dir = 'content/spells'
const all = readdirSync(dir).filter((f) => f.endsWith('.yaml')).flatMap((f) => parse(readFileSync(`${dir}/${f}`, 'utf8')) as Record<string, unknown>[]).filter((s) => s.name)
const sorted = (o: unknown): unknown => Array.isArray(o) ? o.map(sorted) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sorted(v)])) : o

describe('the spell form', () => {
  it('reads damage in parts and writes it back', () => {
    expect(damageRows('5d6 fire + 5d6 radiant')).toEqual([{ dice: '5d6', type: 'fire' }, { dice: '5d6', type: 'radiant' }])
    expect(damageText([{ dice: '1d10', type: 'force' }, { dice: '', type: 'fire' }])).toBe('1d10 force')
  })
  it('keeps every spell the app has as it was', () => {
    const changed = all.filter((s) => JSON.stringify(sorted(spellOf(spellForm(s)))) !== JSON.stringify(sorted(s)))
    expect(changed.map((s) => s.name)).toEqual([])
  })
  it('works out rounds from the duration', () => {
    expect(withDuration({ rounds: 5 }, '10 minutes').rounds).toBe(100)
    expect(withDuration({ rounds: 5 }, 'Until dispelled').rounds).toBeUndefined()
  })
  it('makes a spell the app can load', () => {
    const f = emptySpell()
    f.doc = { ...f.doc, name: 'Frost Lance', level: 2, save: 'con', saved: 'half' }
    f.damage = [{ dice: '4d8', type: 'cold' }]; f.upcast = [{ dice: '1d8', type: 'cold' }]
    const r = buildRegistry([{ name: 'x.yaml', text: spellFile(spellOf(f)) }])
    expect(r.errors).toEqual([])
    expect(r.spells.frost_lance).toMatchObject({ level: 2, damage: '4d8 cold', upcast: '1d8 cold', save: 'con' })
  })
  it('marks a damaging cantrip to grow', () => {
    const f = emptySpell(); f.doc = { ...f.doc, name: 'Zap', level: 0 }; f.damage = [{ dice: '1d10', type: 'lightning' }]; f.upcast = [{ dice: '1d10', type: '' }]
    expect(spellOf(f)).toMatchObject({ cantrip: true, damage: '1d10 lightning' })
    expect(spellOf(f).upcast).toBeUndefined()
  })
})

describe('the spell form, choices and steps', () => {
  it('writes a choice of damage or healing as picks and forms, and reads it back', async () => {
    const { durationOf, withDurationOf } = await import('../src/engine/brew/spell')
    const f = emptySpell()
    f.doc = { ...f.doc, name: 'Twin Touch', level: 1 }
    f.choices = [{ name: 'Harm', damage: [{ dice: '2d6', type: 'slashing' }, { dice: '1d6', type: 'acid' }], heal: '', temp: '' }, { name: 'Mend', damage: [], heal: '2d8', temp: '' }]
    const s = spellOf(f)
    expect(s).toMatchObject({ damage: '2d6 slashing + 1d6 acid', picks: ['harm', 'mend'], pickNames: ['Harm', 'Mend'], forms: { mend: { damage: null, heal: '2d8' } } })
    expect(spellForm(s).choices).toEqual(f.choices)
    const r = buildRegistry([{ name: 'x.yaml', text: spellFile(s) }])
    expect(r.errors).toEqual([])
    expect(durationOf({ duration: '10 minutes' })).toEqual({ kind: 'time', n: 10, unit: 'minute' })
    expect(withDurationOf({}, 'turn')).toMatchObject({ duration: '1 round', untilTurn: true, rounds: 1 })
  })
  it('keeps steps that only change rounds as roundsAt, and the rest as at', () => {
    const f = emptySpell(); f.doc = { ...f.doc, name: 'Grow' }
    f.steps = [{ slot: 5, rounds: 600 }]
    expect(spellOf(f)).toMatchObject({ roundsAt: { 5: 600 } })
    f.steps = [{ slot: 5, rounds: 600 }, { level: 11, damage: '3d8 fire' }]
    expect(spellOf(f).at).toEqual([{ slot: 5, rounds: 600 }, { level: 11, damage: '3d8 fire' }])
  })
})

describe('what a spell is at a level', () => {
  it('takes its steps from a slot level or a character level on, the last reached winning', async () => {
    const { atLevel } = await import('../src/engine/ongoing')
    const d = { id: 'x', name: 'X', level: 1, damage: '1d8 fire', targets: 1, at: [{ slot: 3, targets: 2 }, { slot: 5, targets: 3, damage: '3d8 fire' }, { level: 11, afflicts: [{ conditions: ['blinded'] }] }] } as unknown as import('../src/engine/types').SpellDef
    expect(atLevel(d, 1, 1)).toMatchObject({ targets: 1, damage: '1d8 fire' })
    expect(atLevel(d, 4, 1)).toMatchObject({ targets: 2, damage: '1d8 fire' })
    expect(atLevel(d, 5, 1)).toMatchObject({ targets: 3, damage: '3d8 fire' })
    expect(atLevel(d, 1, 11).afflicts).toEqual([{ conditions: ['blinded'] }])
  })
  it('reads priced components from costs before its words', async () => {
    const { costlyOf } = await import('../src/engine/components')
    expect(costlyOf('a pearl', [{ item: 'gem_diamond', what: 'Diamond', gp: 300, used: true }])).toEqual([{ what: 'Diamond', gp: 300, used: true, item: 'gem_diamond' }])
    expect(costlyOf('a diamond worth 300+ GP, which the spell consumes')).toMatchObject([{ gp: 300, used: true }])
  })
})
