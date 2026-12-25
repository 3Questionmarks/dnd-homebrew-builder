import { describe, expect, it } from 'vitest'
import { DEFAULT_GIFTS, type GiftPrefs } from '../src/engine/giftPrefs'
import { judgeGift } from '../src/engine/gifts'
import { buildRegistry } from '../src/engine/loader'
import { containersFor, store, withInside } from '../src/engine/moveItems'
import { settingsOf } from '../src/engine/settings'
import { kindOf } from '../src/engine/standard'
import { outOnOffer } from '../src/online/gifts'
import { merge } from '../src/online/merge'
import type { Character, InventoryEntry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry()
const potion: InventoryEntry = { uid: 'p', itemId: 'potion_of_healing', qty: 1 }, sword: InventoryEntry = { uid: 's', itemId: 'longsword', qty: 1 }
const heavy: InventoryEntry = { uid: 'h', itemId: 'plate_armor', qty: 1 }
const char = (gifts: Partial<GiftPrefs> = {}, options = {}): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), ownRules: true, ownDisplay: true,
  settings: { gifts: { ...DEFAULT_GIFTS, ...gifts }, options: { encumbrance: 'graded', ...options } } as Character['settings'] })
const item = (...items: InventoryEntry[]) => ({ items, coins: null }), gp = (n: number) => ({ items: null, coins: { gp: n } })

it('keeps the main inventory colour with the character, whatever settings it follows', () => {
  expect(kindOf('inventoryTint')).toBe('character')
  const c = char()
  expect(settingsOf({ ...c, ownDisplay: false, ownRules: false, settings: { ...c.settings, inventoryTint: '#9a5cd6' } }, reg).inventoryTint).toBe('#9a5cd6')
})

it('the items used here exist', () => { for (const e of [potion, sword, heavy]) expect(reg.items[e.itemId!], e.itemId).toBeDefined() })

describe('taking gifts without asking', () => {
  it('asks unless told otherwise', () => {
    expect(judgeGift(item(sword), char(), reg)).toEqual({ accept: false, why: [] })
    expect(judgeGift(item(sword), char({ mode: 'auto' }), reg).accept).toBe(true)
    expect(judgeGift(gp(5), char(), reg).accept).toBe(false)
  })
  it('takes the kinds always accepted, if everything in it is one', () => {
    const c = char({ acceptKinds: ['Potion'] })
    expect(judgeGift(item(potion), c, reg).accept).toBe(true)
    expect(judgeGift(item(sword), c, reg).accept).toBe(false)
    expect(judgeGift(item(potion, { ...sword, in: 'p' }), c, reg).accept).toBe(false)
  })
  it('asks about custom and changed items, however deep', () => {
    const custom = { uid: 'c', custom: { id: 'c', name: 'Potion of Doom', type: 'potion' }, qty: 1 }, changed = { ...potion, edits: { name: 'Best potion' } }
    const c = char({ mode: 'auto', acceptKinds: ['Potion'] })
    for (const g of [item(custom), item(changed), item(potion, { ...custom, in: 'p' })]) { const r = judgeGift(g, c, reg); expect(r.accept).toBe(false); expect(r.why).toHaveLength(1) }
    expect(judgeGift(item(custom), char({ mode: 'auto', askCustom: false }), reg).accept).toBe(true)
    expect(judgeGift(item(changed), char({ mode: 'auto', askChanged: false }), reg).accept).toBe(true)
    expect(judgeGift(item({ uid: 'u', itemId: 'not_a_thing', qty: 1 }), c, reg).accept).toBe(false)
  })
  it('asks when the load would get a level worse, and only then', () => {
    const r = judgeGift(item(heavy), char({ mode: 'auto' }), reg)
    expect(r.accept).toBe(false); expect(r.why[0]).toMatch(/^It would take you from Light load to /)
    expect(judgeGift(item(heavy), char({ mode: 'auto', askLoad: false }), reg).accept).toBe(true)
    expect(judgeGift(item(heavy), char({ mode: 'auto' }, { encumbrance: 'none' }), reg).accept).toBe(true)
    expect(judgeGift(item(sword), char({ mode: 'auto' }), reg).accept).toBe(true)
  })
  it('coins that weigh something count, unless they are always accepted', () => {
    expect(judgeGift(gp(100000), char({ mode: 'auto' }, { coinWeight: true }), reg).accept).toBe(false)
    expect(judgeGift(gp(100000), char({ mode: 'auto' }, { coinWeight: false }), reg).accept).toBe(true)
    expect(judgeGift(gp(100000), char({ acceptKinds: ['Coins'] }, { coinWeight: true }), reg, 'ask').accept).toBe(true)
  })
  it('one player can be treated differently, but the rules still ask', () => {
    expect(judgeGift(item(sword), char(), reg, 'auto').accept).toBe(true)
    expect(judgeGift(item(potion), char({ mode: 'auto', acceptKinds: ['Potion'] }), reg, 'ask').accept).toBe(false)
    expect(judgeGift(item({ ...sword, edits: { damage: '9d9' } }), char(), reg, 'auto').accept).toBe(false)
  })
  it('kinds picked on two computers are both kept', () => {
    const g = (acceptKinds: string[]) => ({ settings: { gifts: { acceptKinds } } })
    expect(merge(g([]), g(['Coins']), g(['Potion']))).toEqual({ value: g(['Coins', 'Potion']), conflicts: [] })
  })
})

