import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { everyoneMay, makeDb, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, camp: string, annChar: string, bobChar: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = <T = any>(who: string, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<T>
const newChar = async (who: string, name: string, extra = {}, pictures = {}) => {
  const id = crypto.randomUUID()
  await call(who, 'create_character', { p_id: id, p_data: { name, inventory: [{ uid: 'rope', itemId: 'rope', qty: 3 }], currency: { gp: 10 }, ...extra }, p_history: {}, p_pictures: pictures, p_format: 1 })
  return id
}
const state = async (who: string) => (await call(who, 'party_state')).find((c: any) => c.id === camp)
const gifts = async (who: string) => (await state(who)).gifts as any[]
const stash = (who = dm) => call(who, 'get_party_stash', { p_campaign: camp })
/** Who carries what: "name×qty". */
const carried = async () => Object.fromEntries((await stash()).items.map((i: any) => [i.carrier === annChar ? 'ann' : i.carrier === bobChar ? 'bob' : i.base ? 'base' : 'nobody', i.items[0].qty]))
const coins = async () => Object.fromEntries((await stash()).purses.map((p: any) => [p.carrier === annChar ? 'ann' : p.carrier === bobChar ? 'bob' : 'nobody', p.coins.gp]))
const add = (who: string, to: object, qty = 5) => call(who, 'party_add', { p_campaign: camp, p_items: [{ uid: 'x', itemId: 'torch', qty }], p_to: to, p_name: 'Torch', p_stack: true })
const move = (who: string, item: string, to: object, qty: number | null = null) => call(who, 'party_move', { p_item: item, p_qty: qty, p_to: to, p_name: 'Torch', p_stack: true })
const gold = (who: string, from: object, to: object[]) => call(who, 'party_gold', { p_campaign: camp, p_from: from, p_to: to, p_format: 1 })
const answer = (who: string, id: string, a = 'accept') => call<string>(who, 'answer_gift', { p_gift: id, p_answer: a, p_format: 1 })

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  const k = ++n
  ;[dm, ann, bob] = await Promise.all(['dm', 'ann', 'bob'].map((x) => signUp(db, `${x}${k}p`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Party' })
  await everyoneMay(db, dm, camp)
  const code = (await call(dm, 'party_state'))[0].invite
  annChar = await newChar(ann, 'Vex', { portrait: { img: 'imgportrait1', orig: 'imgoriginal1' } }, { imgportrait1: 'abc.png', imgother1: 'other.png' }); bobChar = await newChar(bob, 'Bix')
  await call(ann, 'join_campaign', { p_code: code, p_character: annChar }); await call(bob, 'join_campaign', { p_code: code, p_character: bobChar })
})

describe('the party screen', () => {
  const vex = async (who: string) => (await state(who)).members.find((m: any) => m.character === annChar)
  it('shows coins only to those who may see them', async () => {
    expect((await vex(bob)).coins).toEqual({ gp: 10 }); expect((await vex(dm)).coins).toEqual({ gp: 10 })
    await call(ann, 'set_visibility', { p_character: annChar, p_visibility: { coins: 'dm' } })
    expect((await vex(bob)).coins).toBeNull(); expect((await vex(dm)).coins).toEqual({ gp: 10 }); expect((await vex(ann)).coins).toEqual({ gp: 10 })
    await call(ann, 'set_visibility', { p_character: annChar, p_visibility: { coins: 'me' } })
    expect((await vex(dm)).coins).toBeNull(); expect((await vex(ann)).coins).toEqual({ gp: 10 })
  })
  it('says where the portrait is, and no other picture', async () => {
    expect((await vex(bob)).portrait).toEqual({ img: 'imgportrait1', file: 'abc.png' })
    expect((await state(bob)).members.find((m: any) => m.character === bobChar).portrait).toBeNull()
    expect(JSON.stringify(await state(bob))).not.toMatch(/other\.png|imgoriginal1/)
  })
})

describe('asking someone to carry an item', () => {
  it('leaves it where it is until they accept', async () => {
    await add(ann, { carrier: annChar }); const item = (await stash()).items[0].id
    await move(ann, item, { carrier: bobChar }, 2)
    expect(await carried()).toEqual({ ann: 5 })
    const [g] = await gifts(bob); expect(g).toMatchObject({ from: annChar, to: bobChar, name: 'Torch', carry: true, items: [{ qty: 2 }] }); expect(await gifts(ann)).toHaveLength(1); expect(await gifts(dm)).toEqual([])
    expect(await answer(bob, g.id)).toBe('done')
    expect(await carried()).toEqual({ ann: 3, bob: 2 }); expect(await gifts(bob)).toEqual([])
    // it's still the party's, not Bix's own
    expect((await call(bob, 'get_character', { p_id: bobChar })).data.inventory).toHaveLength(1)
    expect((await state(dm)).events[0]).toMatchObject({ name: 'Bix', text: '2 × Torch: now carrying it for the party' })
  })
  it('can be turned down or taken back, by the right player', async () => {
    await add(ann, { carrier: annChar }); const item = (await stash()).items[0].id
    await move(ann, item, { carrier: bobChar }); let [g] = await gifts(bob)
    await expect(answer(ann, g.id)).rejects.toThrow('not_found'); await expect(answer(dm, g.id)).rejects.toThrow('not_found'); await expect(answer(bob, g.id, 'withdraw')).rejects.toThrow('not_found')
    await expect(move(ann, item, { carrier: bobChar }, 1)).rejects.toThrow('already_offered')
    expect(await answer(bob, g.id, 'decline')).toBe('done'); expect((await state(dm)).events[0].text).toBe('Turned down carrying 5 × Torch for the party, asked by Vex')
    await move(ann, item, { carrier: bobChar }); [g] = await gifts(bob)
    expect(await answer(ann, g.id, 'withdraw')).toBe('done'); expect(await answer(bob, g.id)).toBe('gone'); expect(await carried()).toEqual({ ann: 5 })
  })
  it('new things wait with nobody, and your own with you', async () => {
    await add(ann, { carrier: bobChar }); expect(await carried()).toEqual({ nobody: 5 })
    await answer(bob, (await gifts(bob))[0].id); expect(await carried()).toEqual({ bob: 5 })
    await call(ann, 'party_give', { p_character: annChar, p_uid: 'rope', p_qty: 1, p_to: { carrier: bobChar }, p_name: 'Rope', p_stack: true, p_format: 1 })
    expect(await carried()).toEqual({ bob: 5, ann: 1 }); expect((await call(ann, 'get_character', { p_id: annChar })).data.inventory[0].qty).toBe(2)
    await answer(bob, (await gifts(bob))[0].id); expect((await stash()).items.filter((i: any) => i.carrier === bobChar)).toHaveLength(2)
  })
  it('ends with the item, and never moves more than there is', async () => {
    await add(ann, { carrier: annChar }); const item = (await stash()).items[0].id
    await move(ann, item, { carrier: bobChar }, 4); const [g] = await gifts(bob)
    await call(ann, 'party_remove', { p_item: item, p_qty: 2, p_name: 'Torch' })
    expect(await answer(bob, g.id)).toBe('gone'); expect(await carried()).toEqual({ ann: 3 })
    await move(ann, item, { carrier: bobChar }); await call(ann, 'party_remove', { p_item: item, p_qty: null, p_name: 'Torch' })
    expect(await gifts(bob)).toEqual([])
  })
  it("doesn't ask for the DM, for yourself or for a base", async () => {
    await add(dm, { carrier: bobChar }); await add(ann, { carrier: annChar }); await add(ann, {})
    expect(await gifts(bob)).toEqual([]); expect(await carried()).toEqual({ ann: 5, bob: 5, nobody: 5 })
  })
})

describe('asking someone to carry gold', () => {
  it('moves it once they accept', async () => {
    await gold(ann, { new: true }, [{ carrier: bobChar, coins: { gp: 50 } }]); expect(await coins()).toEqual({ nobody: 50 })
    await answer(bob, (await gifts(bob))[0].id); expect(await coins()).toEqual({ bob: 50 })
    await gold(ann, { character: annChar }, [{ carrier: bobChar, coins: { gp: 4 } }]); expect(await coins()).toEqual({ bob: 50, ann: 4 })
    const [g] = await gifts(bob); expect(g).toMatchObject({ carry: true, coins: { gp: 4 }, items: null })
    await answer(bob, g.id); expect(await coins()).toEqual({ bob: 54 }); expect((await call(ann, 'get_character', { p_id: annChar })).data.currency.gp).toBe(6)
  })
  it('stays put when they decline or it has been spent', async () => {
    await gold(ann, { new: true }, [{ carrier: annChar, coins: { gp: 20 } }])
    await gold(ann, { carrier: annChar }, [{ carrier: bobChar, coins: { gp: 15 } }]); expect(await coins()).toEqual({ ann: 20 })
    await gold(ann, { carrier: annChar }, [{ spent: true, coins: { gp: 10 } }])
    expect(await answer(bob, (await gifts(bob))[0].id)).toBe('gone'); expect(await coins()).toEqual({ ann: 10 })
  })
})
