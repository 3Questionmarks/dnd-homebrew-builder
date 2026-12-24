import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, makeDb, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, camp: string, annChar: string, bobChar: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = <T = any>(who: string, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<T>
const newChar = async (who: string, name: string) => { const id = crypto.randomUUID(); await call(who, 'create_character', { p_id: id, p_data: { name, inventory: [], currency: { gp: 10 } }, p_history: {}, p_pictures: {}, p_format: 1 }); return id }
const data = async (who: string, id: string) => (await call(who, 'get_character', { p_id: id })).data
const quest = (more = {}) => ({ id: 'q1', name: 'Find the crown', objectives: [{ id: 'o', text: 'Look' }], status: 'active', ...more })
const save = (who: string, q: any, base = 0) => call(who, 'save_quest', { p_campaign: camp, p_id: q.id, p_base: base, p_data: q })
const board = async (who: string) => (await call(who, 'get_party_quests', { p_campaign: camp })).quests as any[]
const state = async (who: string) => (await call(who, 'party_state'))[0]
const history = async (who: string) => (await state(who)).events.filter((e: any) => e.kind === 'quest').map((e: any) => e.text)
const stash = (who = dm) => call(who, 'get_party_stash', { p_campaign: camp })
const role = async (name: string, character: string) => call(dm, 'assign_role', { p_role: (await stash()).roles.find((r: any) => r.name === name).id, p_character: character, p_on: true })
const sword = { uid: 's', itemId: 'longsword', qty: 1 }

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  n++
  ;[dm, ann, bob] = await Promise.all(['dm', 'ann', 'bob'].map((x) => signUp(db, `${x}${n}user`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Test' })
  const code = (await state(dm)).invite
  annChar = await newChar(ann, 'Vex'); bobChar = await newChar(bob, 'Bram')
  await call(ann, 'join_campaign', { p_code: code, p_character: annChar }); await call(bob, 'join_campaign', { p_code: code, p_character: bobChar })
})

describe('hidden and assigned quests', () => {
  it('sends a hidden quest to nobody but the DM until it is shown', async () => {
    await save(dm, quest({ hidden: true }))
    expect(await board(dm)).toHaveLength(1)
    expect(await board(ann)).toEqual([])
    expect(await history(ann)).toEqual([])
    await role('Quest keeper', annChar)
    expect(await save(ann, quest(), 1)).toEqual({ gone: true })
    await call(ann, 'delete_quest', { p_campaign: camp, p_id: 'q1' })
    expect(await board(dm)).toHaveLength(1)
    await save(dm, quest(), 1)
    expect(await board(ann)).toHaveLength(1)
    expect(await history(ann)).toEqual(['New quest: Find the crown'])
  })
  it('gives a personal quest to one character, whose player finishes it', async () => {
    await save(dm, quest({ for: bobChar }))
    expect(await board(ann)).toEqual([]); expect(await board(bob)).toHaveLength(1)
    expect(await history(ann)).toEqual([]); expect(await history(bob)).toEqual(['New quest: Find the crown'])
    await expect(save(bob, quest({ for: bobChar, name: 'Easier' }), 1)).rejects.toThrow('no_permission')
    await expect(save(bob, quest(), 1)).rejects.toThrow()
    await save(bob, quest({ for: bobChar, status: 'done' }), 1)
    expect((await board(dm))[0].data.status).toBe('done')
    expect(await history(ann)).toEqual([])
    await call(bob, 'leave_campaign', { p_character: bobChar }).catch(() => call(dm, 'remove_character', { p_character: bobChar }))
    expect(await board(ann)).toEqual([]); expect(await board(dm)).toHaveLength(1)
  })
  it('lets only the DM hide or assign', async () => {
    await role('Quest keeper', annChar)
    await expect(save(ann, quest({ hidden: true }))).rejects.toThrow()
    await save(ann, quest())
    await expect(save(ann, quest({ for: annChar }), 1)).rejects.toThrow()
  })
  it('says nothing about the deadline of a hidden one', async () => {
    await call(dm, 'save_party_time', { p_campaign: camp, p_on: true, p_clock: 0, p_start: { year: 1, month: 0, day: 1 } })
    await save(dm, quest({ hidden: true, deadline: 100 })); await save(dm, { ...quest({ for: bobChar, deadline: 100 }), id: 'q2', name: 'Own' }); await save(dm, { ...quest({ deadline: 100 }), id: 'q3', name: 'Open' })
    await call(dm, 'move_party_time', { p_campaign: camp, p_id: crypto.randomUUID(), p_from: (await state(dm)).time.step, p_kind: 'pass', p_seconds: 500, p_rest: null })
    const due = async (who: string) => (await history(who)).filter((x: string) => x.startsWith('Deadline')).sort()
    expect(await due(ann)).toEqual(['Deadline passed: Open']); expect(await due(bob)).toEqual(['Deadline passed: Open', 'Deadline passed: Own'])
  })
})

describe('rewards', () => {
  const rewards = { coins: { gp: 500 }, items: [{ id: 'r1', item: sword }] }
  const give = (who: string, gives: any[], base = 1, to = {}) => call(who, 'give_rewards', { p_campaign: camp, p_quest: 'q1', p_base: base, p_gives: gives, p_to: to, p_format: 1 })
  const swords = [{ items: [sword], name: 'Longsword', stack: true }]

  it('keeps how the coins are divided', async () => {
    await save(dm, quest({ rewards: { ...rewards, split: { [annChar]: { gp: 300 } } } }))
    expect((await board(ann))[0].data.rewards.split).toEqual({ [annChar]: { gp: 300 } })
    for (const split of [[], { [annChar]: { gp: -1 } }, { [annChar]: 5 }]) await expect(save(dm, quest({ rewards: { ...rewards, split } }), 1)).rejects.toThrow('bad_data')
  })
  it('offers each share, and keeps what is turned down with the party', async () => {
    await save(dm, quest({ status: 'done', rewards }))
    expect(await give(dm, [{ character: annChar, coins: { gp: 100 }, items: swords }, { character: bobChar, coins: { gp: 200 } }, { coins: { gp: 200 } }])).toBe('done')
    expect((await stash()).purses.map((p: any) => p.coins)).toEqual([{ gp: 500 }])
    const gifts = (await state(ann)).gifts
    expect(gifts.map((g: any) => [g.from, g.to, g.party, g.quest, g.name])).toEqual([[null, annChar, true, 'Find the crown', 'Coins'], [null, annChar, true, 'Find the crown', 'Longsword']])
    for (const g of gifts) expect(await call(ann, 'answer_gift', { p_gift: g.id, p_answer: 'accept', p_format: 1 })).toBe('done')
    const v = await data(ann, annChar)
    expect(v.currency).toEqual({ gp: 110 }); expect(v.inventory).toMatchObject([{ itemId: 'longsword', qty: 1 }])
    expect((await stash()).items).toEqual([])
    const b = (await state(bob)).gifts[0]
    await expect(call(ann, 'answer_gift', { p_gift: b.id, p_answer: 'accept', p_format: 1 })).rejects.toThrow('not_found')
    expect(await call(bob, 'answer_gift', { p_gift: b.id, p_answer: 'decline', p_format: 1 })).toBe('done')
    expect((await stash()).purses.map((p: any) => p.coins)).toEqual([{ gp: 400 }])
    expect((await data(bob, bobChar)).currency).toEqual({ gp: 10 })
    expect((await state(dm)).events[0].text).toBe('Turned down 200 GP from Find the crown, so it stays with the party')
  })
  it('hands out once, and not over a change', async () => {
    await save(dm, quest({ status: 'done', rewards }))
    expect(await give(dm, [{ coins: { gp: 5 } }], 0)).toBe('changed')
    expect(await give(dm, [{ coins: { gp: 5 } }])).toBe('done')
    expect(await give(dm, [{ coins: { gp: 5 } }], 2)).toBe('changed')
    const [q] = await board(dm)
    expect(q.data.rewards.given).toBe(true)
    await expect(save(dm, { ...q.data, rewards }, q.version)).rejects.toThrow('bad_data')
  })
  it('needs the permission and a completed quest, and gives the giver their own at once', async () => {
    await save(dm, quest({ rewards }))
    await expect(give(ann, [{ character: annChar, coins: { gp: 5 } }])).rejects.toThrow('no_permission')
    await role('Quest keeper', annChar)
    await expect(give(ann, [{ character: annChar, coins: { gp: 5 } }])).rejects.toThrow('bad_data')
    await save(ann, quest({ rewards, status: 'done' }), 1)
    expect(await give(ann, [{ character: annChar, coins: { gp: 5 }, items: swords }, { character: bobChar, coins: { gp: 5 } }], 2)).toBe('done')
    expect((await data(ann, annChar)).currency).toEqual({ gp: 15 }); expect((await data(ann, annChar)).inventory).toHaveLength(1)
    expect((await state(bob)).gifts).toHaveLength(1)
  })
  it('refuses rewards that make no sense', async () => {
    for (const r of [{ coins: { gp: -1 } }, { items: [1] }, { given: true }, { more: 1 }]) await expect(save(dm, quest({ rewards: r }))).rejects.toThrow('bad_data')
  })
})

describe("the DM's notes", () => {
  const note = (title: string) => ({ title, html: '<p>Secret</p>', links: [{ kind: 'character', id: annChar }] })
  const keep = (who: string, id: string, base: number, d: object) => call(who, 'save_dm_note', { p_campaign: camp, p_id: id, p_base: base, p_data: d })
  it('are only for the DM', async () => {
    expect(await keep(dm, 'a', 0, note('One'))).toEqual({ version: 1 })
    for (const [fn, args] of [['get_dm_notes', {}], ['delete_dm_note', { p_id: 'a' }]] as const) await expect(call(ann, fn, { p_campaign: camp, ...args })).rejects.toThrow()
    await expect(keep(ann, 'b', 0, note('Two'))).rejects.toThrow()
    expect((await state(ann)).notes).toBeNull(); expect((await state(dm)).notes).toBe(1)
    await expect(as(db, ann, 'select * from private.dm_notes')).rejects.toThrow()
  })
  it('only sends what the app does not have, and notices changes made elsewhere', async () => {
    await keep(dm, 'a', 0, note('One')); await keep(dm, 'b', 0, note('Two'))
    expect(await keep(dm, 'a', 1, note('Changed'))).toEqual({ version: 2 })
    expect(await keep(dm, 'a', 1, note('Old'))).toEqual({ conflict: true })
    const got = await call(dm, 'get_dm_notes', { p_campaign: camp, p_have: { a: 1, b: 1 } })
    expect(got.notes.map((x: any) => [x.id, x.version, x.data?.title])).toEqual([['a', 2, 'Changed'], ['b', 1, undefined]])
    await call(dm, 'delete_dm_note', { p_campaign: camp, p_id: 'a' })
    expect(await keep(dm, 'a', 2, note('Back'))).toEqual({ gone: true })
    await expect(keep(dm, 'c', 0, { title: 'x' })).rejects.toThrow('bad_data')
  })
})

describe('storage sheets and pictures', () => {
  const sheet = { type: 'creature', hp: 12, max: 19, ac: 10, speed: '40 ft', abilities: { dex: 10 } }
  const put = (d: object | null, id: string | null = null, who = dm) => call(who, 'save_base', { p_campaign: camp, p_id: id, p_name: 'Mule', p_reachable: true, p_data: d })
  const mule = async () => (await stash()).bases[0]
  const kind = { kind: 'mount', reach: 'with' }
  it('keeps a sheet that is not mentioned, and takes it away with null', async () => {
    await put({ ...kind, sheet, pic: { img: 'imgx', file: 'f' } })
    const { id } = await mule()
    await put({ ...kind, text: 'Slow' }, id)
    expect((await mule()).data).toMatchObject({ text: 'Slow', sheet, pic: { img: 'imgx' } })
    await call(dm, 'set_base_hp', { p_campaign: camp, p_id: id, p_hp: 5 })
    expect((await mule()).data.sheet.hp).toBe(5)
    await put({ ...kind, sheet: null, pic: null }, id)
    expect((await mule()).data).toEqual(kind)
    await expect(call(dm, 'set_base_hp', { p_campaign: camp, p_id: id, p_hp: 5 })).rejects.toThrow('not_found')
    for (const s of [{ type: 'x' }, { type: 'creature', hp: -1 }, { type: 'location', who: ['x'] }]) await expect(put({ ...kind, sheet: s }, id)).rejects.toThrow('bad_data')
  })
  it('joins a fight with its own Hit Points', async () => {
    await put({ ...kind, sheet }); const { id } = await mule()
    await call(dm, 'start_fight', { p_campaign: camp, p_group: null, p_id: crypto.randomUUID(), p_characters: [annChar, bobChar] })
    const fight = async (who = dm) => (await state(who)).fights[0], f = await fight()
    await call(dm, 'add_creatures', { p_fight: f.id, p_creatures: [{ base: id, init: 12 }] })
    await expect(call(dm, 'add_creatures', { p_fight: f.id, p_creatures: [{ base: id, init: 12 }] })).rejects.toThrow('not_found')
    const e = (await fight()).entries.find((x: any) => x.base)
    expect(e).toMatchObject({ name: 'Mule', base: id, hp: 12, max: 19, ac: 10 })
    await call(dm, 'edit_entry', { p_entry: e.id, p_set: { hp: 3 } })
    expect((await mule()).data.sheet).toMatchObject({ hp: 3, max: 19, speed: '40 ft' })
    await call(dm, 'set_base_hp', { p_campaign: camp, p_id: id, p_hp: 9 })
    expect((await fight()).entries.find((x: any) => x.base).hp).toBe(9)
    expect((await fight(ann)).entries.find((x: any) => x.base).hp).toBeUndefined()
  })
  it("doesn't come between players who act together", async () => {
    await put({ ...kind, sheet }); const { id } = await mule()
    await call(dm, 'save_campaign_settings', { p_campaign: camp, p_settings: { fightTurns: 'between', questShare: 'own' } })
    await call(dm, 'start_fight', { p_campaign: camp, p_group: null, p_id: crypto.randomUUID(), p_characters: [annChar, bobChar] })
    const fight = async () => (await state(dm)).fights[0], f = await fight()
    for (const [c, init] of [[annChar, 20], [bobChar, 10]] as const) await call(dm, 'edit_entry', { p_entry: f.entries.find((x: any) => x.character === c).id, p_set: { init } })
    await call(dm, 'add_creatures', { p_fight: f.id, p_creatures: [{ base: id, init: 15 }, { name: 'Goblin', init: 5 }] })
    await call(dm, 'begin_order', { p_fight: f.id })
    expect((await fight()).entries.map((e: any) => [e.init, e.state])).toEqual([[20, 'acting'], [15, 'waiting'], [10, 'acting'], [5, 'waiting']])
  })
  it('shows its pictures to the party, and only those', async () => {
    const add = (who: string, name: string) => as(db, who, `insert into storage.objects (bucket_id, name, metadata) values ('pictures', $1, '{"size": 10}')`, [name])
    const sees = async (who: string) => (await as<{ name: string }>(db, who, `select name from storage.objects where name like $1`, [`${dm}/${camp}/%`])).map((x) => x.name)
    const a = `${dm}/${camp}/map`, b = `${dm}/${camp}/secret`, out = await signUp(db, `out${n}user`, 'long-enough')
    await add(dm, a); await add(dm, b)
    await expect(add(out, `${out}/${camp}/x`)).rejects.toThrow(); await expect(add(ann, `${dm}/${camp}/x`)).rejects.toThrow()
    expect(await sees(ann)).toEqual([])
    await put({ ...kind, pic: { img: 'imgx', file: a } })
    expect(await sees(ann)).toEqual([a]); expect(await sees(out)).toEqual([]); expect(await sees(dm)).toHaveLength(2)
  })
})
