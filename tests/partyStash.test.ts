import { beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import type { Campaign } from '../src/online/campaigns'
import { cardOf, sheetRegistry } from '../src/online/campaigns'
import { seenBy } from '../src/online/view'
import { asksFirst, awayWith, elsewhere, isOurs, may, mayTime, NO_STASH, splitCoins, whereText, whoMay, type Stash } from '../src/online/stash'
import { newCharacter } from '../src/state'
import { mustFit, roomAt } from '../src/ui/PartyStash'
import { Computer } from './support/computer'
import { makeDb, rpc, signUp } from './support/db'

const role = (perms: string[], ...holders: string[]) => ({ id: perms.join(), name: 'R', perms, holders }) as Stash['roles'][number]
const camp = (things: Partial<Stash>, extra: Partial<Campaign> = {}) => ({
  id: 'c', name: 'C', is_dm: false, version: 1, members: [{ character: 'a', mine: true, name: 'Vex' }, { character: 'b', mine: false, name: 'Bix' }], events: [], seen: 0,
  full: { version: 1, rules: { values: {}, required: [] }, homebrew: [] }, things: { ...NO_STASH, ...things }, ...extra,
}) as unknown as Campaign

it('the pages allow what the database does', () => {
  const all = { ...role(['gold_add']), everyone: true }, gold = (...holders: string[]) => role(['gold_take'], ...holders), dm = { is_dm: true, dm: 'Morgan' }
  expect([may(camp({}), 'gold_add'), may(camp({}, dm), 'roles')]).toEqual([false, true]) // nothing is allowed until the roles arrive
  expect([may(camp({ roles: [all] }), 'gold_add'), may(camp({ roles: [all] }), 'gold_take')]).toEqual([true, false])
  expect([may(camp({ roles: [all, gold('b')] }), 'gold_take'), may(camp({ roles: [all, gold('b', 'a')] }), 'gold_take')]).toEqual([false, true])
  const who = (extra: Partial<Campaign>, ...holders: string[]) => (['gold_add', 'gold_take'] as const).map((p) => whoMay(camp({ roles: [all, gold(...holders)] }, extra), p))
  expect(who({ dm: 'Morgan' }, 'b')).toEqual(['everyone', 'Bix and Morgan'])
  expect(who(dm)).toEqual(['everyone', 'you'])
})

it('roles stop mattering in a split group, and pass to the main party while their holders are away', () => {
  const at = (a: string | null, b: string | null, perms = ['gold_take', 'roles', 'time_pass']) => camp({ roles: [role(perms, 'b')] }, {
    dm: 'Morgan', members: [{ character: 'a', mine: true, name: 'Vex', group: a }, { character: 'b', mine: false, name: 'Bix', group: b }],
    time: { groups: [{ id: 'g', name: 'Scouts', clock: 0, asking: false }] } } as unknown as Partial<Campaign>)
  const does = (c: Campaign) => [may(c, 'gold_take'), may(c, 'roles'), mayTime(c, null, 'time_pass'), mayTime(c, 'g', 'time_pass'), isOurs(c, 'b')]
  expect(does(at(null, null))).toEqual([false, false, false, false, false])
  expect(does(at(null, 'g'))).toEqual([true, false, true, false, false])
  expect(does(at('g', null))).toEqual([false, false, false, true, false])
  expect(does(at('g', 'g'))).toEqual([false, false, false, true, true])
  expect(whoMay(at(null, 'g'), 'gold_take')).toBe('the main party, while Bix is split off')
  expect([at(null, 'g'), at('g', null), at('g', 'g')].map((c) => elsewhere(c, 'b'))).toEqual(['Scouts', 'the main party', undefined])
})

it('says who is asked before they carry something', () => {
  const members = (coins?: object) => ({ members: [{ character: 'a', mine: true, coins }, { character: 'b', mine: false, coins }] }) as unknown as Partial<Campaign>
  const asks = (carrier: string | undefined, extra = {}) => asksFirst(camp({}, { ...members({}), ...extra }), { carrier })
  expect([asks('b'), asks('a'), asks(undefined), asks('b', { is_dm: true }), asks('b', members())]).toEqual([true, false, false, false, false])
})

it('the card has the scores and what comes from them', () => {
  const card = cardOf({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), id: 'x', baseScores: { str: 8, dex: 17, con: 10, int: 10, wis: 14, cha: 10 } }, buildRegistry())
  expect(card).toMatchObject({ speed: 30, passive: 12 }); expect(card.scores!.slice(0, 2)).toEqual([{ id: 'str', score: 8, mod: -1 }, { id: 'dex', score: 17, mod: 3 }])
})

it('shares coins evenly and keeps what is left', () => {
  expect(splitCoins({ gp: 10, sp: 2, cp: 6 }, 3)).toEqual({ each: { gp: 3, cp: 2 }, left: { gp: 1, sp: 2 } })
})