describe('moving between containers', () => {
  const inv: InventoryEntry[] = [{ uid: 'bag', itemId: 'backpack', qty: 1 }, { uid: 'sack', itemId: 'sack', qty: 1, in: 'bag' }, { uid: 't', itemId: 'torch', qty: 5 }, { ...sword, equipped: true }]
  const go = (from: InventoryEntry[], u: string, n: number, to?: string) => store(from, u, n, to, reg, 'new')
  it('part of a stack splits off, and joins the rest when it comes back', () => {
    const a = go(inv, 't', 2, 'bag')
    expect(a.filter((e) => e.itemId === 'torch')).toMatchObject([{ uid: 't', qty: 3 }, { uid: 'new', qty: 2, in: 'bag' }])
    const b = go(a, 'new', 2)
    expect(b.filter((e) => e.itemId === 'torch')).toMatchObject([{ uid: 't', qty: 5 }])
  })
  it("what's put away isn't worn", () => expect(go(inv, 's', 1, 'bag').find((e) => e.uid === 's')).toMatchObject({ in: 'bag', equipped: false }))
  it('changed things keep to their own stack', () => {
    const list = [...inv, { uid: 'old', itemId: 'torch', qty: 1, in: 'bag', notes: 'wet' }]
    expect(go(list, 't', 5, 'bag').filter((e) => e.itemId === 'torch')).toHaveLength(2)
  })
  it("a container can't go inside itself or what it holds, and takes its things along", () => {
    expect(go(inv, 'bag', 1, 'sack')).toBe(inv); expect(go(inv, 'bag', 1, 'bag')).toBe(inv)
    expect(containersFor(inv, inv[0], reg)).toEqual([])
    expect(withInside(inv, inv[0]).map((e) => e.uid)).toEqual(['bag', 'sack'])
  })
})

it('adds up what a character has offered, leaving out what belongs to the party', () => {
  const g = (o: object) => ({ id: 'x', from: 'me', to: 'a', name: '', items: null, coins: null, ...o })
  const out = outOnOffer([
    g({ items: [{ ...potion, qty: 2 }, { ...sword, in: 'p' }] }), g({ to: 'b', items: [potion] }), g({ coins: { gp: 5, sp: 0 } }), g({ coins: { gp: 3 } }),
    g({ from: 'b', to: 'me', items: [heavy] }), g({ carry: true, items: [heavy] }), g({ party: true, coins: { gp: 90 } }), g({ from: null, to: 'me', coins: { gp: 90 } }),
  ], 'me')
  expect(out).toEqual({ items: { p: { qty: 3, to: ['a', 'b'] }, s: { qty: 1, to: ['a'] } }, coins: { gp: { qty: 8, to: ['a'] } } })
  expect(outOnOffer(undefined, 'me')).toEqual({ items: {}, coins: {} })
})
