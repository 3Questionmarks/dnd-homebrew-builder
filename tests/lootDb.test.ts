import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { makeDb, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, camp: string, annChar: string, bobChar: string, L: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = <T = any>(who: string, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<T>
const newChar = async (who: string, name: string, inventory: object[] = []) => { const id = crypto.randomUUID(); await call(who, 'create_character', { p_id: id, p_data: { name, inventory, currency: { gp: 10 } }, p_history: {}, p_pictures: {}, p_format: 1 }); return id }
const stash = (who = dm) => call(who, 'get_party_stash', { p_campaign: camp })
const loot = async (who = dm) => (await stash(who)).loot
const data = async (who: string, id: string) => (await call(who, 'get_character', { p_id: id })).data
const list = (id: string, shown = false, name = 'Goblin cave', who = dm) => call(who, 'save_loot', { p_campaign: camp, p_id: id, p_name: name, p_shown: shown })
const put = (items: object[] | null, coins: object | null = null, who = dm) => call(who, 'loot_add', { p_id: L, p_items: items, p_coins: coins, p_stack: true })
const give = (who: string, uid: string | null, to: object, qty: number | null = null, coins: object | null = null) => call(who, 'loot_give', { p_id: L, p_uid: uid, p_qty: qty, p_coins: coins, p_to: to, p_name: 'Thing', p_stack: true, p_format: 1 })
const save = (data: object | null, id: string | null = null, reachable = true, who = dm) => call(who, 'save_base', { p_campaign: camp, p_id: id, p_name: 'Cart', p_reachable: reachable, p_data: data })
const history = async (who = dm) => (await call(who, 'party_state'))[0].events.map((e: any) => e.text)
const torch = (qty = 1) => ({ uid: 't', itemId: 'torch', qty })
const gem = { uid: 'g', custom: { id: 'gem', name: 'Gem', type: 'gear' }, qty: 2, notes: 'red' }

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  n++; L = crypto.randomUUID()
  ;[dm, ann, bob] = await Promise.all(['dm', 'ann', 'bob'].map((x) => signUp(db, `${x}${n}user`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Test' })
  const code = (await call(dm, 'party_state'))[0].invite
  annChar = await newChar(ann, 'Ann', [{ ...gem, uid: 'mine', qty: 1 }]); bobChar = await newChar(bob, 'Bob')
  for (const [u, x] of [[ann, annChar], [bob, bobChar]]) await call(u, 'join_campaign', { p_code: code, p_character: x })
})

describe('storage', () => {
  it('keeps its kind and limit, and starts as a place', async () => {
    await save(null); expect((await stash()).bases[0].data).toEqual({ kind: 'place', reach: 'there' })
    const id = (await stash()).bases[0].id, cart = { kind: 'vehicle', reach: 'with', limit: 500, block: true, text: 'Creaks' }
    await save(cart, id, false)
    expect((await stash()).bases[0]).toMatchObject({ reachable: true, data: cart }) // what travels with the party is never out of reach
    await call(dm, 'save_base', { p_campaign: camp, p_id: id, p_name: 'Wagon', p_reachable: true }) // an older app
    expect((await stash()).bases[0]).toMatchObject({ name: 'Wagon', data: cart })
  })
  it('refuses anything else', async () => {
    for (const d of [{}, { kind: 'boat', reach: 'with' }, { kind: 'place' }, { kind: 'place', reach: 'there', limit: -1 }, { kind: 'place', reach: 'there', limit: 'x' }, { kind: 'place', reach: 'there', more: 1 }, []]) await expect(save(d)).rejects.toThrow('bad_data')
    await expect(save(null, null, true, ann)).rejects.toThrow('no_permission')
    await expect(save(null, crypto.randomUUID())).rejects.toThrow('not_found')
  })
})

describe('loot', () => {
  it('is only sent to players once it is shown, and leaves no trace before', async () => {
    await list(L); await put([torch(3)], { gp: 50 }); await put([torch(2)])
    expect(await loot()).toMatchObject([{ name: 'Goblin cave', coins: { gp: 50 }, items: [[{ itemId: 'torch', qty: 5 }]], shown: false }])
    expect(await loot(ann)).toEqual([]); expect((await history(ann)).join()).not.toMatch(/Goblin|Torch/)
    const uid = (await loot())[0].items[0][0].uid
    await expect(give(ann, uid, { character: annChar })).rejects.toThrow('gone')
    await give(dm, uid, { character: bobChar }, 1)
    expect((await history(bob))[0]).toBe('Was given Thing')
    await list(L, true)
    expect(await loot(ann)).toHaveLength(1); expect(await history(ann)).toContain('Found loot: Goblin cave')
  })
  it('only the DM fills, changes and removes it', async () => {
    await list(L, true)
    for (const f of [() => put([torch()], null, ann), () => call(ann, 'delete_loot', { p_id: L }), () => call(ann, 'loot_give_all', { p_id: L, p_to: {} }), () => call(ann, 'loot_remove', { p_id: L, p_uid: null, p_qty: null, p_coins: { gp: 1 } })]) await expect(f()).rejects.toThrow('gone')
    await expect(list(crypto.randomUUID(), true, 'Mine', ann)).rejects.toThrow('not_found')
    await expect(call(ann, 'list_customs', { p_campaign: camp })).rejects.toThrow('not_found')
  })
  it('players take from a shown list, and two at once cannot both get it', async () => {
    await list(L, true); await put([torch()], { gp: 5, sp: 2 })
    const uid = (await loot())[0].items[0][0].uid
    const r = await Promise.allSettled([give(ann, uid, { character: annChar }), give(bob, uid, { character: bobChar })])
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected'])
    await give(ann, null, { character: annChar }, null, { gp: 5 })
    expect((await data(ann, annChar)).currency.gp).toBe(15); expect((await loot())[0].coins).toEqual({ sp: 2 })
    await expect(give(ann, null, { character: annChar }, null, { sp: 3 })).rejects.toThrow('not_enough')
    await expect(give(ann, null, { character: bobChar }, null, { sp: 1 })).rejects.toThrow('not_found')
  })
  it('goes into the party inventory, asking a carrier who is someone else', async () => {
    await list(L, true); await put([torch(4)], { gp: 5 })
    const uid = (await loot())[0].items[0][0].uid
    await give(ann, uid, { carrier: annChar }, 1); await give(ann, uid, { carrier: bobChar }, 1); await give(ann, null, { carrier: bobChar }, null, { gp: 5 })
    const s = await stash(); expect(s.items.map((i: any) => i.carrier).sort()).toEqual([annChar, null].sort()); expect(s.purses).toMatchObject([{ carrier: null, coins: { gp: 5 } }])
    expect((await call(bob, 'party_state'))[0].gifts).toHaveLength(2)
    await call(dm, 'loot_give_all', { p_id: L, p_to: {} })
    expect((await loot())[0]).toMatchObject({ items: [], coins: {} }); expect((await stash()).items.find((i: any) => !i.carrier).items[0].qty).toBe(3)
  })
  it('keeps what is inside a bag with it', async () => {
    await list(L); await put([{ uid: 'b', itemId: 'backpack', qty: 1 }, { ...torch(2), in: 'b' }])
    const g = (await loot())[0].items[0]; await give(dm, g[0].uid, { character: bobChar })
    const inv = (await data(bob, bobChar)).inventory; expect(inv).toHaveLength(2); expect(inv[1].in).toBe(inv[0].uid)
  })
})

describe('custom items', () => {
  const edit = (who: string, p_new: object) => call(who, 'edit_custom', { p_campaign: camp, p_custom: 'gem', p_new, p_format: 1 })
  beforeEach(async () => { await call(dm, 'party_add', { p_campaign: camp, p_items: [gem], p_to: {}, p_name: 'Gem', p_stack: true }); await list(L); await put([gem]) })
  const ruby = { custom: { id: 'other', name: 'Ruby', type: 'gear', weight: 1 } }
  it('players with the permission change them in the party inventory only', async () => {
    await expect(edit(ann, ruby)).rejects.toThrow('no_permission')
    const q = (await stash()).roles.find((r: any) => r.name === 'Quartermaster').id; await call(dm, 'assign_role', { p_role: q, p_character: annChar, p_on: true })
    await edit(ann, ruby)
    expect((await stash()).items[0].items[0]).toMatchObject({ qty: 2, notes: 'red', custom: { id: 'gem', name: 'Ruby', weight: 1 } })
    expect((await loot())[0].items[0][0].custom.name).toBe('Gem'); expect((await data(ann, annChar)).inventory[0].custom.name).toBe('Gem')
    await expect(edit(ann, { itemId: 'ruby' })).rejects.toThrow('not_found')
  })
  it('the DM swaps one for a proper item wherever it is, and an offer of it still works', async () => {
    const id = (await stash()).items[0].id
    expect(await call(dm, 'list_customs', { p_campaign: camp })).toMatchObject([{ custom: { id: 'gem' }, places: ['Ann', 'Goblin cave', 'Party inventory'] }])
    await call(ann, 'send_gift', { p_id: crypto.randomUUID(), p_character: annChar, p_to: bobChar, p_uid: 'mine', p_qty: null, p_coins: null, p_name: 'Gem', p_stack: true, p_format: 1 })
    await edit(dm, { itemId: 'sun_blade' })
    expect((await stash()).items[0]).toMatchObject({ id, items: [{ itemId: 'sun_blade', qty: 2, notes: 'red' }] }); expect((await stash()).items[0].items[0].custom).toBeUndefined()
    expect((await loot())[0].items[0][0].itemId).toBe('sun_blade'); expect((await data(ann, annChar)).inventory[0]).toMatchObject({ uid: 'mine', itemId: 'sun_blade' })
    const g = (await call(bob, 'party_state'))[0].gifts[0]
    expect(await call(bob, 'answer_gift', { p_gift: g.id, p_answer: 'accept', p_format: 1 })).toBe('done')
    expect((await data(bob, bobChar)).inventory).toMatchObject([{ itemId: 'sun_blade' }])
    expect(await call(dm, 'list_customs', { p_campaign: camp })).toEqual([])
  })
})
