import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, makeDb, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, stranger: string, camp: string, annChar: string, bobChar: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = <T = any>(who: string | null, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<T>
const version: Record<string, number> = {}
const newChar = async (who: string, name: string) => {
  const id = crypto.randomUUID()
  version[id] = (await call(who, 'create_character', { p_id: id, p_data: { name }, p_history: {}, p_pictures: {}, p_format: 1 })).version
  return id
}
const saveAs = async (who: string, id: string, data: object) => {
  const r = await call(who, 'save_character', { p_id: id, p_base: version[id], p_data: { name: id === annChar ? 'Ann' : 'Bob', ...data }, p_history: {}, p_pictures: {}, p_format: 1 })
  expect(r.version).toBeGreaterThan(version[id])
  version[id] = r.version
}
const HASTE = { name: 'Haste', effect: 'hasted', rounds: 10 }
const group = () => crypto.randomUUID()
const on = (id: string) => ({ activeEffects: ['concentrating'], concentratingOn: { id, name: 'Haste' } })
const send = (who: string, from: string | null, to: string[], what: object, g = group(), conc = false) =>
  call(who, 'send_casts', { p_campaign: camp, p_caster: from, p_group: g, p_to: to, p_what: what, p_concentration: conc, p_format: 1 }).then(() => g)
const answer = (who: string, id: string, a = 'apply', device = 'pc') => call<boolean>(who, 'answer_cast', { p_cast: id, p_answer: a, p_device: device })
const state = async (who: string) => (await call(who, 'party_state')).find((c: any) => c.id === camp)
const casts = async (who: string) => (await state(who)).casts as any[]
const history = async () => (await state(dm)).events.filter((e: any) => e.kind === 'cast').map((e: any) => e.text).reverse()
/** Bob has Ann's Haste on his saved sheet. */
const hasted = async () => {
  const g = group()
  await saveAs(ann, annChar, on(g))
  await send(ann, annChar, [bobChar], HASTE, g, true)
  const [x] = await casts(bob)
  expect(await answer(bob, x.id)).toBe(true)
  await saveAs(bob, bobChar, { activeEffects: ['hasted'], effectFrom: [{ uid: x.id, on: 'e:hasted', by: 'Ann' }] })
  return { g, id: x.id as string }
}

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  n++
  ;[dm, ann, bob, stranger] = await Promise.all(['dm', 'ann', 'bob', 'out'].map((x) => signUp(db, `${x}${n}user`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Test' })
  const code = (await call(dm, 'party_state'))[0].invite
  annChar = await newChar(ann, 'Ann'); bobChar = await newChar(bob, 'Bob')
  await call(ann, 'join_campaign', { p_code: code, p_character: annChar }); await call(bob, 'join_campaign', { p_code: code, p_character: bobChar })
})

describe('sending a cast', () => {
  it('waits for the ally, and only they and the caster are sent it', async () => {
    await send(ann, annChar, [bobChar], { name: 'Cure Wounds', heal: 7 })
    expect(await casts(bob)).toMatchObject([{ to: bobChar, from: annChar, by: 'Ann', status: 'waiting', mine: false, what: { heal: 7 } }])
    expect(await casts(ann)).toMatchObject([{ mine: true, status: 'waiting' }])
    expect(await casts(dm)).toEqual([])
    expect(await history()).toEqual(['Cure Wounds on Bob: 7 healing'])
  })
  it('sent twice with the same id is cast once', async () => {
    const g = await send(ann, annChar, [bobChar], { name: 'Cure Wounds', heal: 7 })
    await send(ann, annChar, [bobChar], { name: 'Cure Wounds', heal: 7 }, g)
    expect(await casts(bob)).toHaveLength(1)
    expect(await history()).toHaveLength(1)
  })
  it("is refused for someone else's character, people outside the campaign and nonsense", async () => {
    const w = { name: 'X', heal: 1 }, away = await newChar(stranger, 'Away')
    await expect(send(ann, bobChar, [annChar], w)).rejects.toThrow('not_found')
    await expect(send(ann, null, [bobChar], w)).rejects.toThrow('not_found')
    await expect(send(stranger, null, [bobChar], w)).rejects.toThrow('not_found')
    await expect(send(ann, annChar, [away], w)).rejects.toThrow('not_found')
    await expect(send(ann, annChar, [bobChar, bobChar], w)).rejects.toThrow('not_found')
    for (const bad of [{}, { name: 'X' }, { name: 'X', heal: -5 }, { name: 'X', heal: '5' }, { name: 'X', heal: 1.5 }, { name: 'X', heal: 1, other: 1 }, { heal: 5 }, { name: 'X', effect: 5 }]) await expect(send(ann, annChar, [bobChar], bad), JSON.stringify(bad)).rejects.toThrow('bad_data')
    expect(await casts(bob)).toEqual([])
  })
  it('works for the DM without a character', async () => {
    const g = await send(dm, null, [annChar, bobChar], HASTE)
    expect(await casts(ann)).toMatchObject([{ from: null, by: 'The DM' }])
    await call(dm, 'end_casts', { p_group: g })
    expect(await casts(ann)).toEqual([])
    expect(await history()).toEqual(['Haste on Ann, Bob', 'Ended Haste on Ann, Bob'])
  })
})

describe('taking a cast', () => {
  it('lets one browser apply it, which may ask again', async () => {
    await send(ann, annChar, [bobChar], { name: 'Cure Wounds', heal: 7 })
    const [x] = await casts(bob)
    expect(await answer(ann, x.id)).toBe(false)
    const both = await Promise.all([answer(bob, x.id, 'apply', 'pc'), answer(bob, x.id, 'apply', 'phone')])
    expect(both.filter(Boolean)).toHaveLength(1)
    expect(await answer(bob, x.id, 'apply', both[0] ? 'pc' : 'phone')).toBe(true)
    expect(await answer(bob, x.id, 'apply', both[0] ? 'phone' : 'pc')).toBe(false)
    expect(await casts(bob)).toEqual([])
    expect(await casts(ann)).toEqual([]) // healing is done at once: nothing to end
  })
  it('can be turned down, or undone afterwards', async () => {
    await send(ann, annChar, [bobChar], { name: 'Hold Person', condition: 'paralyzed' })
    await send(ann, annChar, [bobChar], HASTE)
    const [a, b] = await casts(bob)
    expect(await answer(bob, a.id, 'decline')).toBe(true)
    expect(await answer(bob, a.id)).toBe(false)
    await answer(bob, b.id)
    expect((await casts(ann)).map((x) => x.status)).toEqual(['applied'])
    expect(await answer(bob, b.id, 'undo')).toBe(true)
    expect(await answer(bob, b.id)).toBe(false)
    expect(await casts(ann)).toEqual([])
    expect(await history()).toEqual(['Hold Person on Bob', 'Haste on Bob', 'Turned down Hold Person from Ann', 'Undid Haste from Ann'])
  })
})

describe('concentration', () => {
  it('has to be on this cast, in the saved sheet', async () => {
    await expect(send(ann, annChar, [bobChar], HASTE, group(), true)).rejects.toThrow('cant_concentrate')
    await saveAs(ann, annChar, on(group()))
    await expect(send(ann, annChar, [bobChar], HASTE, group(), true)).rejects.toThrow('cant_concentrate')
  })
  it('ending takes it off the ally, and other saves leave it', async () => {
    const { g, id } = await hasted()
    await saveAs(ann, annChar, { ...on(g), hp: { current: 3 } })
    expect((await state(bob)).over).toEqual({})
    await saveAs(ann, annChar, { concentratingOn: { id: g, name: 'Haste' }, activeEffects: [] })
    expect((await state(bob)).over).toEqual({ [bobChar]: [id] })
    expect(await casts(ann)).toEqual([])
    await saveAs(bob, bobChar, {})
    expect((await state(bob)).over).toEqual({})
    expect(await history()).toEqual(['Haste on Bob', 'Stopped concentrating on Haste: it ended on Bob'])
  })
  it('on something new ends the old one, and what still waited never arrives', async () => {
    const g = group(), next = group()
    await saveAs(ann, annChar, on(g)); await send(ann, annChar, [bobChar], HASTE, g, true)
    const [x] = await casts(bob)
    await saveAs(ann, annChar, on(next)); await send(ann, annChar, [annChar], HASTE, next, true)
    expect(await casts(bob)).toEqual([])
    expect(await answer(bob, x.id)).toBe(false)
    expect((await casts(ann)).map((c) => c.group)).toEqual([next])
  })
  it("ends when the DM's edit stops it, and when the caster leaves", async () => {
    await hasted()
    expect((await call(dm, 'edit_party_sheet', { p_character: annChar, p_base: version[annChar], p_set: { activeEffects: [] }, p_unset: [], p_summary: 'x', p_format: 1 })).version).toBeTruthy()
    expect(Object.keys((await state(bob)).over)).toEqual([bobChar])
    version[annChar]++
    await saveAs(bob, bobChar, {})
    const { id } = await hasted()
    await call(ann, 'leave_campaign', { p_character: annChar })
    expect((await state(bob)).over).toEqual({ [bobChar]: [id] })
  })
})

it('ending it by hand is for the caster or the DM, and can be for one of them', async () => {
  const g = await send(ann, annChar, [annChar, bobChar], { name: 'Bardic Inspiration', effect: 'inspired', die: 8 })
  await expect(call(bob, 'end_casts', { p_group: g })).rejects.toThrow('not_found')
  await call(ann, 'end_casts', { p_group: g, p_target: bobChar })
  expect((await casts(ann)).filter((x) => x.mine).map((x) => x.to)).toEqual([annChar])
  await call(dm, 'end_casts', { p_group: g })
  expect(await casts(ann)).toEqual([])
})

it("the caster sees it's over when it runs out on the ally's sheet; a hand-set effect isn't a cast", async () => {
  await hasted()
  expect(await casts(ann)).toHaveLength(1)
  await saveAs(bob, bobChar, { effectFrom: [{ uid: 'self:e:hasted', on: 'e:hasted', by: '' }] })
  expect(await casts(ann)).toEqual([])
  expect((await state(bob)).over).toEqual({})
})

it('keeps the casts out of reach except through these functions', async () => {
  await expect(as(db, ann, 'select * from private.casts')).rejects.toThrow('permission denied')
  for (const [fn, args] of [['answer_cast', { p_cast: group(), p_answer: 'apply', p_device: 'x' }], ['end_casts', { p_group: group() }]] as const) await expect(call(null, fn, args)).rejects.toThrow('permission denied')
  const open = await db.query<{ f: string }>(`select p.proname as f from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'execute') order by 1`)
  expect(open.rows.map((r) => r.f)).toEqual(['may_add_music', 'may_add_picture', 'may_hear_music', 'may_listen', 'may_remove_music', 'may_see_picture'])
})
