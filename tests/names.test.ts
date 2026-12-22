import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { moreNames, namesFor, randomName } from '../src/engine/names'

const reg = buildRegistry([{ name: 'hb.yaml', text: `
- { kind: species, name: Half-Orc }
- { kind: species, name: Moonfolk }
- { kind: species, name: Gearkin, names: { first: [Cog, 7], last: [Brassworth] } }
- { kind: species, name: Listed, names: [Solo] }
- { kind: species, name: Broken, names: { last: [Only] } }
` }])

describe('random names', () => {
  it('every species in the app has its own, with no repeats', () => {
    for (const s of Object.values(buildRegistry([]).species)) {
      const n = namesFor(s.id, reg)
      expect(s.names, s.name).toEqual(n)
      expect(new Set(n.first).size).toBe(n.first.length)
      expect(new Set(n.last).size).toBe(n.last.length)
      expect(n.first.length * n.last.length).toBeGreaterThan(1000)
    }
  })
  it('uses the names homebrew gives, however they are written', () => {
    expect(namesFor('gearkin', reg)).toEqual({ first: ['Cog', '7'], last: ['Brassworth'] })
    expect(randomName('listed', reg)).toBe('Solo')
    expect(randomName('listed', reg, 'Solo')).toBe('Solo')   // the only one there is
  })
  it('falls back to a species it is named after, then to general names', () => {
    expect(namesFor('half_orc', reg)).toEqual(namesFor('orc', reg))
    expect(namesFor('moonfolk', reg)).toEqual(namesFor(undefined, reg))
    expect(namesFor('broken', reg)).toEqual(namesFor(undefined, reg))
  })
  it('links to the page for the species, or the list of them', () => {
    const page = (name?: string) => moreNames(name ? { name } : undefined).url.replace('https://www.fantasynamegenerators.com/', '')
    for (const s of Object.values(buildRegistry([]).species)) expect(page(s.name)).toBe(`dnd-${s.id}-names.php`)
    expect(page('Half-Orc')).toBe('dnd-half-orc-names.php')
    expect(page('Wood Elf')).toBe('dnd-elf-names.php')
    expect(page('Yuan-Ti Pureblood')).toBe('dnd-yuan-ti-names.php')
    expect(page('Selfborn')).toBe('dungeons-and-dragons.php')
    expect(page()).toBe('dungeons-and-dragons.php')
  })
  it('gives a different name each time', () => {
    let name = ''
    for (let i = 0; i < 200; i++) { const next = randomName('elf', reg, name); expect(next).not.toBe(name); name = next }
  })
})
