import { describe, expect, it } from 'vitest'
import { DAMAGE_TYPES } from '../src/engine/dice'
import { buildRegistry } from '../src/engine/loader'
import { choicesOf, facetsOf, fits, passes, SPELL_TAGS, tagsOf } from '../src/engine/spellFilter'
import type { SpellDef } from '../src/engine/types'

const reg = buildRegistry([]), all = Object.values(reg.spells).map((def) => ({ def }))
const named = (n: string) => all.find((x) => x.def.name === n)!
const find = (q: string) => all.map((x) => ({ n: x.def.name, f: fits(x, q, reg) })).filter((x) => x.f).sort((a, b) => b.f - a.f).map((x) => x.n)

describe('spells to search by', () => {
  it('all have their own page, link and known tags', () => {
    const conditions = Object.keys(reg.glossary), links = new Set<string>()
    for (const { def: d } of all) {
      expect(Number(d.page), d.name).toBeGreaterThanOrEqual(402)
      expect(d.link, d.name).toMatch(/^https:\/\/www\.dndbeyond\.com\/spells\/\d+-/)
      links.add(d.link!)
      expect(d.tags?.length, d.name).toBeGreaterThan(0)
      for (const t of d.tags!) expect(SPELL_TAGS, d.name).toContain(t)
      for (const c of d.inflicts ?? []) expect(conditions.some((k) => k.toLowerCase().includes(c)), `${d.name} ${c}`).toBe(true)
    }
    expect(links.size).toBe(all.length)
  })
  it('are in the book in order of their names', () => {
    const list = all.map((x) => x.def).sort((a, b) => a.name.replace(/[^a-z]/gi, '').localeCompare(b.name.replace(/[^a-z]/gi, '')))
    const wrong = list.filter((d, i) => i && Number(d.page) < Number(list[i - 1].page)).map((d) => d.name)
    expect(wrong).toEqual([])
  })
})
describe('filtering', () => {
  it('takes any choice of one filter and all of the filters', () => {
    const got = all.filter((x) => passes(x, { level: ['1', '3'], type: ['fire'], save: ['dex'] })).map((x) => x.def.name)
    expect(got).toEqual(expect.arrayContaining(['Burning Hands', 'Fireball']))
    expect(got).not.toContain('Lightning Bolt')
    expect(got).not.toContain('Flame Strike')
    expect(all.filter((x) => passes(x, { level: [] })).length).toBe(all.length)
  })
  it('knows what a spell is under', () => {
    expect(facetsOf(named('Hold Person'))).toMatchObject({ level: ['2'], condition: ['paralyzed'], save: ['wis'], time: ['action'], keep: ['concentration'] })
    expect(facetsOf(named('Ice Knife')).type).toEqual(DAMAGE_TYPES.filter((t) => t === 'cold' || t === 'piercing'))
    expect(facetsOf(named('Lesser Restoration')).condition).toEqual([])
  })
  it('only offers what is in the list, in a sensible order', () => {
    expect(choicesOf(all, 'time')).toEqual(['action', 'bonus', 'reaction', 'minute', 'hour'])
    expect(choicesOf([named('Fireball')], 'type')).toEqual(['fire'])
  })
  it('works out tags for homebrew without any', () => expect(tagsOf({ id: 'x', name: 'X', level: 1, damage: '1d6 fire', heal: '1d4' } as SpellDef)).toEqual(['damage', 'healing']))
})
describe('searching', () => {
  it('puts names first', () => { expect(find('fire')[0]).toMatch(/^Fire/); expect(find('fire')).toContain('Meteor Swarm') })
  it('looks at everything about a spell, with every word somewhere', () => {
    expect(find('3rd level fire')).toContain('Fireball')
    expect(find('charmed')).toContain('Charm Person')
    expect(find('bonus healing')).toContain('Healing Word')
    expect(find('bonus healing')).not.toContain('Cure Wounds')
    expect(find('hunter’s')).toEqual(["Hunter's Mark"])
    expect(find('zzz')).toEqual([])
  })
})
