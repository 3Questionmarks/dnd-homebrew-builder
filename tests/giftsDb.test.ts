import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, makeDb, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, stranger: string, camp: string, code: string, annChar: string, bobChar: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = <T = any>(who: string | null, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<T>
const INV = [
  { uid: 'rope', itemId: 'rope', qty: 3 },
  { uid: 'bag', itemId: 'backpack', qty: 1, equipped: true },
  { uid: 'gem', custom: { id: 'c', name: 'Gem', type: 'gear' }, qty: 2, in: 'bag' },
  { uid: 'sword', itemId: 'longsword', qty: 1, attuned: true, equipped: true },
]
const newChar = async (who: string, name: string, extra = {}) => {
  const id = crypto.randomUUID()
  await call(who, 'create_character', { p_id: id, p_data: { name, inventory: INV, currency: { gp: 10 }, ...extra }, p_history: {}, p_pictures: {}, p_format: 1 })
  return id
}
const row = (who: string, id: string) => call(who, 'get_character', { p_id: id })
const data = async (who: string, id: string) => (await row(who, id)).data
const save = async (who: string, id: string, change: (d: any) => object) => { const r = await row(who, id); return call(who, 'save_character', { p_id: id, p_base: r.version, p_data: { ...r.data, ...change(r.data) }, p_history: {}, p_pictures: {}, p_format: 1 }) }
const offer = async (what: { uid?: string; qty?: number; coins?: object }, { who = ann, from = annChar, to = bobChar, id = crypto.randomUUID() } = {}) => {
  await call(who, 'send_gift', { p_id: id, p_character: from, p_to: to, p_uid: what.uid ?? null, p_qty: what.qty ?? null, p_coins: what.coins ?? null, p_name: what.uid ?? 'Coins', p_stack: true, p_format: 1 })
  return id
}
const answer = (who: string, id: string, a = 'accept') => call<string>(who, 'answer_gift', { p_gift: id, p_answer: a, p_format: 1 })
const state = async (who: string) => (await call(who, 'party_state')).find((c: any) => c.id === camp)
const gifts = async (who: string) => (await state(who)).gifts as any[]
const history = async () => (await state(dm)).events.filter((e: any) => ['item', 'gold'].includes(e.kind)).map((e: any) => `${e.name}: ${e.text}`)
const count = async (item: string) => { const all = [...(await data(ann, annChar)).inventory, ...(await data(bob, bobChar)).inventory]; return all.filter((e: any) => e.itemId === item).reduce((k: number, e: any) => k + e.qty, 0) }

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  const k = ++n
  ;[dm, ann, bob, stranger] = await Promise.all(['dm', 'ann', 'bob', 'str'].map((x) => signUp(db, `${x}${k}g`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Gifts' })
  code = (await call(dm, 'party_state'))[0].invite
  annChar = await newChar(ann, 'Vex'); bobChar = await newChar(bob, 'Bix')
  await call(ann, 'join_campaign', { p_code: code, p_character: annChar }); await call(bob, 'join_campaign', { p_code: code, p_character: bobChar })
})

it('something unfinished goes with its project', async () => {
  const project = { id: 'w', name: 'Blade', kind: 'craft', hours: 40, done: 10, by: 'iw', materials: [{ id: 'm', name: 'Steel', qty: 4, have: 1 }] }, thing = { uid: 'iw', itemId: 'unfinished', qty: 1, project }
  await save(ann, annChar, (d) => ({ inventory: [...d.inventory, thing] }))
  // work done on it after it was offered calls the offer off
  const early = await offer({ uid: 'iw' })
  await save(ann, annChar, (d) => ({ inventory: d.inventory.map((e: any) => (e.uid === 'iw' ? { ...e, project: { ...project, done: 15 } } : e)) }))
  expect(await answer(bob, early)).toBe('gone')
  expect(await answer(bob, await offer({ uid: 'iw' }))).toBe('done')
  const got = (await data(bob, bobChar)).inventory.find((e: any) => e.project)
  expect(got.project).toEqual({ ...project, done: 15 }); expect(got.uid).not.toBe('iw')
  expect((await data(ann, annChar)).inventory.some((e: any) => e.project)).toBe(false)
})

describe('offering', () => {
  it("leaves it with the giver until it's accepted, and only the two of them are told", async () => {
    await offer({ uid: 'rope', qty: 2 })
    expect(await count('rope')).toBe(6)
    expect(await gifts(bob)).toMatchObject([{ from: annChar, to: bobChar, name: 'rope', coins: null, items: [{ uid: 'rope', qty: 2 }] }])
    expect(await gifts(ann)).toHaveLength(1); expect(await gifts(dm)).toEqual([])
    expect((await data(ann, annChar)).inventory).toEqual(INV)
  })
  it('sent again after a lost reply is one offer', async () => {
    const id = await offer({ uid: 'rope' }); await offer({ uid: 'rope' }, { id })
    expect(await gifts(bob)).toHaveLength(1)
  })
  it("can't promise more than there is", async () => {
    await offer({ uid: 'rope', qty: 2 })
    await expect(offer({ uid: 'rope', qty: 2 })).rejects.toThrow('already_offered')
    await offer({ uid: 'rope', qty: 1 })
    await expect(offer({ uid: 'sword', qty: 2 })).rejects.toThrow('not_enough')
    await expect(offer({ coins: { gp: 11 } })).rejects.toThrow('not_enough')
  })
  it("is refused for others' characters, people outside the campaign and nonsense", async () => {
    const away = await newChar(stranger, 'Away')
    await expect(offer({ uid: 'rope' }, { who: bob })).rejects.toThrow('not_found')
    await expect(offer({ uid: 'rope' }, { who: dm })).rejects.toThrow('not_found')
    await expect(offer({ uid: 'rope' }, { to: away })).rejects.toThrow('not_found')
    await expect(offer({ uid: 'rope' }, { to: annChar })).rejects.toThrow('not_found')
    await expect(offer({ uid: 'nope' })).rejects.toThrow('gone')
    await expect(offer({})).rejects.toThrow()
    for (const q of [0, -1]) await expect(offer({ uid: 'rope', qty: q })).rejects.toThrow('bad_data')
    for (const c of [{ gp: -5 }, { gp: 1.5 }, {}]) await expect(offer({ coins: c })).rejects.toThrow('bad_data')
    await expect(offer({ uid: 'rope', coins: { gp: 1 } })).rejects.toThrow('bad_data')
    expect(await gifts(bob)).toEqual([])
  })
})

describe('answering', () => {
  it('accepting moves it in one step, onto the same stack', async () => {
    const id = await offer({ uid: 'rope', qty: 2 })
    expect(await answer(bob, id)).toBe('done')
    expect((await data(ann, annChar)).inventory[0].qty).toBe(1)
    expect((await data(bob, bobChar)).inventory).toHaveLength(INV.length); expect((await data(bob, bobChar)).inventory[0].qty).toBe(5)
    expect(await gifts(ann)).toEqual([]); expect(await history()).toEqual(['Vex: Gave 2 × rope to Bix'])
  })
  it('accepted on two devices at once, it moves once', async () => {
    const id = await offer({ uid: 'rope' })
    expect((await Promise.all([answer(bob, id), answer(bob, id)])).sort()).toEqual(['done', 'gone'])
    expect(await count('rope')).toBe(6); expect((await data(bob, bobChar)).inventory[0].qty).toBe(6)
  })
  it("a bag goes with what's in it, not worn any more", async () => {
    await answer(bob, await offer({ uid: 'bag' })); await answer(bob, await offer({ uid: 'sword' }))
    const inv = (await data(bob, bobChar)).inventory.slice(INV.length)
    expect(inv.map((e: any) => e.itemId ?? e.custom.name)).toEqual(['backpack', 'Gem', 'longsword'].filter((x) => inv.some((e: any) => (e.itemId ?? e.custom.name) === x)))
    const bag = inv.find((e: any) => e.itemId === 'backpack'), gem = inv.find((e: any) => e.custom)
    expect(gem.in).toBe(bag.uid); expect(bag.equipped).toBeUndefined()
    expect((await data(ann, annChar)).inventory.map((e: any) => e.uid)).toEqual(['rope'])
  })
  it('coins move too', async () => {
    await answer(bob, await offer({ coins: { gp: 4 } }))
    expect((await data(ann, annChar)).currency.gp).toBe(6); expect((await data(bob, bobChar)).currency.gp).toBe(14)
    expect(await history()).toEqual(['Vex: Gave 4 GP to Bix'])
  })
  it('declining or taking it back moves nothing', async () => {
    expect(await answer(bob, await offer({ uid: 'rope' }), 'decline')).toBe('done')
    expect(await answer(ann, await offer({ uid: 'rope' }), 'withdraw')).toBe('done')
    expect((await data(ann, annChar)).inventory).toEqual(INV); expect((await data(bob, bobChar)).inventory).toEqual(INV)
    expect(await history()).toEqual(['Bix: Turned down 3 × rope from Vex'])
  })
  it('only the one it was offered to can accept, and only the giver can take it back', async () => {
    const id = await offer({ uid: 'rope' })
    for (const who of [ann, dm, stranger]) await expect(answer(who, id)).rejects.toThrow('not_found')
    for (const who of [bob, dm]) await expect(answer(who, id, 'withdraw')).rejects.toThrow('not_found')
    await expect(answer(bob, id, 'steal')).rejects.toThrow('bad_data')
    expect(await gifts(bob)).toHaveLength(1)
  })
  it('what was changed, used up or spent since is not taken', async () => {
    const edited = await offer({ uid: 'sword' }), used = await offer({ uid: 'rope' }), spent = await offer({ coins: { gp: 10 } }), filled = await offer({ uid: 'bag' })
    await save(ann, annChar, (d) => ({ currency: { gp: 9 }, inventory: [...d.inventory.map((e: any) => (e.uid === 'sword' ? { ...e, edits: { damage: '99d12' } } : e.uid === 'rope' ? { ...e, qty: 1 } : e)), { uid: 'x', itemId: 'anvil', qty: 1, in: 'bag' }] }))
    for (const id of [edited, used, spent, filled]) expect(await answer(bob, id)).toBe('gone')
    expect((await data(bob, bobChar)).inventory).toEqual(INV); expect((await data(bob, bobChar)).currency.gp).toBe(10)
    expect((await data(ann, annChar)).inventory).toHaveLength(5); expect(await gifts(bob)).toEqual([])
  })
  it('wearing it since makes no difference', async () => {
    const id = await offer({ uid: 'sword' })
    await save(ann, annChar, (d) => ({ inventory: d.inventory.map((e: any) => ({ ...e, equipped: false, attuned: false })) }))
    expect(await answer(bob, id)).toBe('done')
  })
  it('leaving the campaign ends the offers and keeps the things', async () => {
    const id = await offer({ uid: 'rope' })
    await call(ann, 'leave_campaign', { p_character: annChar })
    expect(await gifts(bob)).toEqual([]); expect(await answer(bob, id)).toBe('gone')
    expect((await data(ann, annChar)).inventory).toEqual(INV)
  })
})

describe('who to take from', () => {
  it('is kept for each character, and only sent to its player', async () => {
    await call(bob, 'set_gift_from', { p_character: bobChar, p_from: { [ann]: 'auto' } })
    const of = async (who: string) => (await state(who)).members.find((m: any) => m.character === bobChar).gift_from
    expect(await of(bob)).toEqual({ [ann]: 'auto' }); expect(await of(ann)).toBeNull(); expect(await of(dm)).toBeNull()
    await expect(call(ann, 'set_gift_from', { p_character: bobChar, p_from: {} })).rejects.toThrow('not_found')
    await expect(call(bob, 'set_gift_from', { p_character: bobChar, p_from: { [ann]: 'yes' } })).rejects.toThrow('bad_data')
  })
  it("isn't on the sheet others open", async () => {
    await save(bob, bobChar, () => ({ settings: { gifts: { mode: 'auto' }, uiColors: {}, xp: 5 } }))
    expect((await call(ann, 'get_party_sheet', { p_character: bobChar })).data.settings).toEqual({ xp: 5 })
  })
})

it('the app only reaches gifts through its functions', async () => {
  await expect(as(db, ann, 'select * from private.gifts')).rejects.toThrow(/permission denied/)
  await expect(as(db, ann, `select private.split_out('{}', 'x', 1)`)).rejects.toThrow(/permission denied/)
  await expect(call(null, 'party_state')).rejects.toThrow()
  await expect(call(null, 'answer_gift', { p_gift: crypto.randomUUID(), p_answer: 'accept', p_format: 1 })).rejects.toThrow(/permission denied/)
})
