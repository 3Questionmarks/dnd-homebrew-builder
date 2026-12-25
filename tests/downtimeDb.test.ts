import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { makeDb, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, camp: string, A: string, B: string, R = ''
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = (who: string, fn: string, args = {}): Promise<any> => rpc(db, who, fn, args)
const state = async (who = dm) => (await call(who, 'party_state')).find((c: any) => c.id === camp)
const now = async (who = dm) => (await state(who)).rests[0]
const newChar = async (who: string, name: string) => { const id = crypto.randomUUID(); await call(who, 'create_character', { p_id: id, p_data: { name }, p_history: {}, p_pictures: {}, p_format: 1 }); return id }
const start = async (who = dm, days = 5, extra = {}) => { R = crypto.randomUUID(); await call(who, 'start_rest', { p_campaign: camp, p_id: R, p_group: null, p_kind: 'downtime', p_hours: days * 24, p_hourly: false, p_fed: false, ...extra }) }
const ready = (who: string, c: string, plan: object = { rest: true, food: 'none' }, food: object[] | null = null) => call(who, 'ready_rest', { p_rest: R, p_character: c, p_ready: true, p_plan: plan, p_food: food })
const answer = (who: string, c: string, yes: boolean) => call(who, 'answer_rest', { p_rest: R, p_character: c, p_yes: yes })
const go = async (days: number | null, who = dm) => call(who, 'go_on_rest', { p_rest: R, p_from: (await now()).done, p_hours: days === null ? null : days * 24 })
/** What the last stretch said one of the characters chose, as its player's app gets it. */
const last = async (who: string, c: string) => (await state(who)).time.steps.at(-1)?.answers?.[c]
const rations = async () => (await call(dm, 'get_party_stash', { p_campaign: camp })).items.find((i: any) => i.items[0].itemId === 'rations')
const addFood = (qty: number) => call(dm, 'party_add', { p_campaign: camp, p_items: [{ uid: 'f', itemId: 'rations', qty }], p_to: {}, p_name: 'Rations', p_stack: true })

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  n++
  ;[dm, ann, bob] = await Promise.all(['dm', 'ann', 'bob'].map((x) => signUp(db, `${x}${n}user`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Test' })
  const code = (await call(dm, 'party_state'))[0].invite
  A = await newChar(ann, 'Ann'); B = await newChar(bob, 'Bob')
  for (const [u, x] of [[ann, A], [bob, B]]) await call(u, 'join_campaign', { p_code: code, p_character: x })
  await call(dm, 'save_party_time', { p_campaign: camp, p_on: true, p_clock: 36000, p_start: { year: 1, month: 0, day: 1 } })
  // their apps follow the clock from here
  for (const [u, x] of [[ann, A], [bob, B]]) { const s = await state(u); await call(u, 'save_character', { p_id: x, p_base: s.members.find((m: any) => m.character === x).version, p_data: { name: 'x', partyTime: { in: s.members.find((m: any) => m.character === x).time, step: s.time.step } }, p_history: {}, p_pictures: {}, p_format: 1 }) }
})

describe('starting downtime', () => {
  it('needs its own permission, and whole days', async () => {
    await expect(start(ann)).rejects.toThrow('no_permission')
    const role = (await call(dm, 'get_party_stash', { p_campaign: camp })).roles.find((r: any) => r.name === 'Timekeeper').id
    await call(dm, 'assign_role', { p_role: role, p_character: A, p_on: true })
    await start(ann)
    expect(await now()).toMatchObject({ kind: 'downtime', hours: 120, hourly: true, done: 0 })
    await call(ann, 'stop_rest', { p_rest: R })
    await expect(start(ann, 1.5)).rejects.toThrow('bad_data')
    await expect(start(ann, 3651)).rejects.toThrow('bad_data')
    expect((await state()).time.clock).toBe(36000)
  })
})

describe('going through it', () => {
  it('goes by whole days, and says what everyone chose with each stretch', async () => {
    await start(); await ready(ann, A); await answer(bob, B, false)
    await expect(call(dm, 'go_on_rest', { p_rest: R, p_from: 0, p_hours: 5 })).rejects.toThrow('bad_data')
    await go(1)
    expect((await state()).time.clock).toBe(36000 + 86400)
    expect(await last(ann, A)).toMatchObject({ as: 'yes', plan: { rest: true, food: 'none' } })
    expect(await last(bob, B)).toEqual({ as: 'no' })
    expect(await last(bob, A)).toBeUndefined()
    // changed on the way, and joined after all
    await ready(ann, A, { rest: false, food: 'none' }); await ready(bob, B)
    await go(2)
    expect((await last(ann, A)).plan.rest).toBe(false); expect((await last(bob, B)).as).toBe('yes')
    await call(dm, 'stop_rest', { p_rest: R })
    const s = await state(ann)
    expect(s.rests).toEqual([]); expect(s.time.clock).toBe(36000 + 3 * 86400); expect(s.time.steps.at(-1).rest.part).toMatchObject({ to: 72, stopped: true })
  })
  it('is for whoever started it and the DM to move on, and pressing twice counts once', async () => {
    await start(); await ready(ann, A)
    await expect(go(1, bob)).rejects.toThrow('no_permission')
    await Promise.all([0, 0].map((from) => call(dm, 'go_on_rest', { p_rest: R, p_from: from, p_hours: 24 })))
    expect((await now()).done).toBe(24)
    await go(null); expect((await state()).rests).toEqual([]); expect((await state()).time.clock).toBe(36000 + 5 * 86400)
  })
  it('someone away chooses when they are back', async () => {
    await start(); await ready(ann, A); await db.query(`update private.party_rests set until = now()`)
    await go(1); expect(await last(bob, B)).toBeUndefined()
    expect((await state(bob)).time.steps.at(-1).rest.kind).toBe('downtime')
  })
  it('waits on the day the money runs out, then goes on without', async () => {
    await start(); await ready(ann, A, { rest: true, food: 'buy', lasts: 2 }); await ready(bob, B, { rest: true, food: 'buy', lasts: 9 })
    expect((await now()).answers.map((a: any) => a.lasts).sort()).toEqual([2, null])
    await go(null); expect((await now()).done).toBe(48)
    await go(null); expect((await state()).rests).toEqual([])
  })
})

describe("the party's food", () => {
  it('is eaten day by day, shared evenly, and waits when it runs out', async () => {
    await addFood(5)
    const { id: item, items: [{ uid }] } = await rations(), food = [{ item, uid, n: 1 }]
    await start(); await expect(ready(ann, A, { rest: true, food: 'party' }, [{ item, uid, n: 6 }])).rejects.toThrow('food_gone')
    await ready(ann, A, { rest: true, food: 'party', value: 10 }, food); await ready(bob, B, { rest: true, food: 'party', value: 10 }, food)
    expect((await rations()).items[0].qty).toBe(5)
    expect((await now()).answers.map((a: any) => a.lasts)).toEqual([2, 2])
    await go(null)
    expect((await now()).done).toBe(48); expect((await rations()).items[0].qty).toBe(1)
    expect((await last(ann, A)).plan).toEqual({ rest: true, food: 'party', value: 10, fed: 2 })
    await go(1); expect((await last(ann, A)).plan.fed).toBe(0); expect((await rations()).items[0].qty).toBe(1)
    await answer(bob, B, false); await go(null)
    expect((await now()).done).toBe(96); expect(await rations()).toBeUndefined()
  })
  it("needs permission to eat the party's food", async () => {
    await addFood(5)
    for (const r of (await call(dm, 'get_party_stash', { p_campaign: camp })).roles) await call(dm, 'save_role', { p_campaign: camp, p_id: r.id, p_name: r.name, p_perms: r.perms.filter((p: string) => p !== 'food') })
    const i = await rations()
    await start(); await expect(ready(ann, A, { rest: true, food: 'party' }, [{ item: i.id, uid: i.items[0].uid, n: 1 }])).rejects.toThrow('no_permission')
  })
})

it('keeps the notes of each day with the character\'s notes', async () => {
  expect((await db.query<any>(`select private.section_of('downtimes') s`)).rows[0].s).toBe('notes')
})

it('what someone works on goes along with each stretch', async () => {
  const work = [{ id: 'p', hours: 8 }]
  await start(); await answer(ann, A, true); await ready(ann, A, { rest: true, food: 'none', work }); await answer(bob, B, false)
  await go(2); expect((await last(ann, A)).plan.work).toEqual(work)
  await ready(ann, A, { rest: true, food: 'none' }); await go(1); expect((await last(ann, A)).plan.work).toBeUndefined()
})
