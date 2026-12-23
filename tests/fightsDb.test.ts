import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { makeDb, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, cat: string, camp: string, A: string, B: string, C: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = (who: string, fn: string, args = {}): Promise<any> => rpc(db, who, fn, args)
const state = async (who = dm) => (await call(who, 'party_state')).find((c: any) => c.id === camp)
const fight = async (who = dm) => (await state(who)).fights[0]
const newChar = async (who: string, name: string) => { const id = crypto.randomUUID(); await call(who, 'create_character', { p_id: id, p_data: { name }, p_history: {}, p_pictures: {}, p_format: 1 }); return id }
const named = async (x: string) => { const f = await fight(); return f.entries.find((e: any) => e.character === x || e.name === x) }
const join = (who: string, c: string) => call(who, 'join_fight', { p_character: c, p_id: crypto.randomUUID() })
const turn = async (who: string, x: string, what: string) => call(who, 'take_turn', { p_entry: (await named(x)).id, p_do: what })
const edit = async (who: string, x: string, set: object) => call(who, 'edit_entry', { p_entry: (await named(x)).id, p_set: set })
const next = async (who = dm) => { const f = await fight(); await call(who, 'next_turn', { p_fight: f.id, p_moves: f.moves }) }
const undo = async (who = dm) => { const f = await fight(); await call(who, 'undo_turn', { p_fight: f.id, p_moves: f.moves }) }
const setting = (s: object) => call(dm, 'save_campaign_settings', { p_campaign: camp, p_settings: s })
const add = async (...list: object[]) => call(dm, 'add_creatures', { p_fight: (await fight()).id, p_creatures: list })
/** "A! B Goblin." : ! acting, . done, ~ holding, in order */
const line = async () => { const f = await fight(), nm: any = { [A]: 'A', [B]: 'B', [C]: 'C' }; return `${f.round}: ${f.entries.map((e: any) => (nm[e.character] ?? e.name) + ({ acting: '!', done: '.', holding: '~' } as any)[e.state === 'waiting' ? '' : e.state]).join(' ').replace(/undefined/g, '')}` }
/** The DM starts one with everyone in, and the order is A 20, Goblin 15, B 10, C 5. */
const ordered = async (goblin: object | null = {}) => {
  await call(dm, 'start_fight', { p_campaign: camp, p_group: null, p_id: crypto.randomUUID(), p_characters: [A, B, C] })
  for (const [u, x, i] of [[ann, A, 20], [bob, B, 10], [cat, C, 5]] as const) await edit(u, x, { init: i })
  if (goblin) await add({ name: 'Goblin', init: 15, hp: 7, ac: 13, ...goblin })
  await call(dm, 'begin_order', { p_fight: (await fight()).id })
}

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  n++
  ;[dm, ann, bob, cat] = await Promise.all(['dm', 'ann', 'bob', 'cat'].map((x) => signUp(db, `${x}${n}user`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Test' })
  const code = (await call(dm, 'party_state'))[0].invite
  A = await newChar(ann, 'Ann'); B = await newChar(bob, 'Bob'); C = await newChar(cat, 'Cat')
  for (const [u, x] of [[ann, A], [bob, B], [cat, C]]) await call(u, 'join_campaign', { p_code: code, p_character: x })
  await call(dm, 'save_party_time', { p_campaign: camp, p_on: true, p_clock: 36000, p_start: { year: 1, month: 0, day: 1 } })
})

describe('a fight players start', () => {
  it('has everyone acting together until they have all rolled', async () => {
    await join(ann, A); await join(bob, B); await join(bob, B)
    expect(await line()).toBe('1: A! B!')
    await turn(ann, A, 'end'); expect(await line()).toBe('1: A. B!')
    await expect(turn(ann, B, 'end')).rejects.toThrow('no_permission')
    await turn(bob, B, 'end'); expect((await fight()).round).toBe(1)
    await next(bob)
    expect(await line()).toBe('2: A! B!'); expect((await state()).time.clock).toBe(36006)
    await edit(ann, A, { init: 5 }); expect((await fight()).ordered).toBe(false)
    await edit(bob, B, { init: 12 })
    expect(await line()).toBe('2: B! A'); expect((await state()).time.clock).toBe(36006)
  })
  it('says who counts the round at their own turn, and is over when they have all left', async () => {
    await join(ann, A); await turn(ann, A, 'end'); await next(ann)
    expect((await state(cat)).time.steps.at(-1)?.fight ?? { in: [A] }).toEqual({ in: [A] })
    const { rows } = await db.query<any>(`select kind, seconds, fight, who from private.party_steps where campaign_id = $1 order by n desc limit 1`, [camp])
    expect(rows[0]).toMatchObject({ kind: 'pass', fight: { in: [A] } }); expect(rows[0].who).toHaveLength(3)
    await call(ann, 'leave_fight', { p_entry: (await named(A)).id })
    expect(await fight()).toBeUndefined()
  })
  it('needs the permission to start in the main party, but not to join', async () => {
    const all = (await call(dm, 'get_party_stash', { p_campaign: camp })).roles.find((r: any) => r.everyone)
    await call(dm, 'save_role', { p_campaign: camp, p_id: all.id, p_name: 'Everyone', p_perms: ['split'] })
    await expect(join(ann, A)).rejects.toThrow('no_permission')
    await call(dm, 'start_fight', { p_campaign: camp, p_group: null, p_id: crypto.randomUUID(), p_characters: [] })
    await join(ann, A); expect(await line()).toBe('1: A!')
    await call(bob, 'split_off', { p_campaign: camp, p_characters: [B], p_name: 'Scouts' })
    await join(bob, B); expect((await state()).fights).toHaveLength(2)
  })
})

describe('turns in order', () => {
  it('pass from one to the next, and the round moves on when the DM says', async () => {
    await setting({ fightDm: true }); await ordered()
    expect(await line()).toBe('1: A! Goblin B C')
    await turn(ann, A, 'end'); await next(); await turn(bob, B, 'end')
    expect(await line()).toBe('1: A. Goblin. B. C!')
    await turn(cat, C, 'end'); expect(await line()).toBe('1: A. Goblin. B. C.')
    expect((await state()).time.clock).toBe(36000)
    await next(ann); expect(await line()).toBe('2: A! Goblin B C'); expect((await state()).time.clock).toBe(36006)
    await turn(ann, A, 'end'); await expect(turn(ann, 'Goblin', 'end')).rejects.toThrow('no_permission')
    await next(ann); expect(await line()).toBe('2: A. Goblin! B C') // players can't end an enemy's turn
  })
  it('wait for the DM when players may not move the fight on', async () => {
    await ordered(null)
    await turn(ann, A, 'end'); expect(await line()).toBe('1: A. B C')
    await expect(next(ann)).rejects.toThrow('no_permission')
    await next(); expect(await line()).toBe('1: A. B! C')
    // pressing twice counts once
    const f = await fight(); await Promise.all([0, 0].map(() => call(dm, 'next_turn', { p_fight: f.id, p_moves: f.moves })))
    expect(await line()).toBe('1: A. B. C!')
  })
  it('move the round on by themselves if the campaign says so', async () => {
    await setting({ fightDm: true, fightRound: 'auto' }); await ordered(null)
    for (const [u, x] of [[ann, A], [bob, B], [cat, C]]) await turn(u, x, 'end')
    expect(await line()).toBe('2: A! B C'); expect((await state()).time.clock).toBe(36006)
  })
  it('can be shared by players', async () => {
    await setting({ fightDm: true, fightTurns: 'between' }); await ordered()
    await turn(ann, A, 'end'); await next(); expect(await line()).toBe('1: A. Goblin. B! C!')
    await turn(cat, C, 'end'); expect(await line()).toBe('1: A. Goblin. B! C.')
    await turn(bob, B, 'end'); await setting({ fightTurns: 'same' }); await edit(bob, B, { init: 20 }); await next()
    expect(await line()).toBe('2: A! B! Goblin C')
  })
})

describe('undoing and holding', () => {
  it('gives a turn back until the next has used something', async () => {
    await setting({ fightDm: true }); await ordered(null)
    await turn(ann, A, 'end'); expect((await fight(ann)).entries[0].undo).toBe(true); expect((await fight(bob)).entries[0].undo).toBeUndefined()
    await turn(ann, A, 'undo'); expect(await line()).toBe('1: A! B C')
    await turn(ann, A, 'end'); await edit(bob, B, { used: true })
    expect((await fight(ann)).entries[0].undo).toBeUndefined()
    await expect(turn(ann, A, 'undo')).rejects.toThrow('too_late')
    await undo(); expect(await line()).toBe('1: A! B C')
    await turn(ann, A, 'end'); await turn(bob, B, 'end'); await expect(turn(ann, A, 'undo')).rejects.toThrow('too_late')
    await undo(); await undo(); expect(await line()).toBe('1: A! B C'); expect((await fight()).undo).toBe(false)
  })
  it('puts the clock back with the round', async () => {
    await setting({ fightDm: true, fightRound: 'auto' }); await ordered(null)
    await turn(ann, A, 'end'); await turn(bob, B, 'end'); await turn(cat, C, 'end')
    await turn(cat, C, 'undo')
    expect(await line()).toBe('1: A. B. C!'); expect((await state()).time.clock).toBe(36000)
    const { rows } = await db.query<any>(`select kind, seconds, fight from private.party_steps where campaign_id = $1 order by n desc limit 1`, [camp])
    expect(rows[0]).toMatchObject({ kind: 'set', fight: { back: true } }); expect(Number(rows[0].seconds)).toBe(0)
  })
  it('leaves what others did in a shared turn', async () => {
    await setting({ fightDm: true, fightTurns: 'between' }); await ordered(null); await add({ name: 'Ogre', init: 1 })
    await turn(ann, A, 'end'); await turn(bob, B, 'end'); await turn(cat, C, 'end')
    expect(await line()).toBe('1: A. B. C. Ogre!')
    await turn(ann, A, 'undo'); expect(await line()).toBe('1: A! B. C. Ogre')
    await turn(ann, A, 'end'); expect(await line()).toBe('1: A. B. C. Ogre!')
    await edit(dm, 'Ogre', { used: true }); await expect(turn(bob, B, 'undo')).rejects.toThrow('too_late')
  })
  it('lets a held turn step back in, and waits for it before the round moves on', async () => {
    await setting({ fightDm: true, fightRound: 'auto' }); await ordered()
    await turn(ann, A, 'hold'); expect(await line()).toBe('1: A~ Goblin! B C')
    await turn(ann, A, 'in'); expect(await line()).toBe('1: A! Goblin! B C')
    await turn(ann, A, 'hold'); await next(); await turn(bob, B, 'end'); await turn(cat, C, 'end')
    expect(await line()).toBe('1: A~ Goblin. B. C.')
    await turn(ann, A, 'end'); expect(await line()).toBe('2: A! Goblin B C')
    await turn(ann, A, 'hold'); await next(); await next(); await next(); expect(await line()).toBe('2: A~ Goblin. B. C.')
    await next(); expect(await line()).toBe('3: A! Goblin B C')
  })
})

describe('the tracker', () => {
  it('keeps enemies’ Hit Points, and hidden ones, from players', async () => {
    await ordered(); await add({ name: 'Assassin', init: 30, hidden: true })
    expect((await fight()).entries.map((e: any) => e.name)).toContain('Assassin')
    const seen = (await fight(ann)).entries
    expect(seen).toHaveLength(4); expect(seen[1]).toEqual({ id: seen[1].id, character: null, name: 'Goblin', init: 15, state: 'waiting' })
    expect((await fight()).entries.find((e: any) => e.name === 'Goblin')).toMatchObject({ hp: 7, max: 7, ac: 13 })
    // it has no turn until it appears, and then not in a round its place has passed in
    await next(); await edit(dm, 'Assassin', { hidden: false })
    expect(await line()).toBe('1: Assassin. A. Goblin! B C')
    await expect(call(ann, 'add_creatures', { p_fight: (await fight()).id, p_creatures: [{ name: 'x' }] })).rejects.toThrow('no_permission')
    await expect(edit(ann, 'Goblin', { init: 1 })).rejects.toThrow('no_permission'); await expect(edit(ann, A, { hp: 1 })).rejects.toThrow('no_permission')
  })
  it('puts someone between two others', async () => {
    await ordered(); const f = await fight(), id = f.entries.map((e: any) => e.id)
    await call(dm, 'order_fight', { p_fight: f.id, p_entry: id[3], p_order: [id[0], id[3], id[1], id[2]] })
    expect((await fight()).entries.map((e: any) => e.init)).toEqual([20, 15, 15, 10]); expect(await line()).toBe('1: A! C Goblin B')
  })
  it('keeps in those the DM put in', async () => {
    await ordered(null)
    await expect(call(bob, 'leave_fight', { p_entry: (await named(B)).id })).rejects.toThrow('kept_in')
    await call(dm, 'leave_fight', { p_entry: (await named(A)).id }); expect(await line()).toBe('1: B! C')
    await call(dm, 'end_fight', { p_fight: (await fight()).id }); expect(await fight()).toBeUndefined()
  })
})

describe('time beside a fight', () => {
  it('waits for it, and a fight waits for a rest', async () => {
    const pass = async () => call(dm, 'move_party_time', { p_campaign: camp, p_id: crypto.randomUUID(), p_from: (await state()).time.step, p_kind: 'pass', p_seconds: 60 })
    const rest = (id: string) => call(dm, 'start_rest', { p_campaign: camp, p_id: id, p_group: null, p_kind: 'short', p_hours: 1, p_hourly: false, p_fed: false })
    await ordered(null)
    await expect(pass()).rejects.toThrow('fighting'); await expect(rest(crypto.randomUUID())).rejects.toThrow('fighting')
    await call(dm, 'end_fight', { p_fight: (await fight()).id }); await pass()
    await rest(crypto.randomUUID()); await expect(join(ann, A)).rejects.toThrow('resting')
  })
  it('works without party time, and leaves everyone’s own clock to them', async () => {
    await call(dm, 'save_party_time', { p_campaign: camp, p_on: false, p_clock: 0, p_start: null })
    await setting({ fightDm: true, fightRound: 'auto' }); await ordered(null)
    for (const [u, x] of [[ann, A], [bob, B], [cat, C]]) await turn(u, x, 'end')
    expect(await line()).toBe('2: A! B C'); expect((await state(ann)).own.steps).toEqual([])
  })
  it('leaves behind those who go to another group', async () => {
    await ordered(null); await call(cat, 'split_off', { p_campaign: camp, p_characters: [C], p_name: 'Scouts' })
    expect(await line()).toBe('1: A! B')
  })
  it('only takes settings it knows', async () => {
    await setting({ restWait: 30, fightTurns: 'same' }); expect((await state()).settings).toEqual({ restWait: 30, fightTurns: 'same' })
    for (const s of [{ restWait: 2 }, { restWait: 'x' }, { fightRound: 'never' }, { fightDm: 1 }, { other: 1 }]) await expect(setting(s)).rejects.toThrow('bad_data')
  })
})
