import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, makeDb, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, camp: string, annChar: string, bobChar: string, L: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = <T = any>(who: string, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<T>
const newChar = async (who: string, name: string, inventory: object[] = []) => { const id = crypto.randomUUID(); await call(who, 'create_character', { p_id: id, p_data: { name, inventory, currency: { gp: 10 } }, p_history: {}, p_pictures: {}, p_format: 1 }); return id }
const stash = (who = dm) => call(who, 'get_party_stash', { p_campaign: camp })
const inv = async (who: string, id: string) => (await call(who, 'get_character', { p_id: id })).data.inventory
const history = async (who = dm) => (await call(who, 'party_state'))[0].events.map((e: any) => e.text)
const ID = 'secret-sword', NAME = 'Flame Tongue Greatsword', real = { itemId: 'flame_tongue', baseId: 'greatsword' }
const sword = (done = false, uid = 'u') => ({ uid, itemId: 'unidentified', qty: 1, notes: 'warm', unid: { id: ID, base: 'greatsword', ...(done ? { done: true } : {}) } })
const say = (item: object | null = real, who = dm, id = ID) => call(who, 'set_unidentified', { p_campaign: camp, p_id: id, p_item: item, p_name: NAME })
const identify = (who: string, character: string | null, uid = 'u') => call(who, 'identify_item', { p_campaign: camp, p_character: character, p_uid: uid, p_name: 'Unidentified magic item (Greatsword)', p_format: 1 })

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  n++; L = crypto.randomUUID()
  ;[dm, ann, bob] = await Promise.all(['dm', 'ann', 'bob'].map((x) => signUp(db, `${x}${n}user`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Test' })
  const code = (await call(dm, 'party_state'))[0].invite
  annChar = await newChar(ann, 'Ann', [sword(true), sword(false, 'v')]); bobChar = await newChar(bob, 'Bob')
  for (const [u, x] of [[ann, annChar], [bob, bobChar]]) await call(u, 'join_campaign', { p_code: code, p_character: x })
})

describe('unidentified items', () => {
  it('go from loot to a player without anything of what they are', async () => {
    await say()
    await call(dm, 'save_loot', { p_campaign: camp, p_id: L, p_name: 'Crypt', p_shown: true })
    await call(dm, 'loot_add', { p_id: L, p_items: [sword()], p_coins: null, p_stack: false })
    const uid = (await stash()).loot[0].items[0][0].uid
    expect((await stash()).unidentified).toEqual({ [ID]: { item: real, name: NAME } })
    await call(dm, 'loot_give', { p_id: L, p_uid: uid, p_qty: null, p_coins: null, p_to: { character: bobChar }, p_name: 'Unidentified magic item (Greatsword)', p_stack: false, p_format: 1 })
    // everything Bob's app can ask for
    const seen = JSON.stringify([await stash(bob), await call(bob, 'party_state'), await call(bob, 'get_character', { p_id: bobChar }), await call(bob, 'get_campaign', { p_id: camp }), await call(bob, 'get_party_sheet', { p_character: annChar })])
    expect(seen).not.toMatch(/flame/i); expect(await stash(bob)).not.toHaveProperty('unidentified')
    await expect(as(db, bob, 'select * from private.unidentified_items')).rejects.toThrow(/permission denied/)
  })
  it('tell the player only once the sheet says they have been identified', async () => {
    await say()
    await expect(identify(ann, annChar, 'v')).rejects.toThrow('no_permission')
    expect(await identify(ann, annChar)).toBe(NAME)
    const [a, b] = await inv(ann, annChar)
    expect(a).toEqual({ uid: 'u', qty: 1, notes: 'warm', ...real }); expect(b.unid.id).toBe(ID)
    expect(await history(bob)).toContain(`Identified Unidentified magic item (Greatsword): ${NAME}`)
    await expect(identify(ann, annChar)).rejects.toThrow('gone')
    await expect(identify(bob, annChar, 'v')).rejects.toThrow('not_found')
  })
  it('leave it open when the DM has not said', async () => {
    expect(await identify(ann, annChar)).toBeNull(); expect((await inv(ann, annChar))[0].unid.done).toBe(true)
    await say(); await say(null); expect(await identify(ann, annChar)).toBeNull()
  })
  it('are for the DM to set, and only as an item', async () => {
    await expect(say(real, ann)).rejects.toThrow('not_found')
    for (const x of [{}, { itemId: 3 }, { itemId: 'a', uid: 'b' }, { custom: { name: 'x' } }, { custom: { id: 'c', name: 'x', type: 'gear' }, qty: 3 }, []]) await expect(say(x)).rejects.toThrow('bad_data')
    await say({ custom: { id: 'c1', name: 'Hum', type: 'ring' } })
  })
  it('can be identified by the DM anywhere, on a sheet, with the party and in loot', async () => {
    await say(); expect(await identify(dm, annChar, 'v')).toBe(NAME)
    await call(dm, 'party_add', { p_campaign: camp, p_items: [sword()], p_to: {}, p_name: 'x', p_stack: false })
    await call(dm, 'save_loot', { p_campaign: camp, p_id: L, p_name: 'Crypt', p_shown: false })
    for (let i = 0; i < 2; i++) await call(dm, 'loot_add', { p_id: L, p_items: [sword()], p_coins: null, p_stack: false })
    let s = await stash(); const party = s.items[0].items[0].uid, loot = s.loot[0].items[1][0].uid
    await expect(identify(ann, null, party)).rejects.toThrow('not_found')
    await identify(dm, null, party); const before = await history(); await identify(dm, null, loot)
    expect(await history()).toEqual(before) // loot nobody has seen isn't news
    s = await stash(); expect(s.items[0].items[0]).toMatchObject(real); expect(s.loot[0].items.map((g: any) => !!g[0].unid)).toEqual([true, false])
  })
  it('stay offered as they are when they turn out to be something', async () => {
    await say()
    await call(ann, 'send_gift', { p_id: crypto.randomUUID(), p_character: annChar, p_to: bobChar, p_uid: 'u', p_qty: null, p_coins: null, p_name: 'Sword', p_stack: false, p_format: 1 })
    await identify(ann, annChar)
    const g = (await call(bob, 'party_state'))[0].gifts[0]
    expect(await call(bob, 'answer_gift', { p_gift: g.id, p_answer: 'accept', p_format: 1 })).toBe('done')
    expect((await inv(bob, bobChar))[0]).toMatchObject({ ...real, notes: 'warm' })
  })
  it('make room by dropping only those whose item is gone', async () => {
    await say()
    await db.query(`insert into private.unidentified_items (campaign_id, id, item, name, created_at) select $1, 'filler-' || i, '{"itemId":"a"}', 'x', now() - interval '2 days' from generate_series(1, 300) i`, [camp])
    await db.query(`update private.unidentified_items set created_at = now() - interval '3 days' where campaign_id = $1 and id = $2`, [camp, ID])
    await say(real, dm, 'another-one')
    expect(Object.keys((await stash()).unidentified).sort()).toEqual(['another-one', ID])
  })
})
