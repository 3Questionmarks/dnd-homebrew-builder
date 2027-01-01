import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { readFileSync, readdirSync } from 'fs'
import { emptySpecies, speciesFile, speciesForm, speciesOf } from '../src/engine/brew/species'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { newCharacter } from '../src/state'

const reg = buildRegistry()
const book = readdirSync('content/species').map((f) => parse(readFileSync(`content/species/${f}`, 'utf8')) as Record<string, unknown>)

describe('the species form', () => {
  it('reads every species the app has, and writes it back the same', () => {
    expect(book.length).toBeGreaterThan(3)
    for (const d of book) expect(speciesOf(speciesForm(d), reg)).toEqual(d)
  })
  it('makes a species that works: speeds, senses, a resistance, a language choice, a trait', () => {
    const f = { ...emptySpecies(), name: 'Ashkin', sizes: ['Small', 'Medium'], speed: 35, speeds: { fly: 'speed' }, senses: { darkvision: 60 },
      languagePick: { count: 1, from: [] }, gives: { mods: [{ type: 'resist' as const, sub: 'fire', value: '' }], groups: [] },
      details: [['Lifespan', 'About 90 years']] as [string, string][], first: ['Ember'], last: ['Ashfall'] }
    const doc = speciesOf(f, reg), r = buildRegistry([{ name: 's.yaml', text: speciesFile(doc) }])
    expect(r.errors).toEqual([])
    const sp = r.species.ashkin
    expect([sp.size, sp.speed, sp.speeds, sp.senses, sp.names]).toEqual(['Small or Medium', 35, { fly: 'speed' }, { darkvision: 60 }, { first: ['Ember'], last: ['Ashfall'] }])
    const c = compute({ ...newCharacter(r.rules.abilities.map((a) => a.id)), speciesId: 'ashkin' }, r)
    expect([c.stat('speed'), c.stat('speed.fly'), c.stat('sense.darkvision')]).toEqual([35, 35, 60])
    expect(c.choices.some((x) => x.key.startsWith('species:ashkin') && x.choice.from === 'languages')).toBe(true)
    expect(speciesForm(parse(speciesFile(doc)))).toMatchObject({ sizes: ['Small', 'Medium'], speed: 35, speeds: { fly: 'speed' }, senses: { darkvision: 60 }, languagePick: { count: 1, from: [] } })
  })
})
