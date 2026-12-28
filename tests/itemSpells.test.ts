import { describe, expect, it } from 'vitest'
import { applyCast, dropCasts } from '../src/engine/casts'
import { compute } from '../src/engine/compute'
import { effectDef } from '../src/engine/effects'
import { itemSpellId, itemSpellName, overItemSpells, settleItemSpells, spellFits, spellsOnItem, weaponsFor, weaponsOn } from '../src/engine/itemSpells'
import { buildRegistry } from '../src/engine/loader'
import { toEnd } from '../src/engine/ongoing'
import { castSpell, spellsOf, type CastHow } from '../src/engine/spells'
import { newCharacter } from '../src/state'
import type { Character, InventoryEntry } from '../src/engine/types'

const reg = buildRegistry(), comp = (c: Character) => compute(c, reg), idOf = (name: string) => Object.values(reg.items).find((i) => i.name === name)!.id
const entry = (uid: string, name: string, more: Partial<InventoryEntry> = {}): InventoryEntry => ({ uid, itemId: idOf(name), qty: 1, equipped: true, ...more })
const who = (inventory: InventoryEntry[], more: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), ownRules: true, level: 5, classId: 'fighter', baseScores: { str: 14, dex: 10, con: 10, int: 10, wis: 18, cha: 10 }, inventory,
  settings: { options: { equipSlots: 'off' }, spells: { list: ['magic_weapon', 'shillelagh', 'true_strike'].map((x) => ({ id: x, spell: x, ability: 'wis' })) } } as unknown as Character['settings'], ...more })
const cast = (c: Character, spell: string, level: number, more: Partial<CastHow>) => castSpell(c, comp(c), reg, spellsOf(c, comp(c), reg).find((x) => x.def.id === spell)!, { pay: { by: 'none' }, level, id: 'x', ...more })
const settle = (c: Character) => settleItemSpells(c, comp(c), reg), atk = (c: Character, name: string) => comp(c).attacks.find((a) => a.name === name)!

