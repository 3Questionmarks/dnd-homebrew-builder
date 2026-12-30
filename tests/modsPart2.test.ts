import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { newCharacter } from '../src/state'
import { rollsAt, spellsOf } from '../src/engine/spells'

const r = buildRegistry()
const ch = (effects: object[], extra: object = {}) => ({ ...newCharacter(r.rules.abilities.map((a) => a.id)), level: 5, classId: 'fighter',
  baseScores: { str: 16, dex: 14, con: 10, int: 16, wis: 10, cha: 10 }, customFeatures: [{ id: 'f', name: 'Feat', effects: [{ spells: [{ spell: 'fire_bolt', ability: 'int' }] }, ...effects] }], ...extra })
const bolt = (effects: object[]) => {
  const c = ch(effects), comp = compute(c as never, r), s = spellsOf(c as never, comp, r).find((x) => x.def.id === 'fire_bolt')!
  return { s, comp, roll: rollsAt(s, 0, comp, 5).parts[0] }
}

describe('spell bonuses', () => {
  it('add to the damage of the spells they go for', () => {
    const plain = bolt([]).roll.damage
    expect(bolt([{ spellBonus: { to: 'damage', add: 'int' } }]).roll.damage).toBe(plain!.replace('2d10', '2d10 + 3'))
    expect(bolt([{ spellBonus: { to: 'damage', add: '1d6', type: 'fire', spell: 'fire_bolt' } }]).roll.damage).toBe(`${plain} + 1d6 fire`)
    expect(bolt([{ spellBonus: { to: 'damage', add: 2, levels: [1, 2] } }]).roll.damage).toBe(plain)
    expect(bolt([{ spellBonus: { to: 'damage', add: 2, levels: ['0'] } }]).roll.damage).not.toBe(plain)
    expect(bolt([{ spellBonus: { to: 'damage', add: 2, ability: 'cha' } }]).roll.damage).toBe(plain)
  })
  it('attack, DC, range and casting time', () => {
    const plain = bolt([]).s, b = bolt([{ spellBonus: { to: 'attack', add: 1 } }, { spellBonus: { to: 'dc', add: 2, spell: 'fire_bolt' } }, { spellBonus: { to: 'range', add: 30 } }, { spellBonus: { to: 'time', set: '1 bonus action' } }]).s
    expect(b.hit.total).toBe(plain.hit.total + 1)
    expect(b.dc.total).toBe(plain.dc.total + 2)
    expect(b.hit.parts.some((p) => p.label === 'Feat' && p.amount === 1)).toBe(true)
    expect(b.def.range).toBe('150 feet')
    expect(b.def.time).toBe('1 bonus action')
  })
})

describe('natural attacks and extra dice', () => {
  const claws = { attack: { name: 'Claws', natural: true, ability: 'str', damage: '1d6', damageType: 'slashing' } }
  it('natural attacks take their own bonuses and dice', () => {
    const plain = compute(ch([claws]) as never, r).attacks.find((a) => a.name === 'Claws')!
    const more = compute(ch([claws, { add: { 'attack.natural': 1, 'damage.natural': 2 } }, { dice: { to: 'damage.natural', dice: '1d4', type: 'poison' } }]) as never, r).attacks.find((a) => a.name === 'Claws')!
    expect(more.toHit).toBe(plain.toHit! + 1)
    expect(more.keys).toEqual(['attack.natural', 'attack.proficient'])
    expect(more.damageParts.some((p) => p.dice === '1d4' && p.type === 'poison')).toBe(true)
    expect(more.damage).toContain('1d4 poison')
  })
  it('extra dice on one weapon, and not on others', () => {
    const inv = { inventory: [{ uid: 'a', itemId: 'longsword', qty: 1, equipped: true }, { uid: 'b', itemId: 'dagger', qty: 1, equipped: true }] }
    const c = compute(ch([{ dice: { to: 'damage.longsword', dice: '1d8' } }], inv) as never, r)
    expect(c.attacks.find((a) => a.name === 'Longsword')!.damage).toContain('1d8')
    expect(c.attacks.find((a) => a.name === 'Dagger')!.damage).not.toContain('1d8')
  })
})

describe('the editor keeps them', () => {
  it('reads back what it writes', async () => {
    const { featForm, featOf } = await import('../src/engine/brew/feat')
    const feat = { name: 'Blaster', category: 'general', features: [{ name: 'Blaster', effects: [{ spellBonus: { to: 'damage', add: 'cha', levels: [0, 3] } }, { dice: { to: 'damage.natural', dice: '1d4', type: 'poison' } },
      { attack: { name: 'Bite', natural: true, damage: '1d6' } }] }] }
    expect(featOf(featForm(structuredClone(feat), r))).toEqual(feat)
  })
})

describe('spell bonus: multiply, set and set base', () => {
  it('range', () => {
    expect(bolt([{ spellBonus: { to: 'range', how: 'multiply', add: 2, spell: 'fire_bolt' } }]).s.def.range).toBe('240 feet')
    expect(bolt([{ spellBonus: { to: 'range', how: 'setBase', add: 300 } }, { spellBonus: { to: 'range', add: 30 } }]).s.def.range).toBe('330 feet')
    expect(bolt([{ spellBonus: { to: 'range', how: 'set', add: 60 } }, { spellBonus: { to: 'range', add: 30 } }]).s.def.range).toBe('60 feet')
  })
  it('DC and attack', () => {
    const b = bolt([{ spellBonus: { to: 'dc', how: 'set', add: 18 } }, { spellBonus: { to: 'attack', how: 'setBase', add: 5 } }, { spellBonus: { to: 'attack', add: 1 } }]).s
    expect(b.dc.total).toBe(18)
    expect(b.hit.total).toBe(6)
  })
  it('damage', () => {
    expect(bolt([{ spellBonus: { to: 'damage', how: 'multiply', add: 2 } }]).roll.damage).toBe('(2d10) * 2 fire')
    expect(bolt([{ spellBonus: { to: 'damage', how: 'setBase', add: '1d12' } }]).roll.damage).toBe('2d12 fire')
    expect(bolt([{ spellBonus: { to: 'damage', how: 'set', add: '3d6 cold' } }, { spellBonus: { to: 'damage', add: 2 } }]).roll.damage).toBe('3d6 cold')
  })
})
