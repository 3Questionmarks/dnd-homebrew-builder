import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, makeDb, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, camp: string, annChar: string, bobChar: string, L: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = <T = any>(who: string, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<T>
const stash = (who = dm) => call(who, 'get_party_stash', { p_campaign: camp })
const inv = async (who: string, id: string) => (await call(who, 'get_character', { p_id: id })).data.inventory
const history = async (who = dm) => (await call(who, 'party_state'))[0].events.map((e: any) => e.text)
const BAD = 'mark-bad-1', FINE = 'mark-fine-1', NAME = 'Potion of Poison', real = { itemId: 'potion_of_poison' }
const potion = (odd: string[] = [], qty = odd.length || 1, uid = 'u') => ({ uid, itemId: 'potion_of_healing', qty, ...(odd.length ? { odd } : {}) })
const newChar = async (who: string, name: string, inventory: object[]) => { const id = crypto.randomUUID(); await call(who, 'create_character', { p_id: id, p_data: { name, inventory, currency: { gp: 10 } }, p_history: {}, p_pictures: {}, p_format: 1 }); return id }
const say = () => call(dm, 'set_unidentified', { p_campaign: camp, p_id: BAD, p_item: real, p_name: NAME })
const reveal = (who: string, character: string | null, uid = 'u', mark = BAD, one = true) => call(who, 'reveal_item', { p_campaign: camp, p_character: character, p_uid: uid, p_tag: mark, p_one: one, p_name: 'Potion of Healing', p_format: 1 })
const loot = async (...items: object[]) => { await call(dm, 'save_loot', { p_campaign: camp, p_id: L, p_name: 'Crypt', p_shown: true }); for (const i of items) await call(dm, 'loot_add', { p_id: L, p_items: [i], p_coins: null, p_stack: true }) }

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  n++; L = crypto.randomUUID()
  ;[dm, ann, bob] = await Promise.all(['dm', 'ann', 'bob'].map((x) => signUp(db, `${x}${n}user`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Test' })
  const code = (await call(dm, 'party_state'))[0].invite
  annChar = await newChar(ann, 'Ann', [potion([BAD, FINE], 3)]); bobChar = await newChar(bob, 'Bob', [])
  for (const [u, x] of [[ann, annChar], [bob, bobChar]]) await call(u, 'join_campaign', { p_code: code, p_character: x })
  await say()
})

describe('items that look like other items', () => {
  it('stack with the real ones, and nothing sent to players says what they are', async () => {
    await loot(potion([FINE, FINE]), potion([BAD]), potion())
    const [[e], ...more] = (await stash()).loot[0].items
    expect(more).toEqual([]); expect(e).toMatchObject({ qty: 4, odd: [FINE, FINE, BAD] })
    await call(dm, 'loot_give', { p_id: L, p_uid: e.uid, p_qty: null, p_coins: null, p_to: { character: bobChar }, p_name: 'Potion of Healing', p_stack: true, p_format: 1 })
    const seen = JSON.stringify([await stash(bob), await call(bob, 'party_state'), await call(bob, 'get_character', { p_id: bobChar }), await call(bob, 'get_campaign', { p_id: camp }), await call(bob, 'get_party_sheet', { p_character: annChar })])
    expect(seen).not.toMatch(/poison/i); expect(await inv(bob, bobChar)).toMatchObject([{ qty: 4, odd: [FINE, FINE, BAD] }])
    await expect(as(db, bob, 'select private.reveal($1, $2, $3, true, null, $2)', ['[]', 'u', BAD])).rejects.toThrow(/permission denied/)
  })
  it('keep their marks through loot, the party, sheets and gifts, in part and whole', async () => {
    await loot(potion([BAD, FINE, 'mark-fine-2'], 5))
    const uid = (await stash()).loot[0].items[0][0].uid, to = (qty: number | null) => ({ p_qty: qty, p_name: 'x', p_stack: true, p_format: 1 })
    await call(dm, 'loot_give', { p_id: L, p_uid: uid, p_coins: null, p_to: {}, ...to(2) })
    await call(dm, 'loot_give', { p_id: L, p_uid: uid, p_coins: null, p_to: { character: bobChar }, ...to(null) })
    let s = await stash(); const [i] = s.items
    const count = (es: any[]) => es.flatMap((e) => e.odd ?? []).sort(), all = ['mark-fine-2', BAD, FINE].sort()
    expect(count([i.items[0], ...await inv(bob, bobChar)])).toEqual(all)
    await call(dm, 'party_take', { p_item: i.id, p_character: bobChar, ...to(1) })
    s = await stash(); expect(count([s.items[0].items[0], ...await inv(bob, bobChar)])).toEqual(all)
    await call(dm, 'party_take', { p_item: i.id, p_character: bobChar, ...to(null) })
    const [b] = await inv(bob, bobChar); expect(b.qty).toBe(5); expect(count([b])).toEqual(all)
    await call(bob, 'send_gift', { p_id: crypto.randomUUID(), p_character: bobChar, p_to: annChar, p_uid: b.uid, p_coins: null, ...to(2) })
    // one of the giver's is found out while the offer waits
    await reveal(bob, bobChar, b.uid, FINE)
    const g = (await call(ann, 'party_state'))[0].gifts[0]
    expect(await call(ann, 'answer_gift', { p_gift: g.id, p_answer: 'accept', p_format: 1 })).toBe('done')
    expect(count([...await inv(ann, annChar), ...await inv(bob, bobChar)])).toEqual([BAD, FINE, BAD, 'mark-fine-2'].sort())
    expect((await inv(ann, annChar))[0].qty + (await inv(bob, bobChar))[0].qty).toBe(8)
  })
  it('turn into what they are one piece at a time, and the rest keep their marks', async () => {
    const now = await reveal(ann, annChar), [e, x] = await inv(ann, annChar)
    expect(e).toEqual(potion([FINE], 2)); expect(x).toEqual({ uid: expect.stringMatching(/^p/), qty: 1, ...real }); expect(now).toEqual(x)
    expect(await history(bob)).toContain(`Potion of Healing was really ${NAME}`)
    await expect(reveal(ann, annChar)).rejects.toThrow('gone'); await expect(reveal(bob, annChar, 'u', FINE)).rejects.toThrow('not_found')
  })
  it('only lose their mark when they are what they look like, without any news', async () => {
    const before = await history(); expect(await reveal(ann, annChar, 'u', FINE)).toBeNull()
    expect(await inv(ann, annChar)).toEqual([potion([BAD], 3)]); expect(await history()).toEqual(before)
  })
  it('are for the DM to reveal in the party inventory, in loot and on a sheet', async () => {
    await loot(potion([BAD, FINE])); await call(dm, 'party_add', { p_campaign: camp, p_items: [potion([BAD, BAD])], p_to: {}, p_name: 'x', p_stack: true })
    let s = await stash(); const l = s.loot[0].items[0][0].uid, p = s.items[0].items[0].uid
    await expect(reveal(ann, null, p)).rejects.toThrow('not_found')
    expect(await reveal(dm, null, l, BAD, false)).toMatchObject(real); expect(await reveal(dm, null, p, BAD, false)).toMatchObject({ uid: p, qty: 2, ...real })
    s = await stash(); expect(s.loot[0].items).toMatchObject([[{ qty: 1, odd: [FINE] }], [{ qty: 1, ...real }]]); expect(s.items).toHaveLength(1); expect(s.items[0].items[0]).not.toHaveProperty('odd')
    expect(await reveal(dm, annChar)).toMatchObject(real)
    expect(await reveal(dm, annChar, 'u', FINE)).toBeNull(); expect((await inv(ann, annChar))[0].odd).toEqual([FINE])
  })
  it('stay worn and attuned to, with what they are kept while there is one', async () => {
    const x = await newChar(ann, 'Vex', [{ uid: 'a', itemId: 'plate', variant: 'plus_1', qty: 1, equipped: true, attuned: true, notes: 'cold', odd: [BAD] }])
    await call(ann, 'join_campaign', { p_code: (await call(dm, 'party_state'))[0].invite, p_character: x })
    await db.query(`insert into private.unidentified_items (campaign_id, id, item, name, created_at) select $1, 'filler-' || i, '{"itemId":"a"}', 'x', now() - interval '2 days' from generate_series(1, 300) i`, [camp])
    await db.query(`update private.unidentified_items set created_at = now() - interval '3 days' where campaign_id = $1 and id = $2`, [camp, BAD])
    await call(dm, 'set_unidentified', { p_campaign: camp, p_id: 'another-one', p_item: real, p_name: 'x' })
    expect(Object.keys((await stash()).unidentified).sort()).toEqual(['another-one', BAD])
    await reveal(ann, x, 'a', BAD, false)
    expect(await inv(ann, x)).toEqual([{ uid: 'a', qty: 1, equipped: true, attuned: true, notes: 'cold', ...real }])
  })
})
