import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, makeDb, migrate, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, stranger: string, camp: string, annChar: string, bobChar: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = <T = any>(who: string | null, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<T>
const version: Record<string, number> = {}
const newChar = async (who: string, name: string) => {
  const id = crypto.randomUUID()
  version[id] = (await call(who, 'create_character', { p_id: id, p_data: { name }, p_history: {}, p_pictures: {}, p_format: 1 })).version
  return id
}
const saveAs = async (who: string, id: string, data: object) => { version[id] = (await call(who, 'save_character', { p_id: id, p_base: version[id], p_data: { name: 'x', ...data }, p_history: {}, p_pictures: {}, p_format: 1 })).version }
const state = async (who: string) => (await call(who, 'party_state')).find((c: any) => c.id === camp)
const START = { year: 1492, month: 2, day: 5 }
const on = (clock = 36000) => call(dm, 'save_party_time', { p_campaign: camp, p_on: true, p_clock: clock, p_start: START })
const move = async (who: string, kind: string, seconds: number | null, rest: object | null = null, from?: number, id: string = crypto.randomUUID()) =>
  call(who, 'move_party_time', { p_campaign: camp, p_id: id, p_from: from ?? (await state(dm)).time.step, p_kind: kind, p_seconds: seconds, p_rest: rest })
const caughtUp = async (who: string, id: string) => {
  const s = await state(who), key = s.members.find((m: any) => m.character === id).time
  await saveAs(who, id, { partyTime: { in: key, step: s.time.step } })
}
const history = async (kind: string) => (await state(dm)).events.filter((e: any) => e.kind === kind).map((e: any) => e.text).reverse()
const roles = async () => (await call(dm, 'get_party_stash', { p_campaign: camp })).roles as any[]
const hold = async (name: string, who: string) => call(dm, 'assign_role', { p_role: (await roles()).find((r) => r.name === name).id, p_character: who, p_on: true })

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  n++
  ;[dm, ann, bob, stranger] = await Promise.all(['dm', 'ann', 'bob', 'out'].map((x) => signUp(db, `${x}${n}user`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Test' })
  const code = (await call(dm, 'party_state'))[0].invite
  annChar = await newChar(ann, 'Ann'); bobChar = await newChar(bob, 'Bob')
  await call(ann, 'join_campaign', { p_code: code, p_character: annChar }); await call(bob, 'join_campaign', { p_code: code, p_character: bobChar })
})

describe('party time', () => {
  it('is off until the DM starts it', async () => {
    expect((await state(ann)).time).toBeNull()
    await expect(call(ann, 'move_party_time', { p_campaign: camp, p_id: crypto.randomUUID(), p_from: 0, p_kind: 'pass', p_seconds: 60 })).rejects.toThrow('time_off')
    await expect(call(ann, 'save_party_time', { p_campaign: camp, p_on: true, p_clock: 0, p_start: START })).rejects.toThrow('not_found')
    await on()
    expect((await state(ann)).time).toMatchObject({ clock: 36000, start: START, steps: [] })
    expect(await history('time')).toEqual(['Started party time at day 1, 10:00'])
  })
  it('sends each player the steps their character has not saved yet', async () => {
    await on(); await caughtUp(ann, annChar); await caughtUp(bob, bobChar)
    await move(dm, 'pass', 3600); await caughtUp(ann, annChar)
    await move(ann, 'pass', 86400 + 7200)
    expect((await state(ann)).time.steps.map((s: any) => s.seconds)).toEqual([93600])
    expect((await state(bob)).time.steps.map((s: any) => s.seconds)).toEqual([3600, 93600])
    expect((await state(dm)).time).toMatchObject({ clock: 36000 + 3600 + 93600, steps: [] })
    expect((await state(dm)).members.map((m: any) => [m.step, m.time])).toEqual([[1, null], [0, null]])
    expect((await history('time')).slice(1)).toEqual(["1 hour passed. It's now day 1, 11:00", "1 day 2 hours passed. It's now day 2, 13:00"])
  })
  it('does not count one press twice, or two people pressing at once', async () => {
    await on()
    const id = crypto.randomUUID()
    await move(ann, 'pass', 3600, null, 0, id); await move(ann, 'pass', 3600, null, 0, id)
    await expect(move(bob, 'pass', 3600, null, 0)).rejects.toThrow('time_moved')
    expect((await state(dm)).time).toMatchObject({ step: 1, clock: 39600 })
  })
  it('takes rests, broken-off rests and corrections', async () => {
    await on()
    await move(ann, 'rest', null, { kind: 'long', hours: 8 })
    await move(ann, 'rest', null, { kind: 'long', hours: 8, stopped: 3 })
    await move(ann, 'set', 50000)
    await caughtUp(bob, bobChar)
    await db.query(`update private.characters set data = data - 'partyTime'`)
    const { rows } = await db.query<any>(`select kind, seconds::int, clock::int, rest from private.party_steps where campaign_id = $1 order by n`, [camp])
    expect(rows).toEqual([
      { kind: 'rest', seconds: 28800, clock: 64800, rest: { kind: 'long', hours: 8 } },
      { kind: 'rest', seconds: 10800, clock: 75600, rest: { kind: 'long', hours: 8, stopped: 3 } },
      { kind: 'set', seconds: 0, clock: 50000, rest: null }])
    expect((await history('time')).slice(1)).toEqual(["Party Long Rest: 8 hours. It's now day 1, 18:00", "Party Long Rest broken off after 3 hours. It's now day 1, 21:00", 'Set party time to day 1, 13:53'])
    for (const [k, s, r] of [['pass', 0, null], ['pass', null, null], ['nope', 5, null], ['rest', null, null], ['rest', null, { kind: 'long', hours: 'x' }], ['rest', null, { kind: 'nap', hours: 1 }], ['rest', null, { kind: 'long', hours: 8, stopped: 8 }], ['set', -1, null]] as const)
      await expect(move(ann, k, s, r)).rejects.toThrow('bad_data')
  })
  it('is moved by the timekeeper and the DM once there is a timekeeper', async () => {
    await on(); await move(bob, 'pass', 60)
    await hold('Timekeeper', annChar)
    await move(ann, 'pass', 60); await move(dm, 'pass', 60)
    await expect(move(bob, 'pass', 60)).rejects.toThrow('no_permission')
    await expect(move(stranger, 'pass', 60)).rejects.toThrow('not_found')
  })
  it('starts afresh when switched off and on, and for someone who left and came back', async () => {
    await on(); await caughtUp(ann, annChar); await move(dm, 'pass', 60)
    const key = (await state(ann)).members.find((m: any) => m.mine).time
    await call(dm, 'save_party_time', { p_campaign: camp, p_on: false, p_clock: null, p_start: null })
    expect((await state(ann)).time).toBeNull()
    await on()
    const now = await state(ann)
    expect(now.members.find((m: any) => m.mine)).toMatchObject({ step: null }); expect(now.members.find((m: any) => m.mine).time).not.toBe(key)
    expect(now.time.steps).toEqual([])
    await caughtUp(ann, annChar)
    await call(ann, 'leave_campaign', { p_character: annChar })
    await call(ann, 'join_campaign', { p_code: (await state(dm)).invite, p_character: annChar })
    expect((await state(ann)).members.find((m: any) => m.mine).step).toBeNull()
  })
  it('changes the first day without moving the clock', async () => {
    await on(); await move(dm, 'pass', 60)
    await call(dm, 'save_party_time', { p_campaign: camp, p_on: true, p_clock: 0, p_start: { year: -3, month: 0, day: 1 } })
    expect((await state(ann)).time).toMatchObject({ clock: 36060, step: 1, start: { year: -3, month: 0, day: 1 } })
  })
  it('keeps the steps someone still needs, and drops old ones nobody does', async () => {
    await on(); await caughtUp(ann, annChar); await caughtUp(bob, bobChar)
    await db.query(`insert into private.party_steps select $1, g, gen_random_uuid(), 'pass', 6, 1, null from generate_series(1, 300) g`, [camp])
    await db.query(`update private.campaigns set step = 300 where id = $1`, [camp])
    await move(dm, 'pass', 60)
    expect((await state(ann)).time.steps).toHaveLength(301)
    await caughtUp(ann, annChar); await caughtUp(bob, bobChar); await move(dm, 'pass', 60)
    expect((await db.query<any>(`select min(n)::int a, max(n)::int b from private.party_steps where campaign_id = $1`, [camp])).rows).toEqual([{ a: 102, b: 302 }])
  })
  it('gives a cast its place in time', async () => {
    await on(); await move(dm, 'pass', 60)
    await call(dm, 'send_casts', { p_campaign: camp, p_caster: null, p_group: crypto.randomUUID(), p_to: [bobChar], p_what: { name: 'Haste', effect: 'hasted' }, p_concentration: false, p_format: 1 })
    expect((await state(bob)).casts[0].step).toBe(1)
  })
})

const Q = (id: string, p: object = {}) => ({ id, name: 'Find the ring', objectives: [{ id: 'o1', text: 'Ask around' }], status: 'active', ...p })
const save = (who: string, base: number, q: any) => call(who, 'save_quest', { p_campaign: camp, p_id: q.id, p_base: base, p_data: q })
const quests = async (who: string) => (await call(who, 'get_party_quests', { p_campaign: camp }))?.quests as any[]

describe('party quests', () => {
  it('are shared, and changing an old copy is refused', async () => {
    const before = (await state(ann)).quests
    expect(await save(ann, 0, Q('q1'))).toEqual({ version: 1 })
    expect((await state(bob)).quests).toBeGreaterThan(before)
    expect(await quests(bob)).toEqual([{ version: 1, data: Q('q1') }])
    expect(await save(bob, 1, Q('q1', { reward: '50 gp' }))).toEqual({ version: 2 })
    expect(await save(ann, 1, Q('q1', { giver: 'Mira' }))).toEqual({ conflict: true })
    expect(await save(bob, 1, Q('q1', { reward: '50 gp' }))).toEqual({ version: 2 })
    await call(ann, 'delete_quest', { p_campaign: camp, p_id: 'q1' })
    expect(await save(bob, 2, Q('q1', { reward: '60 gp' }))).toEqual({ gone: true })
    expect(await quests(stranger)).toBeUndefined()
  })
  it('say in the history what happened, without a line for every save', async () => {
    await save(ann, 0, Q('q1', { name: '' })); await save(ann, 1, Q('q1')); await save(ann, 2, Q('q1', { reward: '5' })); await save(ann, 3, Q('q1', { reward: '50' }))
    await save(bob, 4, Q('q1', { reward: '60' })); await save(bob, 5, Q('q1', { reward: '70' }))
    await save(bob, 6, Q('q1', { reward: '70', links: [{ id: 'q9' }] }))
    await save(bob, 7, Q('q1', { objectives: [{ id: 'o1', text: 'Ask around', done: true }] }))
    await save(bob, 8, Q('q1', { status: 'done' }))
    await call(bob, 'delete_quest', { p_campaign: camp, p_id: 'q1' })
    expect(await history('quest')).toEqual(['New quest: Find the ring', 'Quest updated: Find the ring', 'Find the ring: done Ask around', 'Quest completed: Find the ring', 'Quest removed: Find the ring'])
  })
  it('are changed by the quest keeper and the DM once there is one', async () => {
    await hold('Quest keeper', annChar)
    await save(ann, 0, Q('q1')); await save(dm, 1, Q('q1', { reward: '5' }))
    await expect(save(bob, 2, Q('q1'))).rejects.toThrow('no_permission')
    await expect(call(bob, 'delete_quest', { p_campaign: camp, p_id: 'q1' })).rejects.toThrow('no_permission')
    expect(await quests(bob)).toHaveLength(1)
    await expect(save(stranger, 0, Q('q2'))).rejects.toThrow('not_found')
  })
  it('take only quests', async () => {
    for (const bad of [Q('q1', { status: 'x' }), Q('q1', { extra: 1 }), Q('q1', { deadline: 'soon' }), Q('q1', { objectives: [1] }), Q('q1', { links: [{}] }), Q('q1', { tags: [{}] }), Q('q1', { name: 5 }), Q('q1', { description: 'x'.repeat(60001) })])
      await expect(save(ann, 0, bad)).rejects.toThrow('bad_data')
    await expect(call(ann, 'save_quest', { p_campaign: camp, p_id: 'q2', p_base: 0, p_data: Q('q1') })).rejects.toThrow('bad_data')
  })
  it('announce a deadline once, when time passes it', async () => {
    await on(36000); await save(ann, 0, Q('q1', { deadline: 40000 })); await save(ann, 0, Q('q2', { name: 'Old', deadline: 40000, status: 'done' }))
    await move(dm, 'pass', 3600); expect(await history('quest')).not.toContain('Deadline passed: Find the ring')
    await move(dm, 'pass', 3600); await move(dm, 'pass', 3600)
    expect((await history('quest')).filter((x: string) => x.startsWith('Deadline'))).toEqual(['Deadline passed: Find the ring'])
  })
})

describe('roles', () => {
  it('new campaigns have a Timekeeper and a Quest keeper, and a role can allow everything', async () => {
    const rs = await roles()
    expect(rs.map((r) => [r.name, r.perms])).toEqual([['Party leader', ['roles']], ['Gold keeper', ['gold']], ['Timekeeper', ['time']], ['Quest keeper', ['quests']]])
    await call(dm, 'save_role', { p_campaign: camp, p_id: rs[0].id, p_name: 'All', p_perms: ['roles', 'gold', 'items', 'time', 'quests'] })
    await expect(call(dm, 'save_role', { p_campaign: camp, p_id: rs[0].id, p_name: 'All', p_perms: ['other'] })).rejects.toThrow('bad_data')
  })
  it('campaigns made before get them too, unless they have one by that name', async () => {
    const at = '20261222213000', old = await makeDb(at)
    await old.query(`select private.set_signup_code('long-enough')`)
    const d = await signUp(old, 'dungeon', 'long-enough')
    const a = await rpc(old, d, 'create_campaign', { p_name: 'A' }), b = await rpc(old, d, 'create_campaign', { p_name: 'B' })
    await rpc(old, d, 'save_role', { p_campaign: b, p_id: null, p_name: 'timekeeper', p_perms: [] })
    await migrate(old, at)
    const names = async (c: string) => (await rpc(old, d, 'get_party_stash', { p_campaign: c })).roles.map((r: any) => r.name)
    expect(await names(a)).toEqual(['Party leader', 'Gold keeper', 'Timekeeper', 'Quest keeper'])
    expect(await names(b)).toEqual(['Party leader', 'Gold keeper', 'timekeeper', 'Quest keeper'])
    expect((await rpc(old, d, 'party_state', {}))[0].time).toBeNull()
  }, 30_000)
})

it('nobody signed out can call any of it, and the tables are out of reach', async () => {
  for (const f of ['get_party_quests(gen_random_uuid())', `delete_quest(gen_random_uuid(), 'x')`, `save_quest(gen_random_uuid(), 'x', 0, '{}')`, `save_party_time(gen_random_uuid(), true, 0, '{}')`, `move_party_time(gen_random_uuid(), gen_random_uuid(), 0, 'pass', 1)`])
    await expect(as(db, null, `select public.${f}`)).rejects.toThrow('permission denied')
  await expect(as(db, ann, 'select * from private.party_quests')).rejects.toThrow('permission denied')
})
