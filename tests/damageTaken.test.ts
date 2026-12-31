import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { damageTaken, defencesOf, reductionFits, type DamageFrom, type DamagePart, type Defence, type LessDamage } from '../src/engine/damageTaken'
import { buildRegistry } from '../src/engine/loader'
import { newCharacter } from '../src/state'

const reg = buildRegistry()
const char = (over: object) => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), ...over })
const has = (d: Record<string, Defence[]>) => (t?: string) => (t && d[t]) || []
const hit: DamageFrom = { from: 'attack' }
const dex = (saved: boolean, half = true): DamageFrom => ({ from: 'save', save: 'dex', saved, half })
const less = (l: Partial<LessDamage>): LessDamage => ({ name: 'x', source: 'x', ...l })
const total = (parts: DamagePart[], src = hit, by: { by: LessDamage; amount?: number }[] = [], d = {}, other = 0) => damageTaken(parts, src, by, has(d), other).total

describe('damage taken', () => {
  it("follows the book's order: reductions, Resistance, then Vulnerability", () => {
    expect(total([{ amount: 28, type: 'fire' }], hit, [], { fire: ['resist', 'vulnerable'] }, 5)).toBe(22)
  })
  it('applies each defence to its own type only', () => {
    expect(damageTaken([{ amount: 9, type: 'fire' }, { amount: 5, type: 'cold' }, { amount: 4 }, { amount: 6, type: 'poison' }], hit, [], has({ fire: ['resist'], poison: ['immune'] })).parts).toEqual([4, 5, 4, 0])
    expect(total([{ amount: 9, type: 'fire', ignore: ['resist'] }], hit, [], { fire: ['resist'] })).toBe(9)
  })
  it('rounds two amounts of one type together', () => {
    expect(total([{ amount: 7, type: 'fire' }, { amount: 7, type: 'fire' }], hit, [], { fire: ['resist'] })).toBe(7)
  })
  it('halves the whole damage on a save, rounding down once', () => {
    const p = [{ amount: 7, type: 'fire' }, { amount: 7, type: 'cold' }]
    expect(total(p, dex(false))).toBe(14)
    expect(total(p, dex(true))).toBe(7)
    expect(total(p, dex(true, false))).toBe(0)
    expect(total([{ amount: 15, type: 'fire' }], dex(true), [], { fire: ['resist'] })).toBe(3)
  })
  it('spends a flat reduction where it helps, and on its own types', () => {
    const p = [{ amount: 10, type: 'fire' }, { amount: 10, type: 'cold' }]
    expect(total(p, hit, [{ by: less({}), amount: 6 }], { fire: ['resist'] })).toBe(9)
    expect(damageTaken(p, hit, [{ by: less({ types: ['cold'] }), amount: 14 }], has({})).parts).toEqual([10, 0])
  })
})

describe('what lowers damage', () => {
  const at = (level: number, over = {}) => compute(char({ classId: 'rogue', level, ...over }), reg)
  const evasion = (c: ReturnType<typeof at>) => c.lessDamage.find((l) => l.name === 'Evasion')
  it('gives Evasion from level 7: none on a success, half on a failure', () => {
    expect(evasion(at(6))).toBeUndefined()
    const by = evasion(at(7))!
    expect(total([{ amount: 15, type: 'fire' }], dex(true), [{ by }])).toBe(0)
    expect(total([{ amount: 15, type: 'fire' }], dex(false), [{ by }])).toBe(7)
    // only Dexterity saves that would take half
    for (const src of [hit, dex(false, false), { ...dex(false), save: 'con' }]) expect(total([{ amount: 15 }], src, [{ by }])).toBe(15)
  })
  it('loses Evasion while Incapacitated', () => {
    expect(evasion(at(7, { conditions: ['stunned'] }))).toBeUndefined()
  })
  it('offers Uncanny Dodge against attacks only', () => {
    const by = at(5).lessDamage.find((l) => l.name === 'Uncanny Dodge')!
    expect(total([{ amount: 15 }], hit, [{ by }])).toBe(7)
    expect(reductionFits(by, dex(false), [])).toBe(false)
  })
  it('reads Rage and hand-set defences, leaving out ones switched off', () => {
    const c = compute(char({ classId: 'barbarian', level: 3, activeEffects: ['raging'], defenses: { add: ['resist.fire'], remove: ['resist.slashing'] } }), reg)
    expect(['piercing', 'fire', 'slashing', undefined].map((t) => defencesOf(c, t))).toEqual([['resist'], ['resist'], [], []])
  })
})

describe('magical and non-magical damage', () => {
  const comp = (keys: string[]) => ({ defenses: keys.map((key) => ({ key, sources: ['x'], manual: false, suppressed: false })) })
  it('a resistance to all non-magical damage', () => {
    const c = comp(['resist.all.nonmagical'])
    expect(defencesOf(c, 'slashing')).toEqual(['resist'])
    expect(defencesOf(c, 'fire', true)).toEqual([])
    expect(defencesOf(c)).toEqual([])
  })
  it('one type, only when magical, and all damage', () => {
    expect(defencesOf(comp(['immune.fire.magical']), 'fire', true)).toEqual(['immune'])
    expect(defencesOf(comp(['immune.fire.magical']), 'fire')).toEqual([])
    expect(defencesOf(comp(['resist.all']), 'psychic', true)).toEqual(['resist'])
  })
  it('halves the non-magical part only', () => {
    const c = comp(['resist.all.nonmagical'])
    const r = damageTaken([{ amount: 10, type: 'slashing' }, { amount: 10, type: 'fire', magical: true }], { from: 'attack' }, [], (t, m) => defencesOf(c, t, m))
    expect(r.parts).toEqual([5, 10])
  })
  it('less damage taken can be only for one or the other', () => {
    const l = { name: 'Ward', source: 'x', reduce: '3', magic: 'magical' } as LessDamage
    expect(reductionFits(l, { from: 'attack' }, [{ amount: 5, type: 'fire' }])).toBe(false)
    expect(reductionFits(l, { from: 'attack' }, [{ amount: 5, type: 'fire', magical: true }])).toBe(true)
  })
  it('the editor writes a non-magical resistance', async () => {
    const { partsOf, givesOf } = await import('../src/engine/brew/mods')
    const g = givesOf([{ defense: ['resist.all.nonmagical'] }] as never, [])
    expect(g.mods[0].sub).toBe('all.nonmagical')
    expect(partsOf(g).effects).toEqual([{ defense: ['resist.all.nonmagical'] }])
  })
})
