import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { newCharacter } from '../src/state'
import { spellsOf } from '../src/engine/spells'
import { givesOf, partsOf } from '../src/engine/brew/mods'

const r = buildRegistry()
const ch = (feature: object, choices: Record<string, string[]> = {}) => ({ ...newCharacter(r.rules.abilities.map((a) => a.id)), level: 5, classId: 'fighter',
  baseScores: { str: 10, dex: 10, con: 10, int: 14, wis: 10, cha: 10 }, customFeatures: [{ id: 'f', name: 'Gift', ...feature }], choices })

describe('spells a feature gives', () => {
  it('a choice of spells filtered by tags, damage type, ritual and a highest level from a formula', () => {
    const comp = compute(ch({ choices: [{ id: 'sp', name: 'Spell', from: 'spells', facets: { type: ['fire'] }, maxLevel: 'int' }] }) as never, r)
    const c = comp.choices.find((x) => x.choice.from === 'spells')!
    expect(c.options.length).toBeGreaterThan(1)
    expect(c.options.every((o) => (r.spells[o.id!].level) <= 2)).toBe(true)
    expect(c.options.some((o) => o.id === 'fire_bolt')).toBe(true)
    const rit = compute(ch({ choices: [{ id: 'sp', name: 'Spell', from: 'spells', facets: { keep: ['ritual'], tag: ['detection'] } }] }) as never, r).choices.find((x) => x.choice.from === 'spells')!
    expect(rit.options.every((o) => r.spells[o.id!].ritual)).toBe(true)
  })
  it('one spell that fits is given; 0 to pick is as many as they like, none given', () => {
    const one = compute(ch({ choices: [{ id: 'sp', name: 'Spell', from: 'spells', filter: ['fire_bolt'] }] }) as never, r)
    expect(one.choices.find((x) => x.choice.from === 'spells')!.selected).toEqual(['fire_bolt'])
    const any = compute(ch({ choices: [{ id: 'sp', name: 'Spell', from: 'spells', choose: 0, level: 0 }] }) as never, r).choices.find((x) => x.choice.from === 'spells')!
    expect(any.choice.unlimited).toBe(true)
    expect(any.selected).toEqual([])
    expect(any.choice.choose).toBe(any.options.length)
  })
  it('casting time, range, free casts from a formula and the level they are cast at', () => {
    const c = ch({ effects: [{ spells: [{ spell: 'fire_bolt', time: '1 bonus action', range: { times: 2 } }, { spell: 'burning_hands', free: { by: 'number', n: 'int + 1', per: 'long' }, castAt: 3 }] }] })
    const comp = compute(c as never, r), mine = spellsOf(c as never, comp, r)
    const bolt = mine.find((x) => x.def.id === 'fire_bolt')!, hands = mine.find((x) => x.def.id === 'burning_hands')!
    expect(bolt.def.range).toBe('240 feet')
    expect(bolt.def.time).toBe('1 bonus action')
    expect(hands.level).toBe(3)
    expect(comp.resources.find((x) => x.spell?.endsWith('burning_hands'))!.max).toBe(3)
  })
  it('the editor reads and writes them back the same', () => {
    const effects = [{ spells: [{ spell: 'fire_bolt', range: { set: 300 } }, { spell: 'light', range: { set: 300 } }, { spell: 'shield', prepared: true }] }]
    const choices = [{ id: 'spell', name: 'Spell', from: 'spells', choose: 0, facets: { tag: ['damage'], type: ['cold'] }, maxLevel: 'max(1, int)', spell: { castAt: 2, noSlot: true } }]
    const g = givesOf(effects as never, choices as never), mods = g.mods
    expect(mods.filter((m) => m.type === 'spell').map((m) => m.ids)).toEqual([['fire_bolt', 'light'], ['shield']])
    const back = partsOf(g)
    expect(back.effects).toEqual(effects)
    expect(back.choices).toEqual(choices)
  })
})
