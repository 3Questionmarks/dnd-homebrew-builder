import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, makeDb, migrate, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, stranger: string, camp: string, annChar: string, bobChar: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = <T = any>(who: string | null, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<T>
const INV = [
  { uid: 'rope', itemId: 'rope', qty: 3 },
  { uid: 'bag', itemId: 'backpack', qty: 1, equipped: true, edits: { name: 'Old bag' } },
  { uid: 'pouch', itemId: 'pouch', qty: 1, in: 'bag' },
  { uid: 'gem', custom: { id: 'c', name: 'Gem', type: 'gear' }, qty: 2, in: 'pouch' },
  { uid: 'sword', itemId: 'longsword', qty: 1, attuned: true, equipped: true },
]
const newChar = async (who: string, name: string) => {
  const id = crypto.randomUUID()
  await call(who, 'create_character', { p_id: id, p_data: { name, inventory: INV, currency: { gp: 10, sp: 5 } }, p_history: {}, p_pictures: {}, p_format: 1 })
  return id
}
const stash = (who = dm) => call(who, 'get_party_stash', { p_campaign: camp })
const data = async (who: string, id: string) => (await call(who, 'get_character', { p_id: id })).data
const add = (who: string, qty = 1, to: object = {}, extra = {}) => call(who, 'party_add', { p_campaign: camp, p_items: [{ uid: 'x', itemId: 'torch', qty }], p_to: to, p_name: 'Torch', p_stack: true, ...extra })
const give = (who: string, char: string, uid: string, qty: number | null = null, to: object = {}) => call(who, 'party_give', { p_character: char, p_uid: uid, p_qty: qty, p_to: to, p_name: uid, p_stack: true, p_format: 1 })
const take = (who: string, item: string, char: string, qty: number | null = null) => call(who, 'party_take', { p_item: item, p_character: char, p_qty: qty, p_name: 'thing', p_stack: true, p_format: 1 })
const gold = (who: string, from: object, ...to: object[]) => call(who, 'party_gold', { p_campaign: camp, p_from: from, p_to: to, p_format: 1 })
const role = async (name: string) => (await stash()).roles.find((r: any) => r.name === name).id as string
const assign = async (who: string, name: string, char: string, on = true) => call(who, 'assign_role', { p_role: await role(name), p_character: char, p_on: on })

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60000)
beforeEach(async () => {
  const k = ++n
  ;[dm, ann, bob, stranger] = await Promise.all(['dm', 'ann', 'bob', 'str'].map((x) => signUp(db, `${x}${k}`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Curse' })
  annChar = await newChar(ann, 'Vex'); bobChar = await newChar(bob, 'Bix')
  const code = (await call(dm, 'party_state'))[0].invite
  await call(ann, 'join_campaign', { p_code: code, p_character: annChar }); await call(bob, 'join_campaign', { p_code: code, p_character: bobChar })
})

describe('items', () => {
  it('taken by two at once, only one gets it', async () => {
    await add(dm)
    const id = (await stash()).items[0].id
    const r = await Promise.allSettled([take(ann, id, annChar), take(bob, id, bobChar)])
    expect(r.map((x) => x.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(String((r.find((x) => x.status === 'rejected') as PromiseRejectedResult).reason)).toContain('gone')
    const torches = [...(await data(ann, annChar)).inventory, ...(await data(bob, bobChar)).inventory].filter((e: any) => e.itemId === 'torch')
    expect(torches).toHaveLength(1); expect((await stash()).items).toEqual([])
  })
  it('a bag moves with everything in it, both ways, keeping its changes', async () => {
    await give(ann, annChar, 'bag', null, { carrier: annChar })
    expect((await data(ann, annChar)).inventory.map((e: any) => e.uid)).toEqual(['rope', 'sword'])
    const [it] = (await stash(bob)).items
    expect(it.carrier).toBe(annChar)
    expect(it.items.map((e: any) => e.itemId ?? e.custom.name)).toEqual(['backpack', 'pouch', 'Gem'])
    expect(it.items[0]).toMatchObject({ edits: { name: 'Old bag' } }); expect(it.items[0].equipped).toBeUndefined()
    await take(bob, it.id, bobChar)
    const inv = (await data(bob, bobChar)).inventory, bag = inv.at(-3), pouch = inv.at(-2), gem = inv.at(-1)
    expect(inv).toHaveLength(INV.length + 3); expect(pouch.in).toBe(bag.uid); expect(gem.in).toBe(pouch.uid)
    expect(new Set(inv.map((e: any) => e.uid)).size).toBe(inv.length)
  })
  it('part of a stack, and never more than there is', async () => {
    await give(ann, annChar, 'rope', 2)
    expect((await data(ann, annChar)).inventory[0]).toMatchObject({ uid: 'rope', qty: 1 })
    await give(bob, bobChar, 'rope', 1)
    const { items } = await stash()
    expect(items).toHaveLength(1); expect(items[0].items[0].qty).toBe(3) // stacked
    await expect(take(ann, items[0].id, annChar, 4)).rejects.toThrow('not_enough')
    await expect(give(ann, annChar, 'rope', 9)).rejects.toThrow('not_enough')
    await expect(give(ann, annChar, 'rope', -1)).rejects.toThrow('bad_data')
    await expect(give(ann, annChar, 'bag', 0.5)).rejects.toThrow('bad_data')
    await take(ann, items[0].id, annChar, 1)
    expect((await data(ann, annChar)).inventory[0]).toMatchObject({ uid: 'rope', qty: 2 })
    expect((await stash()).items[0].items[0].qty).toBe(2)
  })
  it('only your own character gives or takes, unless you are the DM', async () => {
    await expect(give(ann, bobChar, 'rope')).rejects.toThrow('not_found')
    await expect(give(stranger, annChar, 'rope')).rejects.toThrow('not_found')
    await add(ann)
    const id = (await stash()).items[0].id
    await expect(take(ann, id, bobChar)).rejects.toThrow('not_found')
    await expect(take(stranger, id, annChar)).rejects.toThrow('not_found')
    await take(dm, id, bobChar)
    expect((await call(bob, 'party_state'))[0].events[0]).toMatchObject({ kind: 'item', name: 'Bix', about_me: true, text: 'Was given thing from the party inventory' })
    expect(await call(stranger, 'get_party_stash', { p_campaign: camp })).toBeNull()
    await expect(add(stranger)).rejects.toThrow('not_found')
  })
  it('refuses entries that make no sense', async () => {
    const bad = (...items: object[]) => expect(add(ann, 1, {}, { p_items: items })).rejects.toThrow('bad_data')
    await bad(); await bad({ uid: 'a', qty: 0 }); await bad({ uid: 'a', qty: '3' }); await bad({ qty: 1 })
    await bad({ uid: 'a', qty: 1 }, { uid: 'b', qty: 1 }); await bad({ uid: 'a', qty: 1 }, { uid: 'b', qty: 1, in: 'b' })
  })
  it('restricted to a role once someone holds it, or to the DM', async () => {
    await call(dm, 'save_role', { p_campaign: camp, p_id: null, p_name: 'Quartermaster', p_perms: ['items'] })
    await add(ann, 5)
    const id = (await stash()).items[0].id
    await take(bob, id, bobChar, 1) // nobody holds it yet
    await assign(dm, 'Quartermaster', annChar)
    for (const f of [() => take(bob, id, bobChar, 1), () => call(bob, 'party_remove', { p_item: id, p_qty: 1, p_name: 'Torch' }), () => call(bob, 'party_move', { p_item: id, p_qty: 1, p_to: { carrier: bobChar }, p_name: 'Torch', p_stack: true })])
      await expect(f()).rejects.toThrow('no_permission')
    await add(bob); await take(ann, id, annChar, 1)
    await call(dm, 'set_dm_only', { p_campaign: camp, p_perms: ['items'] })
    await expect(take(ann, id, annChar, 1)).rejects.toThrow('no_permission')
    await take(dm, id, annChar, 1)
  })
})

describe('gold', () => {
  it('once there is a gold keeper, nobody else but the DM takes it', async () => {
    await gold(ann, { character: annChar }, { coins: { gp: 6 } })
    expect((await data(ann, annChar)).currency).toEqual({ gp: 4, sp: 5 })
    await gold(bob, {}, { character: bobChar, coins: { gp: 1 } }) // nobody holds the role
    await assign(dm, 'Gold keeper', annChar)
    for (const to of [{ character: bobChar }, { spent: true }, { carrier: bobChar }]) await expect(gold(bob, {}, { ...to, coins: { gp: 1 } })).rejects.toThrow('no_permission')
    await gold(bob, { new: true }, { coins: { gp: 5 } }) // adding stays open
    await gold(ann, {}, { character: annChar, coins: { gp: 2 } }, { character: bobChar, coins: { gp: 2 } })
    await gold(dm, {}, { spent: true, coins: { gp: 1 } })
    expect((await stash()).purses).toEqual([{ coins: { gp: 5 }, carrier: null, base: null }])
    expect((await data(bob, bobChar)).currency.gp).toBe(13); expect((await data(ann, annChar)).currency.gp).toBe(6)
  })
  it('never makes coins from nothing, or loses any', async () => {
    await gold(dm, { new: true }, { coins: { gp: 3 }, carrier: annChar })
    await expect(gold(ann, { carrier: annChar }, { character: annChar, coins: { gp: 2 } }, { character: bobChar, coins: { gp: 2 } })).rejects.toThrow('not_enough')
    await expect(gold(ann, { character: annChar }, { coins: { gp: 11 } })).rejects.toThrow('not_enough')
    await expect(gold(ann, { character: bobChar }, { coins: { gp: 1 } })).rejects.toThrow('not_found')
    await expect(gold(ann, { new: true }, { character: annChar, coins: { gp: 1 } })).rejects.toThrow('bad_data')
    for (const coins of [{ gp: -1 }, { gp: 0.5 }, { gp: '5' }, {}]) await expect(gold(ann, { new: true }, { coins })).rejects.toThrow('bad_data')
    const r = await Promise.allSettled([gold(ann, { carrier: annChar }, { character: annChar, coins: { gp: 2 } }), gold(bob, { carrier: annChar }, { character: bobChar, coins: { gp: 2 } })])
    expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
    expect((await stash()).purses).toEqual([{ coins: { gp: 1 }, carrier: annChar, base: null }])
  })
})

describe('bases', () => {
  const base = async (reachable = true, id: string | null = null) => { await call(dm, 'save_base', { p_campaign: camp, p_id: id, p_name: 'Keep', p_reachable: reachable }); return (await stash()).bases[0].id as string }
  it('only the DM adds one, and out of reach means only the DM uses it', async () => {
    await expect(call(ann, 'save_base', { p_campaign: camp, p_id: null, p_name: 'Mine', p_reachable: true })).rejects.toThrow('not_found')
    const b = await base()
    await add(ann, 2, { base: b }); await gold(ann, { new: true }, { base: b, coins: { gp: 2 } })
    await base(false, b)
    const id = (await stash()).items[0].id
    for (const f of [() => take(ann, id, annChar), () => add(ann, 1, { base: b }), () => give(ann, annChar, 'rope', null, { base: b }), () => gold(ann, { base: b }, { character: annChar, coins: { gp: 1 } }), () => gold(ann, { character: annChar }, { base: b, coins: { gp: 1 } }), () => call(ann, 'party_remove', { p_item: id, p_qty: null, p_name: 'x' })])
      await expect(f()).rejects.toThrow('out_of_reach')
    await take(dm, id, annChar, 1)
  })
  it('what was there or carried is kept when the base or the carrier goes', async () => {
    const b = await base()
    await add(ann, 1, { base: b }); await add(ann, 2, { carrier: annChar })
    await gold(ann, { new: true }, { base: b, coins: { gp: 2 } }); await gold(ann, { new: true }, { carrier: annChar, coins: { gp: 3, cp: 1 } })
    await call(dm, 'delete_base', { p_campaign: camp, p_id: b }); await call(ann, 'leave_campaign', { p_character: annChar })
    const s = await stash()
    expect(s.items.map((i: any) => [i.carrier, i.base])).toEqual([[null, null], [null, null]])
    await gold(bob, {}, { character: bobChar, coins: { gp: 5, cp: 1 } }) // both lots together
    expect((await stash()).purses).toEqual([])
    await expect(add(bob, 1, { carrier: annChar })).rejects.toThrow('not_found')
  })
})

describe('roles', () => {
  it('only the DM changes them, and only the DM makes a leader', async () => {
    await expect(call(ann, 'save_role', { p_campaign: camp, p_id: null, p_name: 'King', p_perms: ['gold'] })).rejects.toThrow('not_found')
    await expect(call(ann, 'set_dm_only', { p_campaign: camp, p_perms: [] })).rejects.toThrow('not_found')
    await expect(call(dm, 'save_role', { p_campaign: camp, p_id: null, p_name: 'King', p_perms: ['everything'] })).rejects.toThrow('bad_data')
    await expect(assign(ann, 'Gold keeper', annChar)).rejects.toThrow('no_permission') // no leader yet
    await assign(dm, 'Party leader', annChar)
    await assign(ann, 'Gold keeper', bobChar)
    await expect(assign(ann, 'Party leader', bobChar)).rejects.toThrow('no_permission')
    await expect(assign(ann, 'Party leader', annChar, false)).rejects.toThrow('no_permission')
    await expect(assign(bob, 'Gold keeper', annChar)).rejects.toThrow('no_permission')
    expect((await stash()).roles.slice(0, 2).map((r: any) => [r.name, r.holders])).toEqual([['Party leader', [annChar]], ['Gold keeper', [bobChar]]])
    await call(bob, 'leave_campaign', { p_character: bobChar })
    expect((await stash()).roles[1].holders).toEqual([])
  })
})

it('every change is announced, and only signed-in players can call anything', async () => {
  const before = (await call(ann, 'party_state'))[0].stash
  await add(ann)
  expect((await call(bob, 'party_state'))[0].stash).toBeGreaterThan(before)
  const fns = (await db.query<{ f: string }>(`select p.oid::regprocedure::text as f from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute')`)).rows
  expect(fns).toEqual([])
  const open = (await db.query<{ f: string }>(`select p.proname as f from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute') order by 1`)).rows
  expect(open.map((x) => x.f)).toEqual(['may_add_picture', 'may_listen', 'may_see_picture'])
  await expect(as(db, ann, 'select * from private.party_items')).rejects.toThrow('permission denied')
})

it('a campaign from before gets the standard roles and keeps everything', async () => {
  const old = await makeDb('20261222204556'); await old.query(`select private.set_signup_code('long-enough')`)
  const who = await signUp(old, 'olddm', 'long-enough'); await rpc(old, who, 'create_campaign', { p_name: 'Old' })
  await migrate(old, '20261222204556')
  const s = (await rpc(old, who, 'party_state'))[0]
  expect(s.name).toBe('Old')
  expect((await rpc(old, who, 'get_party_stash', { p_campaign: s.id })).roles.map((r: any) => r.name)).toEqual(['Party leader', 'Gold keeper', 'Timekeeper', 'Quest keeper'])
}, 60000)
