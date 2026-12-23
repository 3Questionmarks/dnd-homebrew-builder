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
const rejoin = async (who: string, group: string, clock: number, count = true, from?: number) => call(who, 'rejoin_party', { p_campaign: camp, p_group: group, p_from: from ?? (await state(dm)).time.step, p_clock: clock, p_count: count })
const asking = (who: string, group: string, on = true) => call(who, 'ask_rejoin', { p_campaign: camp, p_group: group, p_on: on })
const steps = async (who: string) => (await state(who)).time.steps.map((s: any) => [s.kind, s.seconds, s.clock, s.gap])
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

describe('splitting off', () => {
  it('gives a group its own clock, which any of them can move, and nobody else', async () => {
    const g = await split(ann, [A])
    await move(ann, 'pass', 3600, g)
    expect((await state(bob)).time).toMatchObject({ clock: 36000, groups: [{ id: g, name: 'Scouts', clock: 39600, asking: false }], steps: [] })
    expect(await steps(ann)).toEqual([['pass', 3600, 39600, false]])
    await expect(move(bob, 'pass', 60, g)).rejects.toThrow('not_found')
    await expect(move(ann, 'pass', 60)).rejects.toThrow('not_with_party')
    await move(dm, 'pass', 600)
    expect(await steps(ann)).toEqual([['pass', 3600, 39600, false]]); expect(await steps(bob)).toEqual([['pass', 600, 36600, false]])
    expect((await state(dm)).members.map((m: any) => m.behind)).toEqual([true, true, true])
    await catchUp(ann, A); expect((await state(dm)).members.map((m: any) => m.behind)).toEqual([false, true, true])
  })
  it("one group's clock moving doesn't get in the way of another's, but two presses at once do", async () => {
    const g = await split(ann, [A]), from = (await state(dm)).time.step
    await move(ann, 'pass', 3600, g, null, from); await move(dm, 'pass', 60, null, null, from)
    await expect(move(dm, 'pass', 60, null, null, from)).rejects.toThrow('time_moved')
    await expect(move(ann, 'pass', 60, g, null, from)).rejects.toThrow('time_moved')
  })
  it('takes a permission to leave the main party, and someone always stays in it', async () => {
    await expect(split(ann, [B])).rejects.toThrow('not_found'); await expect(split(dm, [A, B, C])).rejects.toThrow('main_empty')
    const every = (await call(dm, 'get_party_stash', { p_campaign: camp })).roles[0]
    await call(dm, 'save_role', { p_campaign: camp, p_id: every.id, p_name: 'Everyone', p_perms: ['gold_add'] })
    await expect(split(ann, [A])).rejects.toThrow('no_permission')
    const g = await split(dm, [A, B]); await split(ann, [A], 'Alone') // from a group, anyone can
    expect((await where())[B]).toBe(g); expect((await state(dm)).time.groups.map((x: any) => x.name)).toEqual(['Scouts', 'Alone'])
  })
  it('asks the others, who go along through the time since', async () => {
    const g = await split(ann, [A], 'Scouts', [B, C])
    // asked in the same instant, so they can be listed either way round
    const asked = async (to: string) => (await state(bob)).time.asks.find((a: any) => a.to === to)
    expect((await state(bob)).time.asks).toHaveLength(2); expect([(await asked(B)).group, (await asked(C)).group]).toEqual([g, g])
    await move(ann, 'pass', 7200, g)
    const b = await asked(B), c = await asked(C)
    await expect(call(cat, 'answer_along', { p_ask: b.id, p_yes: true })).rejects.toThrow('not_found')
    await call(bob, 'answer_along', { p_ask: b.id, p_yes: true })
    expect((await where())[B]).toBe(g); expect(await steps(bob)).toEqual([['pass', 7200, 43200, true]])
    await expect(call(cat, 'answer_along', { p_ask: c.id, p_yes: true })).rejects.toThrow('main_empty')
    await call(cat, 'answer_along', { p_ask: c.id, p_yes: false }); expect((await state(cat)).time.asks).toEqual([])
  })
  it("can't go along to an earlier time", async () => {
    const g = await split(ann, [A], 'Scouts', [B])
    await move(dm, 'pass', 60)
    await expect(call(bob, 'answer_along', { p_ask: (await state(bob)).time.asks[0].id, p_yes: true })).rejects.toThrow('later_clock')
    await expect(call(dm, 'ask_along', { p_campaign: camp, p_group: g, p_characters: [B] })).rejects.toThrow('later_clock')
    await call(dm, 'ask_along', { p_campaign: camp, p_group: null, p_characters: [A] })
    expect(await where()).toEqual({ [A]: null, [B]: null, [C]: null }); expect((await state(dm)).time.groups).toEqual([])
    expect(await steps(ann)).toEqual([['pass', 60, 36060, true]])
  })
})