it('what you carry for the party weighs on you, and only you', () => {
  const reg = buildRegistry(), heavy = Object.values(reg.items).find((i) => (i.weight ?? 0) >= 10 && !i.bundle && !i.familyId)!, bag = Object.values(reg.items).find((i) => i.weightless)!
  // whether coins weigh anything is the campaign's to say, not the character's
  const c = (coinWeight: boolean) => camp({
    items: [{ id: '1', carrier: 'a', by: 'x', items: [{ uid: 'h', itemId: heavy.id, qty: 2 }] }, { id: '2', base: 'k', by: 'x', items: [{ uid: 'k', itemId: heavy.id, qty: 9 }] },
      { id: '3', carrier: 'a', by: 'x', items: [{ uid: 'b', itemId: bag.id, qty: 1 }, { uid: 'i', itemId: heavy.id, qty: 5, in: 'b' }] }],
    purses: [{ coins: { gp: 100 }, carrier: 'a' }],
  }, { full: { version: 1, rules: { values: { options: { coinWeight } }, required: [] }, homebrew: [] } })
  const char = { ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), ownRules: true, inventory: [], currency: {} }
  const w = (who: string, coinWeight: boolean) => { const ch = { ...char, settings: { options: { coinWeight: !coinWeight } } } as typeof char; return compute(ch, sheetRegistry(c(coinWeight), who)).stat('carried') }
  expect(w('a', false)).toBeCloseTo(heavy.weight! * 2 + (bag.weight ?? 0))
  expect(w('a', true)).toBeCloseTo(heavy.weight! * 2 + (bag.weight ?? 0) + 2)
  expect(w('b', true)).toBe(0)
})

describe("the player's own computer", () => {
  let db: PGlite
  beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60000)
  it('gets shared gold and items without losing what it did meanwhile, or asking', async () => {
    const dm = await signUp(db, 'the_dm', 'long-enough'), ann = await signUp(db, 'ann', 'long-enough'), pc = new Computer(db, ann)
    pc.list = [{ ...newCharacter(['str']), id: 'a', name: 'Vex', currency: { gp: 10 }, inventory: [{ uid: 'rope', itemId: 'rope', qty: 1 }, { uid: 'sword', itemId: 'longsword', qty: 1 }] }]
    await pc.engine.start('a')
    const id = pc.l.chars.a.id, c = await rpc(db, dm, 'create_campaign', { p_name: 'C' })
    await rpc(db, ann, 'join_campaign', { p_code: (await rpc(db, dm, 'party_state'))[0].invite, p_character: id })
    await rpc(db, dm, 'party_gold', { p_campaign: c, p_from: { new: true }, p_to: [{ coins: { gp: 20 } }], p_format: 1 })
    await rpc(db, dm, 'party_gold', { p_campaign: c, p_from: {}, p_to: [{ character: id, coins: { gp: 5 } }], p_format: 1 })
    await rpc(db, ann, 'party_give', { p_character: id, p_uid: 'rope', p_qty: null, p_to: {}, p_name: 'Rope', p_stack: true, p_format: 1 })
    pc.edit({ currency: { gp: 7 }, inventory: [...pc.list[0].inventory, { uid: 'new', itemId: 'torch', qty: 1 }] }) // spent 3, bought a torch
    await pc.engine.run()
    expect(pc.list[0].currency.gp).toBe(12)
    expect(pc.list[0].inventory.map((e) => e.uid)).toEqual(['sword', 'new'])
    expect(pc.asked).toEqual([])
  })
})

describe('storage and loot', () => {
  const m = (character: string, mine = false, group: string | null = null) => ({ character, mine, group, name: character, folder: character, player: character })
  const cart = { id: 'cart', name: 'Cart', reachable: true, data: { kind: 'vehicle', reach: 'with', limit: 20, block: true } } as const, keep = { id: 'keep', name: 'Keep', reachable: true }
  const things = { bases: [cart, keep], items: [{ id: 'i', items: [{ uid: 'r', itemId: 'rations', qty: 5 }], base: 'cart', by: 'x' }] }
  const c = (extra: object = {}, more: Partial<Stash> = {}) => camp({ ...things, ...more } as Partial<Stash>, { members: [m('Ann', true), m('Bob')], ...extra } as unknown as Partial<Campaign>)
  const rations = (qty: number) => ({ items: [{ uid: 'n', itemId: 'rations', qty }] })
  it('says where something is, and when storage that travels is with the others', () => {
    expect([{ base: 'cart' }, { base: 'keep' }, { carrier: 'Bob' }, {}].map((p) => whereText(c(), p))).toEqual(['In Cart', 'At Keep', 'Carried by Bob', 'With nobody'])
    expect(awayWith(c(), { base: 'cart' })).toBeUndefined()
    const split = c({ members: [m('Ann', true, 'g'), m('Bob')] })
    expect([awayWith(split, { base: 'cart' }), awayWith(split, { base: 'keep' })]).toEqual(['the main party', undefined])
  })
  it('keeps to a weight limit, or only warns', () => {
    expect(roomAt(c(), { base: 'cart' }, rations(5))).toMatchObject({ lb: 10, limit: 20, after: 20, over: false, full: false })
    expect(() => mustFit(c(), { base: 'cart' }, rations(6))).toThrow('too heavy for Cart')
    const warns = c({}, { bases: [{ ...cart, data: { ...cart.data, block: false } }] })
    expect(roomAt(warns, { base: 'cart' }, rations(6))).toMatchObject({ over: true, full: false })
    expect(roomAt(c(), { base: 'keep' }, rations(900))).toMatchObject({ over: false, full: false })
  })
  it('hidden loot is out of sight when the DM views as a player', () => {
    const l = (id: string, shown: boolean) => ({ id, name: id, items: [], coins: {}, shown })
    expect(seenBy(c({ is_dm: true, events: [] }, { loot: [l('a', true), l('b', false)] }), { player: 'Ann', sees: {} }).things?.loot?.map((x) => x.id)).toEqual(['a'])
  })
})
