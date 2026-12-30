import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { newCharacter } from '../src/state'
import { d20, rollStrict as rollDice } from '../src/engine/dice'
import { whenFormula, whenParts } from '../src/engine/brew/when'
import { effectOptions } from '../src/engine/effectList'

const r = buildRegistry()
const ch = (effects: object[], extra: object = {}) => ({ ...newCharacter(r.rules.abilities.map((a) => a.id)), level: 5, classId: 'rogue' in r.classes ? 'rogue' : 'fighter',
  baseScores: { str: 10, dex: 14, con: 14, int: 10, wis: 10, cha: 10 }, customFeatures: [{ id: 'f', name: 'Feat', effects }], ...extra })
const shield = { inventory: [{ uid: 's', itemId: 'shield', qty: 1, equipped: true }] }

describe('Set base on Armor Class', () => {
  const tough = { setBase: { ac: '10 + dex + con' }, when: '!armored' }
  it('keeps the shield, and is used only when better', () => {
    expect(compute(ch([tough]) as never, r).stat('ac')).toBe(14)
    const c = compute(ch([tough], shield) as never, r)
    expect(c.stat('ac')).toBe(16)
    expect(c.explain('ac').map((p) => p.amount)).toEqual([14, 2])
    expect(compute(ch([{ setBase: { ac: 5 } }]) as never, r).stat('ac')).toBe(12)
  })
})

describe('Minimum roll and Re-roll', () => {
  it('go on the rolls they name, with proficiency where it says', () => {
    const c = compute(ch([{ d20Min: { 'save.proficient': 10 } }, { reroll: { d20: 1 } }], { classId: 'fighter' }) as never, r)
    const con = c.rollMods(['d20', 'save', 'save.con']), dex = c.rollMods(['d20', 'save', 'save.dex'])
    expect(con.min?.n).toBe(10)
    expect(dex.min).toBeUndefined()
    expect(dex.reroll?.n).toBe(1)
  })
  it('roll as the dice say', () => {
    expect(d20(3, 'normal', { min: 10 })).toBe('[treat 9 or below as 10 on d20] + 3')
    expect(d20(0, 'advantage', { reroll: 1 })).toBe('[highest 1 of [reroll 1 or below on 2d20]]')
    for (let i = 0; i < 200; i++) { const x = rollDice('[treat 9 or below as 10 on d20]'); expect(x.total).toBeGreaterThanOrEqual(10); expect(x.natural).toBe(x.total) }
    for (let i = 0; i < 100; i++) expect(rollDice('[treat 9 or below as 10 on [highest 1 of [reroll 1 or below on 2d20]]]').total).toBeGreaterThanOrEqual(10)
  })
  it('weapon attacks with proficiency say so', () => {
    const c = compute(ch([], { inventory: [{ uid: 'a', itemId: 'longsword', qty: 1, equipped: true }] }) as never, r)
    expect(c.attacks.find((a) => a.name === 'Longsword')!.keys).toContain('attack.proficient')
  })
})

describe('every effect', () => {
  it('spells are named in Only while and come back', () => {
    const o = effectOptions(r)
    expect(o.some((e) => e.id === 'spell:bless' || e.name === 'Bless')).toBe(true)
    const bless = o.find((e) => e.name === 'Bless')!
    const f = whenFormula([{ k: 'effect', id: bless.id }])!
    expect(whenParts(f)).toEqual([{ k: 'effect', id: bless.id }])
  })
  it('a spell effect that is on counts', () => {
    const c = compute(ch([{ add: { ac: 1 }, when: 'effect.spell.shield_of_faith' }], { activeEffects: ['spell:shield_of_faith@1'] }) as never, r)
    const off = compute(ch([{ add: { ac: 1 }, when: 'effect.spell.shield_of_faith' }]) as never, r)
    expect(c.stat('ac') - off.stat('ac')).toBeGreaterThanOrEqual(1)
  })
})

describe('the editor', () => {
  it('Temp HP and the new rolls read back', async () => {
    const { featForm, featOf } = await import('../src/engine/brew/feat')
    const feat = { name: 'X', category: 'general', features: [{ name: 'X', effects: [{ tempHp: { amount: 'prof', on: 'short' } }, { d20Min: { 'check.proficient': 10 }, reroll: { d20: 1 } }, { add: { gradedLightAt: 20 } }, { keeps: ['spell:bless'] }] }] }
    expect(featOf(featForm(structuredClone(feat), r))).toEqual(feat)
  })
})