describe('rejoining', () => {
  it('is at once when the clocks agree, and otherwise waits for the Timekeeper or the DM', async () => {
    let g = await split(ann, [A]); await asking(ann, g); expect((await where())[A]).toBeNull()
    g = await split(ann, [A]); await move(ann, 'pass', 7200, g); await asking(ann, g)
    expect((await state(bob)).time.groups).toMatchObject([{ asking: true }])
    await expect(rejoin(bob, g, 43200)).rejects.toThrow('no_permission')
    await give('Timekeeper', B); await rejoin(bob, g, 43200)
    expect((await state(dm)).time).toMatchObject({ clock: 43200, groups: [] }); expect(await where()).toEqual({ [A]: null, [B]: null, [C]: null })
    expect(await steps(ann)).toEqual([['pass', 7200, 43200, false]]); expect(await steps(bob)).toEqual([['pass', 7200, 43200, true]])
  })
  it('puts clocks back without anything passing, or forward too when asked', async () => {
    let g = await split(ann, [A]); await move(ann, 'pass', 7200, g); await catchUp(ann, A)
    await rejoin(dm, g, 36000); expect(await steps(ann)).toEqual([['set', 0, 36000, false]]); expect(await steps(bob)).toEqual([])
    await catchUp(ann, A); g = await split(ann, [A]); await move(ann, 'pass', 7200, g); await catchUp(ann, A)
    await rejoin(dm, g, 50000, false); expect(await steps(ann)).toEqual([['set', 0, 50000, false]]); expect(await steps(bob)).toEqual([['set', 0, 50000, false]])
  })
  it('is refused when a clock moved meanwhile, unless they asked, and twice does nothing', async () => {
    const g = await split(ann, [A]), from = (await state(dm)).time.step
    await move(ann, 'pass', 60, g); await expect(rejoin(dm, g, 36060, true, from)).rejects.toThrow('time_moved')
    await give('Timekeeper', B); await expect(rejoin(bob, g, 36060)).rejects.toThrow('not_found')
    await asking(ann, g); await asking(bob, g, false); expect((await state(dm)).time.groups[0].asking).toBe(false)
    await rejoin(dm, g, 36060); await rejoin(dm, g, 99999); expect((await state(dm)).time.clock).toBe(36060)
  })
  it("passes a quest's deadline only by the main party's clock", async () => {
    await call(dm, 'save_quest', { p_campaign: camp, p_id: 'q', p_base: 0, p_data: { id: 'q', name: 'Hurry', status: 'active', objectives: [], deadline: 40000 } })
    const g = await split(ann, [A]), late = async () => (await state(dm)).events.filter((e: any) => /Deadline/.test(e.text)).length
    await move(ann, 'pass', 7200, g); expect(await late()).toBe(0)
    await rejoin(dm, g, 43200); expect(await late()).toBe(1)
  })
})

