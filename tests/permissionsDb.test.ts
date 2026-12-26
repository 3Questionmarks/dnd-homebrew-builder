import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { as, everyoneMay, makeDb, migrate, PERMS, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, camp: string, annChar: string, bobChar: string
/* eslint-disable @typescript-eslint/no-explicit-any */
const call = <T = any>(who: string, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<T>
const newChar = async (who: string, name: string) => {
  const id = crypto.randomUUID()
  await call(who, 'create_character', { p_id: id, p_data: { name, inventory: [{ uid: 'rope', itemId: 'rope', qty: 3 }, { uid: 'gem', custom: { id: 'g', name: 'Gem', type: 'gear' }, qty: 1 }], currency: { gp: 10 } }, p_history: {}, p_pictures: {}, p_format: 1 })
  return id
}
const stash = () => call(dm, 'get_party_stash', { p_campaign: camp })
const roles = async () => (await stash()).roles as { id: string; name: string; perms: string[]; everyone: boolean; holders: string[] }[]
/** Everyone may do nothing, and Ann holds a role that allows these. */
const only = async (...perms: string[]) => {
  await everyoneMay(db, dm, camp, [])
  const had = (await roles()).find((r) => r.name === 'Test')
  await call(dm, 'save_role', { p_campaign: camp, p_id: had?.id ?? null, p_name: 'Test', p_perms: perms })
  if (!had) await call(dm, 'assign_role', { p_role: (await roles()).find((r) => r.name === 'Test')!.id, p_character: annChar, p_on: true })
}
const no = (p: Promise<unknown>) => expect(p).rejects.toThrow('no_permission')
const TORCH = { uid: 'x', itemId: 'torch', qty: 5 }, IDOL = { uid: 'y', custom: { id: 'c', name: 'Idol', type: 'gear' }, qty: 1 }
const add = (who: string, item: object = TORCH, to: object = {}) => call(who, 'party_add', { p_campaign: camp, p_items: [item], p_to: to, p_name: 'Thing', p_stack: true })
const give = (who: string, char: string, uid: string) => call(who, 'party_give', { p_character: char, p_uid: uid, p_qty: 1, p_to: {}, p_name: uid, p_stack: true, p_format: 1 })
const take = (who: string, item: string, char: string) => call(who, 'party_take', { p_item: item, p_character: char, p_qty: 1, p_name: 'Thing', p_stack: true, p_format: 1 })
const move = (who: string, item: string, to: object) => call(who, 'party_move', { p_item: item, p_qty: 1, p_to: to, p_name: 'Thing', p_stack: true })
const remove = (who: string, item: string) => call(who, 'party_remove', { p_item: item, p_qty: 1, p_name: 'Thing' })
const gold = (who: string, from: object, ...to: object[]) => call(who, 'party_gold', { p_campaign: camp, p_from: from, p_to: to, p_format: 1 })
const purse = async (who: string, id: string) => (await call(who, 'get_character', { p_id: id })).data.currency.gp

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60_000)
beforeEach(async () => {
  const k = ++n
  ;[dm, ann, bob] = await Promise.all(['dm', 'ann', 'bob'].map((x) => signUp(db, `${x}${k}r`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Party' })
  const code = (await call(dm, 'party_state'))[0].invite
  annChar = await newChar(ann, 'Vex'); bobChar = await newChar(bob, 'Bix')
  await call(ann, 'join_campaign', { p_code: code, p_character: annChar }); await call(bob, 'join_campaign', { p_code: code, p_character: bobChar })
})

describe('roles', () => {
  it('a new campaign starts with Everyone and the starting roles, held by nobody', async () => {
    const rs = await roles()
    expect(rs.map((r) => r.name)).toEqual(['Everyone', 'Party leader', 'Gold keeper', 'Quartermaster', 'Timekeeper', 'Quest keeper'])
    expect(rs.every((r) => !r.holders.length)).toBe(true)
    expect(rs[0].perms).toEqual(expect.arrayContaining(['gold_add', 'items_take'])); expect(rs[0].perms).not.toContain('gold_take')
    // together they cover everything but running fights, which stays with the DM
    expect([...new Set(rs.flatMap((r) => r.perms))].sort()).toEqual([...PERMS.filter((p) => p !== 'fights_run'), 'roles'].sort())
  })
  it("Everyone can't be removed, renamed, handed out or allowed to hand out roles", async () => {
    const all = (await roles())[0]
    await call(dm, 'delete_role', { p_campaign: camp, p_id: all.id }); await call(dm, 'save_role', { p_campaign: camp, p_id: all.id, p_name: 'Nobody', p_perms: ['casts'] })
    expect((await roles())[0]).toMatchObject({ name: 'Everyone', perms: ['casts'] })
    await expect(call(dm, 'save_role', { p_campaign: camp, p_id: all.id, p_name: 'x', p_perms: ['roles'] })).rejects.toThrow('bad_data')
    await expect(call(dm, 'assign_role', { p_role: all.id, p_character: annChar, p_on: true })).rejects.toThrow('not_found')
    await expect(call(ann, 'save_role', { p_campaign: camp, p_id: all.id, p_name: 'x', p_perms: PERMS })).rejects.toThrow('not_found')
  })
  it('go back to how they start, keeping who holds them and the DM\'s own', async () => {
    const rs = await roles(), keeper = rs.find((r) => r.name === 'Gold keeper')!
    await only('casts'); await call(dm, 'assign_role', { p_role: keeper.id, p_character: bobChar, p_on: true })
    await call(dm, 'save_role', { p_campaign: camp, p_id: keeper.id, p_name: 'gold keeper', p_perms: [] }); await call(dm, 'delete_role', { p_campaign: camp, p_id: rs[4].id })
    await call(dm, 'reset_roles', { p_campaign: camp })
    const now = await roles(), by = (x: string) => now.find((r) => r.name === x)!
    expect(by('Everyone').perms).toEqual(rs[0].perms); expect(by('gold keeper')).toMatchObject({ holders: [bobChar], perms: keeper.perms })
    expect(by('Test')).toMatchObject({ holders: [annChar], perms: ['casts'] }); expect(by('Timekeeper').perms).toEqual(rs[4].perms); expect(now).toHaveLength(7)
  })
  it('can each have an icon, which the DM picks or uploads and the whole campaign sees', async () => {
    const [all, lead] = await roles(), set = (who: string, id: string, icon: object | null) => call(who, 'set_role_icon', { p_campaign: camp, p_id: id, p_icon: icon })
    const icon = async () => (await call(ann, 'get_party_stash', { p_campaign: camp })).roles[1].icon
    const folder = `${dm}/${camp}`, pic = { img: 'imgabc123', file: `${folder}/imgabc123-ff` }, before = (await stash()).version
    expect(await icon()).toBeNull()
    await set(dm, lead.id, { icon: 'roleFlag' }); expect(await icon()).toEqual({ icon: 'roleFlag' }); expect((await stash()).version).toBeGreaterThan(before)
    await call(dm, 'save_role', { p_campaign: camp, p_id: lead.id, p_name: 'Boss', p_perms: [] }); expect(await icon()).toEqual({ icon: 'roleFlag' })
    await expect(set(ann, lead.id, { icon: 'dm' })).rejects.toThrow('not_found'); await expect(set(dm, all.id, { icon: 'dm' })).rejects.toThrow('not_found')
    for (const bad of [{}, [], { icon: '<b>' }, { icon: 5 }, { icon: 'dm', x: 1 }, { img: 'imgabc123' }, { ...pic, file: `${ann}/${camp}/imgabc123-ff` }]) await expect(set(dm, lead.id, bad), JSON.stringify(bad)).rejects.toThrow('bad_data')
    for (const f of [pic.file, `${folder}/imgother-ff`]) await as(db, dm, `insert into storage.objects (bucket_id, name, metadata) values ('pictures', $1, '{"size": 10}')`, [f])
    const sees = async (who: string) => (await as<{ name: string }>(db, who, `select name from storage.objects where name like $1`, [`${folder}/%`])).map((x) => x.name)
    expect(await sees(ann)).toEqual([]); await set(dm, lead.id, pic); expect(await icon()).toEqual(pic); expect(await sees(ann)).toEqual([pic.file])
    expect(await sees(await signUp(db, `out${n}r`, 'long-enough'))).toEqual([])
    await set(dm, lead.id, null); expect(await icon()).toBeNull(); expect(await sees(ann)).toEqual([])
  })
})

describe('each permission', () => {
  it('items: add, custom, take, move and remove', async () => {
    await only(); for (const f of [add(ann), add(ann, IDOL), give(ann, annChar, 'rope'), give(ann, annChar, 'gem')]) await no(f)
    await only('items_add'); await add(ann); await give(ann, annChar, 'rope'); await no(add(ann, IDOL)); await no(give(ann, annChar, 'gem'))
    await only('custom_add'); await add(ann, IDOL); await give(ann, annChar, 'gem'); await no(add(ann))
    const id = (await stash()).items[0].id
    await only('items_add', 'items_move', 'items_remove'); await no(take(ann, id, annChar))
    await only('items_take', 'items_remove'); await take(ann, id, annChar); await no(move(ann, id, { carrier: annChar }))
    await only('items_take', 'items_move'); await no(remove(ann, id)); await move(ann, id, { carrier: annChar })
    await only('items_remove'); await remove(ann, id)
    await no(remove(bob, id)); await remove(dm, id)
  })
  it('what you carry you can always take back or put down', async () => {
    await add(dm, TORCH, { carrier: annChar }); await gold(dm, { new: true }, { carrier: annChar, coins: { gp: 9 } }); await only()
    const id = (await stash()).items[0].id
    await take(ann, id, annChar); await move(ann, id, {}); await no(remove(ann, id)); await no(take(bob, id, bobChar))
    await gold(ann, { carrier: annChar }, { character: annChar, coins: { gp: 2 } }); await gold(ann, { carrier: annChar }, { coins: { gp: 1 } })
    for (const to of [{ spent: true }, { character: bobChar }]) await no(gold(ann, { carrier: annChar }, { ...to, coins: { gp: 1 } }))
    await no(gold(bob, { carrier: annChar }, { character: bobChar, coins: { gp: 1 } })); await no(gold(ann, {}, { character: annChar, coins: { gp: 1 } }))
    expect(await purse(ann, annChar)).toBe(12)
  })
  it('gold: add, take and manage', async () => {
    await gold(dm, { new: true }, { coins: { gp: 20 } })
    await only('gold_take', 'gold_manage'); await no(gold(ann, { new: true }, { coins: { gp: 1 } })); await no(gold(ann, { character: annChar }, { coins: { gp: 1 } }))
    await only('gold_add'); await gold(ann, { character: annChar }, { coins: { gp: 1 } }); await no(gold(ann, {}, { character: annChar, coins: { gp: 1 } }))
    await only('gold_take'); await gold(ann, {}, { character: annChar, coins: { gp: 1 } })
    for (const to of [[{ spent: true, coins: { gp: 1 } }], [{ carrier: annChar, coins: { gp: 1 } }], [{ character: annChar, coins: { gp: 1 } }, { character: bobChar, coins: { gp: 1 } }]]) await no(gold(ann, {}, ...to))
    await only('gold_manage'); await gold(ann, {}, { spent: true, coins: { gp: 1 } }); await gold(ann, {}, { carrier: annChar, coins: { gp: 1 } }); await no(gold(ann, {}, { character: annChar, coins: { gp: 1 } }))
  })
  it('storage, buffs and homebrew', async () => {
    const base = (who: string, id: string | null = null) => call(who, 'save_base', { p_campaign: camp, p_id: id, p_name: 'Keep', p_reachable: true })
    const cast = (who: string, from: string | null) => call(who, 'send_casts', { p_campaign: camp, p_caster: from, p_group: crypto.randomUUID(), p_to: [bobChar], p_what: { name: 'Haste', effect: 'hasted' }, p_concentration: false, p_format: 1 })
    const hb = (who: string) => call(who, 'submit_homebrew', { p_campaign: camp, p_key: 'item:x', p_kind: 'item', p_name: 'X', p_text: 'id: x' })
    await only(); await no(base(ann)); await no(cast(ann, annChar)); await no(hb(ann)); await cast(dm, null)
    await only('storage'); await base(ann); const id = (await stash()).bases[0].id; await base(ann, id); await no(call(bob, 'delete_base', { p_campaign: camp, p_id: id })); await call(ann, 'delete_base', { p_campaign: camp, p_id: id })
    await only('casts'); await cast(ann, annChar); await only('homebrew'); await hb(ann)
  })
  it('time: pass, set and rests', async () => {
    await call(dm, 'save_party_time', { p_campaign: camp, p_on: true, p_clock: 36000, p_start: { year: 1, month: 1, day: 1 } })
    const go = async (kind: string, seconds: number | null = 60, rest: object | null = null) => call(ann, 'move_party_time', { p_campaign: camp, p_id: crypto.randomUUID(), p_from: (await call(dm, 'party_state'))[0].time.step, p_kind: kind, p_seconds: seconds, p_rest: rest })
    const all = { pass: () => go('pass'), set: () => go('set', 5000), rest: () => go('rest', null, { kind: 'short', hours: 1 }) }
    for (const [perm, can] of [['time_pass', 'pass'], ['time_set', 'set'], ['rest_start', 'rest']]) {
      await only(perm)
      for (const [k, f] of Object.entries(all)) if (k === can) await f(); else await no(f())
    }
  })
  it('quests: add, complete and edit', async () => {
    const Q = (id: string, p: object = {}) => ({ id, name: 'Ring', objectives: [{ id: 'o', text: 'Ask' }], status: 'active', ...p })
    const save = async (who: string, q: any) => call(who, 'save_quest', { p_campaign: camp, p_id: q.id, p_base: (await call(dm, 'get_party_quests', { p_campaign: camp })).quests.find((x: any) => x.data.id === q.id)?.version ?? 0, p_data: q })
    const del = (who: string, id: string) => call(who, 'delete_quest', { p_campaign: camp, p_id: id })
    const text = Q('dm', { reward: '5' }), tick = Q('dm', { objectives: [{ id: 'o', text: 'Ask', done: true }] }), done = Q('dm', { status: 'done', endedAt: 5 })
    await save(dm, Q('dm'))
    await only(); for (const q of [Q('ann'), text, tick, done, Q('dm', { links: [{ id: 'ann' }] })]) await no(save(ann, q))
    await only('quests_add'); await save(ann, Q('ann')); await save(ann, Q('ann', { reward: '9', objectives: [{ id: 'o', text: 'Ask Mira' }, { id: 'p', text: 'Go' }] }))
    for (const q of [text, tick, done, Q('ann', { status: 'done' })]) await no(save(ann, q))
    await save(ann, Q('dm', { links: [{ id: 'ann' }] })); await no(del(ann, 'dm'))
    expect((await call(ann, 'get_party_quests', { p_campaign: camp })).quests.map((q: any) => [q.data.id, q.mine])).toEqual([['ann', true], ['dm', false]])
    await del(ann, 'ann'); await save(dm, Q('dm'))
    await only('quests_complete'); await save(ann, tick); await save(ann, Q('dm')); await save(ann, done); await save(ann, Q('dm')); await no(save(ann, text)); await no(save(ann, Q('x'))); await no(del(ann, 'dm'))
    await only('quests_edit'); await save(ann, text); await no(save(ann, tick)); await no(save(ann, Q('x'))); await save(dm, Q('dm')); await del(ann, 'dm')
  })
})

describe("the party's gold to someone else", () => {
  const gifts = async (who: string) => (await call(who, 'party_state'))[0].gifts as any[]
  const answer = (who: string, id: string, a = 'accept') => call<string>(who, 'answer_gift', { p_gift: id, p_answer: a, p_format: 1 })
  beforeEach(async () => { await gold(dm, { new: true }, { coins: { gp: 30 } }); await only('gold_take', 'gold_manage') })
  it('waits for them to accept, and stays the party\'s until then', async () => {
    await gold(ann, {}, { character: annChar, coins: { gp: 5 } }, { character: bobChar, coins: { gp: 5 } })
    expect([await purse(ann, annChar), await purse(bob, bobChar)]).toEqual([15, 10]); expect((await stash()).purses[0].coins).toEqual({ gp: 25 })
    const [g] = await gifts(bob); expect(g).toMatchObject({ party: true, carry: false, coins: { gp: 5 }, from: annChar })
    await expect(answer(ann, g.id)).rejects.toThrow('not_found')
    expect(await answer(bob, g.id)).toBe('done'); expect(await answer(bob, g.id)).toBe('gone')
    expect([await purse(ann, annChar), await purse(bob, bobChar)]).toEqual([15, 15]); expect((await stash()).purses[0].coins).toEqual({ gp: 20 })
    expect((await call(dm, 'party_state'))[0].events[0]).toMatchObject({ name: 'Bix', text: 'Accepted 5 GP from the party gold' })
  })
  it('is turned down, or gone once it has been spent', async () => {
    await gold(ann, {}, { character: bobChar, coins: { gp: 20 } }); await answer(bob, (await gifts(bob))[0].id, 'decline')
    expect((await call(dm, 'party_state'))[0].events[0].text).toBe('Turned down 20 GP of the party gold from Vex')
    await gold(ann, {}, { character: bobChar, coins: { gp: 20 } }); await gold(dm, {}, { spent: true, coins: { gp: 15 } })
    expect(await answer(bob, (await gifts(bob))[0].id)).toBe('gone'); expect(await purse(bob, bobChar)).toBe(10); expect((await stash()).purses[0].coins).toEqual({ gp: 15 })
  })
  it('goes straight there from the DM, and only to this campaign', async () => {
    await gold(dm, {}, { character: bobChar, coins: { gp: 5 } }); expect(await purse(bob, bobChar)).toBe(15); expect(await gifts(bob)).toEqual([])
    await expect(gold(ann, {}, { character: await newChar(bob, 'Other'), coins: { gp: 5 } })).rejects.toThrow('not_found')
  })
})

it('campaigns from before keep what everyone could do', async () => {
  const at = '20261223173600', old = await makeDb(at); await old.query(`select private.set_signup_code('long-enough')`)
  const d = await signUp(old, 'olddm', 'long-enough'), p = await signUp(old, 'player', 'long-enough'), o = (who: string, fn: string, args = {}) => rpc(old, who, fn, args)
  const make = async (name: string) => {
    const id = await o(d, 'create_campaign', { p_name: name }), char = crypto.randomUUID()
    await o(p, 'create_character', { p_id: char, p_data: { name: 'Vex' }, p_history: {}, p_pictures: {}, p_format: 1 })
    await o(p, 'join_campaign', { p_code: (await o(d, 'party_state')).find((c: any) => c.id === id).invite, p_character: char })
    return { id, char, role: async (r: string) => (await o(d, 'get_party_stash', { p_campaign: id })).roles.find((x: any) => x.name === r) }
  }
  const plain = await make('Plain'), held = await make('Held')
  await o(d, 'assign_role', { p_role: (await held.role('Gold keeper')).id, p_character: held.char, p_on: true })
  await o(d, 'save_role', { p_campaign: held.id, p_id: null, p_name: 'Scribe', p_perms: ['quests', 'time'] })
  await o(d, 'set_dm_only', { p_campaign: held.id, p_perms: ['time'] })
  await migrate(old, at)
  const perms = async (c: typeof plain, r: string) => [...(await c.role(r)).perms].sort(), ALWAYS = ['gold_add', 'items_add', 'custom_add', 'split', 'turns_start', 'casts', 'homebrew']
  const GOLD = ['gold_manage', 'gold_take'], ITEMS = ['items_take', 'items_move', 'items_remove', 'custom_edit', 'food'], TIME = ['time_pass', 'time_set', 'rest_start', 'downtime_start'], QUESTS = ['quests_add', 'quests_complete', 'quests_edit', 'rewards']
  expect(await perms(plain, 'Everyone')).toEqual([...ALWAYS, ...GOLD, ...ITEMS, ...TIME, ...QUESTS].sort())
  expect(await perms(held, 'Everyone')).toEqual([...ALWAYS, ...ITEMS, ...QUESTS].sort()) // gold has a keeper, and the DM kept time
  expect(await held.role('Gold keeper')).toMatchObject({ perms: GOLD, holders: [held.char] })
  expect(await perms(held, 'Scribe')).toEqual([...QUESTS].sort()); expect(await perms(held, 'Timekeeper')).toEqual([])
  expect(await perms(plain, 'Party leader')).toEqual(['roles'])
}, 60_000)