describe('spells on weapons', () => {
  it('Magic Weapon adds to one weapon, by its slot, and counts down', () => {
    const c0 = who([entry('a', 'Longsword'), entry('b', 'Mace')]), c = cast(c0, 'magic_weapon', 3, { weapon: 'a' })
    expect(c.activeEffects).toEqual(['on:a:magic_weapon@3'])
    expect(c.effectRounds).toMatchObject({ 'on:a:magic_weapon@3': 600 })
    expect(atk(c, 'Longsword').toHit! - atk(c0, 'Longsword').toHit!).toBe(2)
    expect(atk(c, 'Longsword').hitParts).toContainEqual(expect.objectContaining({ amount: 2, label: 'Magic Weapon' }))
    expect(atk(c, 'Mace').toHit).toBe(atk(c0, 'Mace').toHit)
    expect([itemSpellName(c, reg, c.activeEffects![0]), spellsOnItem(c, reg, 'a'), spellsOnItem(c, reg, 'b')]).toEqual(['Magic Weapon (Longsword)', ['Magic Weapon'], []])
    // cast again it moves, also when the first is on someone else's
    expect(cast(c, 'magic_weapon', 2, { weapon: 'b' }).activeEffects).toEqual(['on:b:magic_weapon@2'])
    const far = cast(c0, 'magic_weapon', 2, { others: true, to: "Mira's Mace", id: 'g1' })
    expect(far.activeEffects).toEqual(['caster:magic_weapon@2'])
    const near = cast(far, 'magic_weapon', 2, { weapon: 'a' })
    expect(near.activeEffects).toEqual(['on:a:magic_weapon@2'])
    expect(toEnd(near).map((x) => x.group)).toEqual(['g1'])
  })
  it('only goes on what it can', () => {
    const c = who([entry('a', 'Longsword', { equipped: false }), entry('m', 'Mace', { edits: { bonus: 1 } }), entry('k', 'Club'), entry('h', 'Shield')])
    expect(weaponsFor(c, comp(c), reg, reg.spells.magic_weapon).map((x) => x.uid)).toEqual(['k', 'a'])
    expect(weaponsFor(c, comp(c), reg, reg.spells.shillelagh).map((x) => x.uid)).toEqual(['k'])
    expect(spellFits(reg.spells.shillelagh, reg.items[idOf('Quarterstaff')])).toBe(true)
    expect(weaponsOn(c, comp(c), reg).map((w) => [w.uid, w.magic])).toEqual([['m', true], ['k', undefined], ['a', undefined]])
  })
  it('Shillelagh: the ability, the die by level and the type, until it leaves your hand', () => {
    const c = cast(who([entry('k', 'Club')]), 'shillelagh', 0, { weapon: 'k', type: 'force' }), a = atk(c, 'Club')
    expect(c.activeEffects).toEqual(['on:k:shillelagh@0~force!wis5'])
    expect([a.ability, a.damage, a.damageType]).toEqual(['wis', '1d10+4', 'force'])
    expect(atk(cast(who([entry('k', 'Club')], { level: 17 }), 'shillelagh', 0, { weapon: 'k', type: 'normal' }), 'Club')).toMatchObject({ damage: '2d6+4', damageType: 'bludgeoning' })
    expect(overItemSpells(c, comp(c), reg).size).toBe(0)
    const down = { ...c, inventory: [entry('k', 'Club', { equipped: false })] }
    expect(overItemSpells(down, comp(down), reg).size).toBe(1)
    // Strength stays when it's the better one
    expect(atk(cast(who([entry('k', 'Club')], { baseScores: { str: 20, dex: 10, con: 10, int: 10, wis: 12, cha: 10 } }), 'shillelagh', 0, { weapon: 'k' }), 'Club').ability).toBe('str')
  })
  it('True Strike is the attack', () => {
    const c = who([entry('a', 'Longsword')]), on = itemSpellId(reg.spells.true_strike, 'a', 0, 'radiant', { ability: 'wis', level: 5 }), a = atk({ ...c, activeEffects: [on] }, 'Longsword')
    expect(a.ability).toBe('wis')
    expect(a.damageType).toBe('radiant + 1d6 radiant')
    expect(a.damage).toBe('1d8+4 + 1d6')
  })
  it("one from an ally finds a weapon, and ends with its caster", () => {
    const id = 'on:?:magic_weapon@2', c0 = who([entry('m', 'Mace', { edits: { bonus: 1 } }), entry('a', 'Longsword')])
    const got = applyCast(c0, { id: 'c1', by: 'Mira', what: { name: 'Magic Weapon', effect: id, rounds: 600 } }, reg, 30, 'highest' as never).char
    expect(effectDef(reg, id)?.cast).toBeTruthy()
    const c = settle(got)
    expect(c.activeEffects).toEqual(['on:a:magic_weapon@2'])
    expect(c.effectRounds?.['on:a:magic_weapon@2']).toBe(600)
    expect(settle(c)).toBe(c)
    const ended = settle(dropCasts(c, ['c1'], reg))
    expect(ended.activeEffects).toEqual([])
    expect(ended.inventory.some((e) => e.spells)).toBe(false)
    const none = { ...got, inventory: [] }
    expect(overItemSpells(none, comp(none), reg).size).toBe(1)
  })
  it('goes on one of a stack, and along with an item given away', () => {
    const c = settle(cast(who([entry('d', 'Dagger', { qty: 3 })]), 'magic_weapon', 2, { weapon: 'd' }))
    expect(c.inventory.map((e) => [e.uid, e.qty, !!e.spells])).toEqual([['d', 1, true], ['d-', 2, false]])
    expect(settle(c)).toBe(c)
    const theirs = settle(who([{ ...c.inventory[0], uid: 'new' }]))
    expect(theirs.activeEffects).toEqual(['on:new:magic_weapon@2'])
    expect(theirs.effectRounds?.['on:new:magic_weapon@2']).toBe(600)
    expect(settle(theirs)).toBe(theirs)
    const gone = { ...c, inventory: [] }
    expect(overItemSpells(gone, comp(gone), reg).size).toBe(1)
  })
})