describe('while split', () => {
  it("everyone in the main party can do the job of a role whose holders are all away, but not hand out roles", async () => {
    await give('Timekeeper', A); await give('Party leader', A)
    await expect(move(bob, 'pass', 60)).rejects.toThrow('no_permission')
    const g = await split(ann, [A]); await move(bob, 'pass', 60)
    await expect(give('Gold keeper', B).then(() => call(bob, 'assign_role', { p_role: crypto.randomUUID(), p_character: B, p_on: true }))).rejects.toThrow('not_found')
    const gold = (await call(dm, 'get_party_stash', { p_campaign: camp })).roles.find((r: any) => r.name === 'Gold keeper').id
    await expect(call(bob, 'assign_role', { p_role: gold, p_character: C, p_on: true })).rejects.toThrow('no_permission')
    await give('Timekeeper', C); await expect(move(bob, 'pass', 60)).rejects.toThrow('no_permission') // one is back in the main party
    expect(g).toBeTruthy()
  })
  it('a group uses what its own carry whatever their roles, and not what others do', async () => {
    await split(dm, [A, B])
    for (const x of [A, C]) await call(dm, 'party_gold', { p_campaign: camp, p_from: { new: true }, p_to: [{ carrier: x, coins: { gp: 10 } }], p_format: 1 })
    const spend = (who: string, from: string) => call(who, 'party_gold', { p_campaign: camp, p_from: { carrier: from }, p_to: [{ spent: true, coins: { gp: 1 } }], p_format: 1 })
    await spend(bob, A); await expect(spend(bob, C)).rejects.toThrow('no_permission'); await expect(spend(cat, A)).rejects.toThrow('no_permission')
    await call(dm, 'party_add', { p_campaign: camp, p_items: [{ uid: 'r', itemId: 'rope', qty: 1 }], p_to: { carrier: A }, p_name: 'Rope', p_stack: false })
    await call(bob, 'party_remove', { p_item: (await call(dm, 'get_party_stash', { p_campaign: camp })).items[0].id, p_qty: null, p_name: 'Rope' })
  })
  it('the group becomes the main party when everyone else leaves, and switching party time off ends every group', async () => {
    const g = await split(dm, [A, B]); await move(dm, 'pass', 600, g)
    await call(cat, 'leave_campaign', { p_character: C })
    expect((await state(dm)).time).toMatchObject({ clock: 36600, groups: [] }); expect((await where())[A]).toBeNull()
    await split(ann, [A]); await call(dm, 'save_party_time', { p_campaign: camp, p_on: false, p_clock: 0, p_start: null })
    expect((await where())[A]).toBeNull()
    await split(ann, [A]).then(() => { throw new Error('went') }, (e) => expect(e.message).toMatch('time_off'))
  })
})

it('campaigns from before carry on where they were, with every character backed up', async () => {
  const at = '20261223220546', { migrate } = await import('./support/db'), old = await makeDb(at)
  await old.query(`select private.set_signup_code('long-enough')`)
  const d = await signUp(old, 'olddm', 'long-enough'), p = await signUp(old, 'oldpl', 'long-enough'), id = crypto.randomUUID()
  const c = await rpc(old, d, 'create_campaign', { p_name: 'Old' })
  const { version: v } = await rpc(old, p, 'create_character', { p_id: id, p_data: { name: 'Pip' }, p_history: {}, p_pictures: {}, p_format: 1 })
  await rpc(old, p, 'join_campaign', { p_code: (await rpc(old, d, 'party_state'))[0].invite, p_character: id })
  await rpc(old, d, 'save_party_time', { p_campaign: c, p_on: true, p_clock: 0, p_start: { year: 1, month: 0, day: 1 } })
  const key = (await rpc(old, p, 'party_state'))[0].members[0].time
  await rpc(old, p, 'save_character', { p_id: id, p_base: v, p_data: { name: 'Pip', partyTime: { in: key, step: 0 } }, p_history: {}, p_pictures: {}, p_format: 1 })
  await rpc(old, d, 'move_party_time', { p_campaign: c, p_id: crypto.randomUUID(), p_from: 0, p_kind: 'pass', p_seconds: 60 })
  const kept = async () => Number((await old.query<{ n: number }>('select count(*) n from private.character_versions')).rows[0].n), before = await kept()
  await migrate(old, at)
  expect((await rpc(old, p, 'party_state'))[0].time.steps).toMatchObject([{ n: 1, seconds: 60, who: null, gap: false }]); expect(await kept()).toBe(before + 1)
  await rpc(old, d, 'move_party_time', { p_campaign: c, p_id: crypto.randomUUID(), p_from: 1, p_kind: 'pass', p_seconds: 60 }) // an app from before sends no group
  expect((await rpc(old, p, 'party_state'))[0].time.steps).toHaveLength(2)
}, 60_000)
