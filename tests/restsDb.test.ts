import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { makeDb, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, cat: string, camp: string, A: string, B: string, C: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = (who: string, fn: string, args = {}): Promise<any> => rpc(db, who, fn, args)
const state = async (who: string) => (await call(who, 'party_state')).find((c: any) => c.id === camp)
const version: Record<string, number> = {}
const newChar = async (who: string, name: string) => { const id = crypto.randomUUID(); version[id] = (await call(who, 'create_character', { p_id: id, p_data: { name }, p_history: {}, p_pictures: {}, p_format: 1 })).version; return id }
/** Their app takes the character through every step it's sent. */
const catchUp = async (who: string, id: string) => {
  const s = await state(who), key = s.members.find((m: any) => m.character === id).time
  version[id] = (await call(who, 'save_character', { p_id: id, p_base: version[id], p_data: { name: 'x', partyTime: { in: key, step: s.time.step } }, p_history: {}, p_pictures: {}, p_format: 1 })).version
}
const move = async (who: string, kind: string, seconds: number, group: string | null = null, rest: object | null = null, from?: number) =>
  call(who, 'move_party_time', { p_campaign: camp, p_id: crypto.randomUUID(), p_from: from ?? (await state(dm)).time.step, p_kind: kind, p_seconds: seconds, p_rest: rest, p_group: group })
const split = (who: string, chars: string[], name = 'Scouts', ask: string[] = []) => call(who, 'split_off', { p_campaign: camp, p_characters: chars, p_name: name, p_ask: ask })
const steps = async (who: string) => (await state(who)).time.steps.map((s: any) => [s.kind, s.seconds, s.clock, s.answers])
const where = async () => Object.fromEntries((await state(dm)).members.map((m: any) => [m.character, m.group]))
const give = async (name: string, who: string, on = true) => call(dm, 'assign_role', { p_role: (await call(dm, 'get_party_stash', { p_campaign: camp })).roles.find((r: any) => r.name === name).id, p_character: who, p_on: on })

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  n++
  ;[dm, ann, bob, cat] = await Promise.all(['dm', 'ann', 'bob', 'cat'].map((x) => signUp(db, `${x}${n}user`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Test' })
  const code = (await call(dm, 'party_state'))[0].invite
  A = await newChar(ann, 'Ann'); B = await newChar(bob, 'Bob'); C = await newChar(cat, 'Cat')
  for (const [u, x] of [[ann, A], [bob, B], [cat, C]]) await call(u, 'join_campaign', { p_code: code, p_character: x })
  await call(dm, 'save_party_time', { p_campaign: camp, p_on: true, p_clock: 36000, p_start: { year: 1, month: 0, day: 1 } })
  await catchUp(ann, A); await catchUp(bob, B); await catchUp(cat, C)
})


let R = ''
const start = async (who: string, kind = 'long', extra: Record<string, unknown> = {}) => { R = crypto.randomUUID(); await call(who, 'start_rest', { p_campaign: camp, p_id: R, p_group: null, p_kind: kind, p_hours: kind === 'short' ? 1 : 8, p_hourly: false, p_fed: false, ...extra }); return R }
const rests = async (who = dm) => (await state(who)).rests
const states = async () => Object.fromEntries((await rests())[0].answers.map((a: any) => [a.character, a.ready ? 'ready' : a.state]))
const answer = (who: string, c: string, yes = true) => call(who, 'answer_rest', { p_rest: R, p_character: c, p_yes: yes })
const ready = (who: string, c: string, food: object[] | null = null, on = true) => call(who, 'ready_rest', { p_rest: R, p_character: c, p_ready: on, p_plan: on ? { by: c } : null, p_food: food })
const goOn = (who: string, from: number, hours: number | null = null, auto = false) => call(who, 'go_on_rest', { p_rest: R, p_from: from, p_hours: hours, p_auto: auto })
const stop = (who: string) => call(who, 'stop_rest', { p_rest: R })
const late = () => db.query(`update private.party_rests set until = now() - interval '1 second'`)
const items = async () => (await call(dm, 'get_party_stash', { p_campaign: camp })).items
const addFood = (qty: number) => call(dm, 'party_add', { p_campaign: camp, p_items: [{ uid: 'f', itemId: 'rations', qty }], p_to: {}, p_name: 'Rations', p_stack: true })

describe('asking for a rest', () => {
  it('is for the Timekeeper and the DM, one at a time, and everyone in the group is asked', async () => {
    await expect(start(ann)).rejects.toThrow('no_permission')
    await give('Timekeeper', A); await start(ann)
    expect(await states()).toEqual({ [A]: 'yes', [B]: 'asked', [C]: 'asked' })
    expect((await rests(bob))[0]).toMatchObject({ kind: 'long', mine: false, left: 60 })
    await expect(call(dm, 'start_rest', { p_campaign: camp, p_id: crypto.randomUUID(), p_group: null, p_kind: 'short', p_hours: 1, p_hourly: false, p_fed: false })).rejects.toThrow('resting')
    await expect(move(dm, 'pass', 60)).rejects.toThrow('resting')
    await expect(answer(cat, B)).rejects.toThrow('not_found')
  })
  it('is called off by whoever started it or the DM, or when everyone declines, and no time passes', async () => {
    await start(dm); await expect(stop(bob)).rejects.toThrow('no_permission')
    await answer(ann, A, false); await answer(bob, B, false); await answer(bob, B); await answer(cat, C, false); expect(await rests()).toHaveLength(1)
    await answer(bob, B, false); expect(await rests()).toEqual([])
    await start(dm, 'short'); await stop(dm); expect(await rests()).toEqual([]); expect(await steps(ann)).toEqual([])
  })
  it('waits as long as the campaign says', async () => {
    await expect(call(ann, 'save_campaign_settings', { p_campaign: camp, p_settings: { restWait: 5 } })).rejects.toThrow()
    await expect(call(dm, 'save_campaign_settings', { p_campaign: camp, p_settings: { restWait: 2 } })).rejects.toThrow('bad_data')
    await call(dm, 'save_campaign_settings', { p_campaign: camp, p_settings: { restWait: 300 } })
    await start(dm); expect((await rests())[0].left).toBe(300); expect((await state(ann)).settings).toEqual({ restWait: 300 })
  })
})

describe('taking it', () => {
  it('happens once the last one is ready, and each app is only sent its own choices', async () => {
    await start(dm); await answer(ann, A); await ready(ann, A); await answer(bob, B, false)
    expect((await rests(ann))[0].answers.find((a: any) => a.character === A).plan).toEqual({ by: A }); expect((await rests(bob))[0].answers.find((a: any) => a.character === A)).not.toHaveProperty('plan')
    expect(await rests()).toHaveLength(1)
    await ready(cat, C); expect(await rests()).toEqual([])
    expect(await steps(ann)).toEqual([['rest', 28800, 64800, { [A]: { as: 'yes', plan: { by: A } } }]])
    expect(await steps(bob)).toEqual([['rest', 28800, 64800, { [B]: { as: 'no' } }]])
    await ready(ann, A).then(() => { throw new Error('went') }, (e) => expect(e.message).toMatch('rest_over'))
  })
  it('goes on without those who are away once the time is up, or when whoever started it says so', async () => {
    await start(dm); await ready(ann, A); await goOn(ann, 0, null, true); expect(await rests()).toHaveLength(1)
    await expect(goOn(ann, 0)).rejects.toThrow('no_permission')
    await late(); await goOn(ann, 0, null, true); expect(await rests()).toEqual([]); expect(await steps(bob)).toEqual([['rest', 28800, 64800, {}]])
    await start(dm, 'short'); await expect(goOn(dm, 0)).rejects.toThrow('nobody_rests')
    await answer(ann, A); await goOn(dm, 0); await goOn(dm, 0); expect((await steps(ann)).slice(1)).toEqual([['rest', 3600, 68400, {}]])
  })
  it('goes hour by hour, longer when interrupted, and pressing twice counts once', async () => {
    await start(dm, 'long', { p_hourly: true }); await ready(ann, A); await answer(bob, B, false); await answer(cat, C, false); expect(await rests()).toHaveLength(1)
    await goOn(dm, 0, 1); await goOn(dm, 0, 1); expect((await rests())[0].done).toBe(1)
    await expect(answer(bob, B)).rejects.toThrow('rest_going'); await expect(move(dm, 'pass', 60)).rejects.toThrow('resting')
    await call(dm, 'extend_rest', { p_rest: R, p_extra: 1 }); await call(dm, 'extend_rest', { p_rest: R, p_extra: 1 }); expect((await rests())[0].extra).toBe(1)
    await goOn(dm, 1, 8); expect(await rests()).toEqual([])
    const s = (await state(ann)).time.steps
    expect(s.map((x: any) => [x.seconds, x.rest.hours, x.rest.part.from, x.rest.part.to])).toEqual([[3600, 8, 0, 1], [28800, 9, 1, 9]])
    expect(s[0].answers[A].as).toBe('yes'); expect(s[1].answers).toBeUndefined()
    await start(dm, 'long', { p_hourly: true }); await ready(ann, A); await goOn(dm, 0, 3); await stop(dm)
    expect((await state(ann)).time.steps.at(-1)).toMatchObject({ seconds: 0, rest: { part: { from: 3, to: 3, stopped: true } } }); expect(await rests()).toEqual([])
  })
  it('two people getting ready at once both count', async () => {
    await start(dm); await answer(cat, C, false); await Promise.all([ready(ann, A), ready(bob, B)])
    expect(await rests()).toEqual([]); expect((await state(ann)).time.steps).toHaveLength(1)
  })
})

describe("the party's food", () => {
  it('is set aside when ready, so nobody else can eat it, and comes back unless the rest is taken', async () => {
    await give('Quartermaster', A); await addFood(3)
    const id = (await items())[0].id, f = (n: number) => [{ item: id, uid: '', n }], uid = (await items())[0].items[0].uid, food = (n: number) => f(n).map((x) => ({ ...x, uid }))
    await start(dm); await ready(ann, A, food(2)); expect((await items())[0].items[0].qty).toBe(1)
    await expect(ready(bob, B, food(2))).rejects.toThrow('food_gone')
    await ready(ann, A, null, false); expect((await items())[0].items[0].qty).toBe(3)
    await ready(ann, A, food(3)); expect(await items()).toEqual([]); await answer(ann, A, false); expect((await items())[0].items[0].qty).toBe(3)
    await ready(ann, A, food(3)); await stop(dm); expect((await items())[0]).toMatchObject({ id, items: [{ qty: 3 }] })
    await start(dm); await ready(ann, A, food(3)); await call(ann, 'leave_campaign', { p_character: A }); expect((await items())[0].items[0].qty).toBe(3)
    await ready(bob, B, food(1)); await goOn(dm, 0); expect((await items())[0].items[0].qty).toBe(2)
  })
  it('takes the permission for it', async () => {
    const all = (await call(dm, 'get_party_stash', { p_campaign: camp })).roles.find((r: any) => r.everyone)
    await call(dm, 'save_role', { p_campaign: camp, p_id: all.id, p_name: 'Everyone', p_perms: [] }); await addFood(3)
    const i = (await items())[0]; await start(dm); await expect(ready(bob, B, [{ item: i.id, uid: i.items[0].uid, n: 1 }])).rejects.toThrow('no_permission')
  })
})

describe('split groups', () => {
  it('rest on their own, whatever their roles', async () => {
    const g = await split(ann, [A]); await start(ann, 'long', { p_group: g }); expect(await states()).toEqual({ [A]: 'yes' })
    await ready(ann, A); expect(await steps(ann)).toMatchObject([['rest', 28800, 64800, { [A]: { as: 'yes' } }]]); expect(await steps(bob)).toEqual([])
    expect((await state(dm)).time).toMatchObject({ clock: 36000, groups: [{ clock: 64800 }] })
  })
  it('come back for a long one, at the time that was set, unless they decline', async () => {
    const g = await split(ann, [A]), h = await split(bob, [B]); await move(ann, 'pass', 3600, g); await move(bob, 'pass', 60, h)
    const from = (await state(dm)).time.step, join = { p_groups: [g, h], p_from: from, p_clock: 39600 }
    await expect(start(dm, 'short', join)).rejects.toThrow('bad_data')
    await start(dm, 'long', join); expect(await states()).toEqual({ [A]: 'asked', [B]: 'asked', [C]: 'asked' })
    await answer(bob, B, false); await ready(cat, C); await late(); await goOn(cat, 0, null, true)
    expect(await where()).toEqual({ [A]: null, [B]: h, [C]: null })
    expect((await steps(cat)).map((s: any) => s.slice(0, 3))).toEqual([['pass', 3600, 39600], ['rest', 28800, 68400]])
    expect((await steps(ann)).map((s: any) => s.slice(0, 3))).toEqual([['pass', 3600, 39600], ['rest', 28800, 68400]])
    expect((await steps(bob)).map((s: any) => s.slice(0, 3))).toEqual([['pass', 60, 36060]])
  })
  it('leaving the group leaves its rest', async () => {
    await start(dm); await split(ann, [A]); expect(await states()).toEqual({ [B]: 'asked', [C]: 'asked' })
  })
})

it('with party time off, rests still reach everyone, on their own clocks', async () => {
  await call(dm, 'save_party_time', { p_campaign: camp, p_on: false, p_clock: 0, p_start: null })
  const s = await state(ann), key = s.members.find((m: any) => m.character === A).time
  expect(s.time).toBeNull(); expect(s.own.steps).toEqual([])
  version[A] = (await call(ann, 'save_character', { p_id: A, p_base: version[A], p_data: { name: 'x', partyTime: { in: key, step: s.own.step } }, p_history: {}, p_pictures: {}, p_format: 1 })).version
  await start(dm); await ready(ann, A); await answer(bob, B, false); await answer(cat, C, false)
  expect((await state(ann)).own.steps).toMatchObject([{ kind: 'rest', seconds: 28800, answers: { [A]: { as: 'yes' } } }])
})
