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
