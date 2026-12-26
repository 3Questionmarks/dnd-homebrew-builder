import { beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { everyoneMay, makeDb, migrate, rpc, signUp } from './support/db'

const FILE = '20261226225737_day_length.sql', H = 3600, START = { year: 1492, month: 2, day: 5 }
let db: PGlite, dm: string, ann: string, camp: string, annChar: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = (who: string, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<any>
const state = async () => (await call(dm, 'party_state')).find((c: any) => c.id === camp)
const rules = (dayHours?: unknown) => call(dm, 'update_campaign', { p_id: camp, p_name: 'Test', p_rules: { values: { calendar: { months: [], ...(dayHours === undefined ? {} : { dayHours }) } }, required: [] } })
const move = async (kind: string, seconds: number) => call(dm, 'move_party_time', { p_campaign: camp, p_id: crypto.randomUUID(), p_from: (await state()).time.step, p_kind: kind, p_seconds: seconds })
const steps = async () => (await db.query<{ seconds: number; clock: number }>('select seconds::int, clock::int from private.party_steps order by n')).rows
const last = async () => (await state()).events.find((e: any) => e.kind === 'time').text
const quest = async () => (await call(dm, 'get_party_quests', { p_campaign: camp })).quests[0]

beforeAll(async () => {
  // a campaign from before days could have another length
  db = await makeDb(FILE); await db.query(`select private.set_signup_code('long-enough')`)
  dm = await signUp(db, 'dmuser', 'long-enough'); ann = await signUp(db, 'annuser', 'long-enough')
  camp = await call(dm, 'create_campaign', { p_name: 'Test' }); await everyoneMay(db, dm, camp)
  annChar = crypto.randomUUID(); await call(ann, 'create_character', { p_id: annChar, p_data: { name: 'Ann' }, p_history: {}, p_pictures: {}, p_format: 1 })
  await call(ann, 'join_campaign', { p_code: (await state()).invite, p_character: annChar })
  await call(dm, 'save_party_time', { p_campaign: camp, p_on: true, p_clock: 4 * 24 * H + 10 * H, p_start: START })
  await move('pass', H)
  await call(dm, 'save_quest', { p_campaign: camp, p_id: 'q', p_base: 0, p_data: { id: 'q', name: 'Q', objectives: [], status: 'active', deadline: 6 * 24 * H + 12 * H } })
  await migrate(db, FILE)
}, 60_000)

describe('the length of a day', () => {
  it('leaves campaigns with 24 hours as they were', async () => {
    expect((await state()).time.clock).toBe(4 * 24 * H + 11 * H); await rules(); await rules(24); await rules('30'); await rules(7.5); await rules(1000)
    expect((await state()).time.clock).toBe(4 * 24 * H + 11 * H); expect((await quest()).version).toBe(1)
  })
  it('keeps the date and time of the clock, the steps still to go through and deadlines', async () => {
    await rules(30)
    const s = await state(), q = await quest()
    expect(s.time.clock).toBe(4 * 30 * H + 11 * H); expect((await steps())[0]).toMatchObject({ seconds: H, clock: s.time.clock })
    expect(q.data.deadline).toBe(6 * 30 * H + 12 * H); expect(q.version).toBe(2)
  })
  it('says times in the history by its days', async () => {
    await move('pass', 20 * H); expect(await last()).toBe("20 hours passed. It's now day 6, 01:00")
    await move('set', 5 * 30 * H + 28 * H); expect(await last()).toBe('Set party time to day 6, 28:00')
  })
  it('downtime moves the clock by whole days', async () => {
    const id = crypto.randomUUID()
    await call(ann, 'start_rest', { p_campaign: camp, p_id: id, p_group: null, p_kind: 'downtime', p_hours: 72, p_hourly: false, p_fed: false })
    await call(ann, 'ready_rest', { p_rest: id, p_character: annChar, p_ready: true, p_plan: { rest: true, food: 'none' }, p_food: [] })
    await call(ann, 'go_on_rest', { p_rest: id, p_from: 0, p_hours: 24 }); expect((await state()).time.clock).toBe(6 * 30 * H + 28 * H)
    await call(ann, 'go_on_rest', { p_rest: id, p_from: 24 }); expect((await state()).time.clock).toBe(8 * 30 * H + 28 * H)
    expect((await steps()).at(-1)!.seconds).toBe(60 * H); expect(await last()).toBe("Party downtime: 3 days. It's now day 9, 28:00")
  })
  it('a Long Rest is still 8 hours', async () => {
    const id = crypto.randomUUID()
    await call(ann, 'start_rest', { p_campaign: camp, p_id: id, p_group: null, p_kind: 'long', p_hours: 8, p_hourly: false, p_fed: false })
    await call(ann, 'ready_rest', { p_rest: id, p_character: annChar, p_ready: true, p_plan: {}, p_food: [] })
    if ((await state()).rests.length) await call(ann, 'go_on_rest', { p_rest: id, p_from: 0 })
    expect((await state()).time.clock).toBe(9 * 30 * H + 6 * H)
  })
  it('a time past the end of a shorter day is its last moment', async () => {
    await move('set', 9 * 30 * H + 25 * H); await rules(20); expect((await state()).time.clock).toBe(10 * 20 * H - 1)
    await rules(); expect((await state()).time.clock).toBe(9 * 24 * H + 20 * H - 1)
  })
  it('new accounts can still be made', async () => { expect(await signUp(db, 'lateuser', 'long-enough')).toBeTruthy() })
})
