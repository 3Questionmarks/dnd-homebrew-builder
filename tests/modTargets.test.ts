import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { newCharacter } from '../src/state'
import { givesOf, partsOf } from '../src/engine/brew/mods'
import { toolInfo } from '../src/ui/tools'

const r = buildRegistry()
const withFeat = (effects: object[], extra: object = {}) => {
  const ch = { ...newCharacter(r.rules.abilities.map((a) => a.id)), level: 5, classId: 'fighter', customFeatures: [{ id: 'f', name: 'Feat', effects }], ...extra }
  return { ch, c: compute(ch as never, r) }
}

describe('what a modifier can change, and the sheet shows', () => {
  it('actions each turn and attacks per action take bonuses', () => {
    const plain = withFeat([]).c, more = withFeat([{ add: { actionsPerTurn: 1, reactionsPerTurn: 1, attacksPerAction: 1 } }]).c
    const n = (c: typeof plain, k: string) => c.economy.filter((e) => e.kind === k && !e.source).length
    expect(n(more, 'action')).toBe(n(plain, 'action') + 1)
    expect(n(more, 'reaction')).toBe(n(plain, 'reaction') + 1)
    expect(more.attacksPerAction).toBe(plain.attacksPerAction + 1)
  })
  it('spell slots, passives, attunement and rest hours take bonuses', () => {
    const plain = withFeat([]).c, more = withFeat([{ add: { 'slots.1': 2, 'passive.insight': 5, attunementSlots: 1, 'restHours.short': -0.5 } }]).c
    expect(more.resources.find((x) => x.slot === 1)?.max).toBe(2)
    expect(more.stat('passive.insight')).toBe(plain.stat('passive.insight') + 5)
    expect(more.stat('attunementSlots')).toBe(plain.stat('attunementSlots') + 1)
    expect(more.stat('restHours.short')).toBe(plain.stat('restHours.short') - 0.5)
  })
  it('a tool roll takes a bonus, and says where it comes from', () => {
    const { ch, c } = withFeat([{ add: { 'tool.thieves_tools': 2 } }])
    const plain = withFeat([])
    const t = toolInfo('thieves_tools', ch as never, r, c), p = toolInfo('thieves_tools', plain.ch as never, r, plain.c)
    expect(t.bonus).toBe(p.bonus + 2)
    expect(t.parts.some((x) => x.label === 'Feat' && x.amount === 2)).toBe(true)
  })
  it('"Doesn\'t end an effect" is written and read back', () => {
    const effects = [{ keeps: ['hidden'] }]
    expect(partsOf(givesOf(effects as never, [])).effects).toEqual(effects)
  })
})

describe('Set Base and Multiplier', () => {
  it('Set Base replaces the base, and bonuses still add', () => {
    const c = withFeat([{ setBase: { speed: 60 } }, { add: { speed: 10 } }]).c
    expect(c.stat('speed')).toBe(70)
    expect(c.explain('speed').some((p) => p.amount === 60 && p.sub === 'sets the base')).toBe(true)
  })
  it('Multiplier rounds as it says, speeds to 5 ft', () => {
    const sp = (round?: string) => withFeat([{ multiply: { speed: round ? { by: 1.25, round } : 1.25 } }]).c.stat('speed')
    expect(sp()).toBe(35)
    expect(sp('nearest')).toBe(40)
    expect(sp('up')).toBe(40)
    const hp = (round: string) => withFeat([{ multiply: { initiative: { by: 1.5, round } } }, { add: { initiative: 3 } }]).c.stat('initiative')
    expect(hp('down')).toBe(Math.floor(withFeat([{ add: { initiative: 3 } }]).c.stat('initiative') * 1.5))
    expect(hp('up')).toBe(Math.ceil(withFeat([{ add: { initiative: 3 } }]).c.stat('initiative') * 1.5))
  })
  it('counts attuned items for formulas', () => {
    const { c } = withFeat([{ add: { ac: 'attuned' } }])
    expect(c.evalF('attuned')).toBe(0)
    expect(c.evalF('worn')).toBe(0)
  })
})

describe('scaling values', () => {
  const feats = (level: number) => {
    const ch = { ...newCharacter(r.rules.abilities.map((a) => a.id)), level, classId: 'fighter', customFeatures: [
      { id: 'one', name: 'One', scales: [{ name: 'Guard', values: { 1: 1, 5: 2, 11: 3 } }], effects: [{ add: { ac: 'scale.guard' } }] },
      { id: 'two', name: 'Two', scales: [{ name: 'Guard', values: { 1: 10 } }], description: 'Guard {scale.guard}' },
    ] }
    return compute(ch as never, r)
  }
  it('go up at the levels given', () => {
    const base = compute({ ...newCharacter(r.rules.abilities.map((a) => a.id)), level: 1, classId: 'fighter' } as never, r).stat('ac')
    expect(feats(1).stat('ac')).toBe(base + 1)
    expect(feats(4).stat('ac')).toBe(base + 1)
    expect(feats(5).stat('ac')).toBe(base + 2)
    expect(feats(12).stat('ac')).toBe(base + 3)
  })
  it("are each feature's own", () => {
    const c = feats(5), two = c.features.find((f) => f.feature.name === 'Two')!
    expect(c.at(two.key).evalF('scale.guard')).toBe(10)
    const one = c.features.find((f) => f.feature.name === 'One')!
    expect(c.at(one.key).evalF('scale.guard')).toBe(2)
  })
})

describe('Temp HP each…', () => {
  it('gives them at the time it says, from a feature', async () => {
    const { tempAt } = await import('../src/engine/tempGiven')
    const { ch } = withFeat([{ tempHp: { amount: 'level + 1', on: 'short' } }])
    expect(tempAt(ch as never, r, 'short').hp.temp).toBe(6)
    expect(tempAt(ch as never, r, 'long').hp.temp).toBe(0)
  })
  it('as an effect starts', async () => {
    const { tempStarted } = await import('../src/engine/tempGiven')
    const reg = { ...r, rules: { ...r.rules, effects: [...(r.rules.effects ?? []), { id: 'warded', name: 'Warded', effects: [{ tempHp: { amount: 4, on: 'start' } }] }] } }
    const { ch } = withFeat([])
    const on = tempStarted(ch as never, { ...(ch as never as object), activeEffects: ['warded'] } as never, reg as never)
    expect(on.hp.temp).toBe(4)
    expect(tempStarted(on, { ...on }, reg as never).hp.temp).toBe(4)
  })
})

describe('the editor keeps the new modifiers', () => {
  it('reads back what it writes', async () => {
    const { featForm, featOf } = await import('../src/engine/brew/feat')
    const feat = { name: 'Guardian', category: 'general', features: [{ name: 'Guardian', scales: [{ name: 'Guard', values: { 1: 1, 5: 2 } }],
      effects: [{ add: { ac: 'scale.guard + attuned' } }, { multiply: { speed: { by: 1.25, round: 'up' }, hp: 2 } }, { setBase: { speed: 60 } }, { tempHp: { amount: 'prof', on: 'long' } }] }] }
    const f = featForm(structuredClone(feat), r)
    expect(f.gives.mods.map((m) => m.type)).toEqual(['bonus', 'multiply', 'multiply', 'setBase', 'tempHp'])
    expect(featOf(f)).toEqual(feat)
  })
})
