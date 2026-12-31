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

describe('more ways to give spells', () => {
  it('components, Concentration, and a spell given only from a level', () => {
    const f = () => ch({ effects: [{ spells: [{ spell: 'shield', components: 'none' }, { spell: 'bless', concentration: false, components: 'VS' }, { spell: 'fireball', atLevel: 5 }] }] }, {})
    const mine = (level: number) => { const c = { ...f(), level }; return spellsOf(c as never, compute(c as never, r), r) }
    const at5 = mine(5)
    expect(at5.find((x) => x.def.id === 'shield')!.def.components).toBe('')
    const bless = at5.find((x) => x.def.id === 'bless')!.def
    expect(bless.concentration).toBe(false)
    expect(bless.components).toBe('VS')
    expect(at5.some((x) => x.def.id === 'fireball')).toBe(true)
    expect(mine(4).some((x) => x.def.id === 'fireball')).toBe(false)
  })
  it('a pick that swaps after a Long Rest, or on a new level', async () => {
    const { swapLock, noteSwap } = await import('../src/engine/swap')
    const { markRest } = await import('../src/engine/daily')
    const choice = { id: 'sp', from: 'spells', swap: 'long' } as const
    let c = ch({}) as never as Parameters<typeof swapLock>[0]
    expect(swapLock(c, choice, 'k')).toBe('')
    c = noteSwap(c, choice, 'k', ['a'], ['a', 'b'])
    expect(swapLock(c, choice, 'k')).toBe('')
    c = noteSwap(c, choice, 'k', ['a'], ['b'])
    expect(swapLock(c, choice, 'k')).not.toBe('')
    c = markRest(c, 0)
    expect(swapLock(c, choice, 'k')).toBe('')
    const lv = { ...choice, swap: 'level' as const }
    c = noteSwap(c, lv, 'j', ['a'], [])
    expect(swapLock(c, lv, 'j')).not.toBe('')
    expect(swapLock({ ...c, level: c.level + 1 }, lv, 'j')).toBe('')
  })
  it('the editor keeps them', () => {
    const effects = [{ spells: [{ spell: 'shield', components: 'none', concentration: false, atLevel: 3 }] }]
    const choices = [{ id: 'spell', name: 'Spell', from: 'spells', level: 1, swap: 'level' }]
    const back = partsOf(givesOf(effects as never, choices as never))
    expect(back.effects).toEqual(effects)
    expect(back.choices).toEqual(choices)
  })
})

describe('the ability and class of spells a feature gives', () => {
  const pick = (comp: ReturnType<typeof compute>, kind: string) => comp.choices.find((x) => x.key.endsWith(`/~${kind}`))
  it('their class spellcasting ability; without a class they choose Int, Wis or Cha', () => {
    const wiz = { ...ch({ effects: [{ spells: [{ spell: 'light' }] }] }), classId: 'wizard' }
    const cw = compute(wiz as never, r)
    expect(pick(cw, 'ability')).toBeUndefined()
    expect(cw.granted[0].ability).toBe('int')
    const none = compute(ch({ effects: [{ spells: [{ spell: 'light' }] }] }) as never, r)
    expect(pick(none, 'ability')!.options.map((o) => o.id)).toEqual(['int', 'wis', 'cha'])
    const chosen = compute(ch({ effects: [{ spells: [{ spell: 'light' }] }] }, { 'custom/f/~ability': ['wis'] }) as never, r)
    expect(chosen.granted[0].ability).toBe('wis')
    const any = compute({ ...wiz, customFeatures: [{ id: 'f', name: 'Gift', effects: [{ spells: [{ spell: 'light', ability: 'choose' }] }] }] } as never, r)
    expect(pick(any, 'ability')!.options).toHaveLength(3)
  })
  it('one of their classes, which they pick', () => {
    const c = { ...ch({ effects: [{ spells: [{ spell: 'light', cls: 'choose' }] }] }, { 'custom/f/~class': ['fighter'] }), classId: 'fighter' }
    const comp = compute(c as never, r)
    expect(pick(comp, 'class')).toBeUndefined()
    expect(comp.granted[0].cls).toBe('fighter')
  })
})