describe('all skills', () => {
  it('a roll modifier on every skill goes on skill rolls, not other checks', async () => {
    const { K } = await import('../src/ui/rolls')
    const c = compute(ch([{ advantage: ['skills'] }]) as never, r)
    expect(c.rollMods(K.skill('stealth', 'dex')).adv.length).toBe(1)
    expect(c.rollMods(K.check('dex')).adv.length).toBe(0)
  })
})

describe('extra damage dice on weapons', () => {
  it('go on every weapon, a kind, or one weapon, and not on Unarmed Strikes', () => {
    const inv = { inventory: [{ uid: 'a', itemId: 'greatsword', qty: 1, equipped: true }] }
    const of = (to: string) => compute(ch([{ dice: { to, dice: '1d4' } }], inv) as never, r).attacks
    expect(of('damage.weapon').find((a) => a.name === 'Greatsword')!.damage).toContain('1d4')
    expect(of('damage.weapon').find((a) => a.name === 'Unarmed Strike')?.damage ?? '').not.toContain('1d4')
    expect(of('damage.martial').find((a) => a.name === 'Greatsword')!.damage).toContain('1d4')
    expect(of('damage.greatsword').find((a) => a.name === 'Greatsword')!.damage).toContain('1d4')
  })
})
describe('extra damage dice on every attack', () => {
  it('include Unarmed Strikes', () => {
    const a = compute(ch([{ dice: { to: 'damage', dice: '1d4' } }]) as never, r).attacks.find((x) => x.name === 'Unarmed Strike')!
    expect(a.damage).toContain('1d4')
  })
})

describe('Minimum roll and Re-roll on damage dice', () => {
  const inv = { inventory: [{ uid: 'a', itemId: 'greatsword', qty: 1, equipped: true }] }
  it('by damage type', () => {
    const c = compute(ch([{ d20Min: { 'damage.fire': 3 } }]) as never, r)
    expect(c.damageDice('2d6 fire + 1d8 + 3 slashing', [])).toBe('[treat 2 or below as 3 on 2d6] fire + 1d8 + 3 slashing')
    expect(c.damageDice('1d10', [], 'fire')).toBe('[treat 2 or below as 3 on 1d10]')
    expect(c.damageDice('1d10', [], 'cold')).toBe('1d10')
  })
  it('by what it is the damage of', () => {
    const c = compute(ch([{ reroll: { 'damage.spell.0': 1 } }, { reroll: { 'damage.greatsword': 2 } }], inv) as never, r)
    expect(c.damageDice('2d10 fire', ['damage.spell', 'damage.spell.0'])).toBe('[reroll 1 or below on 2d10] fire')
    expect(c.damageDice('3d6 fire', ['damage.spell', 'damage.spell.1'])).toBe('3d6 fire')
    const g = c.attacks.find((a) => a.name === 'Greatsword')!
    expect(c.damageDice(g.damage, g.damageKeys!, 'slashing')).toContain('[reroll 2 or below on 2d6]')
    for (let i = 0; i < 100; i++) expect(rollDice(compute(ch([{ d20Min: { 'damage.fire': 3 } }]) as never, r).damageDice('4d6 fire', [])).total).toBeGreaterThanOrEqual(12)
  })
})

describe('keys of some spell levels', () => {
  it('are one row in the editor and each level in the file', async () => {
    const { featForm, featOf } = await import('../src/engine/brew/feat')
    const feat = { name: 'X', category: 'general', features: [{ name: 'X', effects: [{ add: { 'slots.1': 1, 'slots.2': 1, 'slots.3': 1, 'slots.5': 2 } }, { reroll: { 'damage.spell.0': 1, 'damage.spell.1': 1 } }] }] }
    const form = featForm(structuredClone(feat), r), mods = JSON.stringify(form)
    expect(mods).toContain('"levels":[1,2,3]')
    expect(mods).toContain('"levels":[0,1]')
    expect(featOf(form)).toEqual(feat)
  })
})
