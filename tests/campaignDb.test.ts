import { readFileSync } from 'node:fs'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { SECTIONS, sectionOf } from '../src/online/sections'
import { as, makeDb, migrate, rpc, signUp } from './support/db'

let db: PGlite, n = 0, dm: string, ann: string, bob: string, stranger: string, camp: string, annChar: string, bobChar: string
const DATA = {
  name: 'Vex', level: 3, hp: { current: 20, temp: 0 }, notes: 'my secret notes', journal: [{ id: 'j', title: 't', html: 'secret journal' }],
  quests: [{ id: 'q', name: 'secret quest' }], details: { age: '30', backstory: 'secret past <img data-img="imgback">', ideals: 'secret ideal', brandNew: 'secret detail' },
  portrait: { img: 'imgface' }, somethingNew: 'secret field', settings: { xp: 5, themeColors: { bg: 'red' } }, inventory: [],
}
const call = <T = any>(who: string | null, fn: string, args = {}) => rpc(db, who, fn, args) as Promise<T> // eslint-disable-line @typescript-eslint/no-explicit-any
const newChar = async (who: string, data: object = DATA) => {
  const id = crypto.randomUUID()
  await call(who, 'create_character', { p_id: id, p_data: data, p_history: {}, p_pictures: { imgback: 'imgback-1', imgface: 'imgface-1' }, p_format: 1 })
  return id
}
const invite = async () => (await call(dm, 'party_state'))[0].invite as string
const state = async (who: string) => (await call(who, 'party_state'))[0]
const edit = (who: string, id: string, base: number, set: object, unset: string[] = []) =>
  as<{ r: any }>(db, who, `select public.edit_party_sheet($1, $2, $3, $4, 'did it', 1) as r`, [id, base, JSON.stringify(set), unset]).then((r) => r[0].r) // eslint-disable-line @typescript-eslint/no-explicit-any

beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60000)
beforeEach(async () => {
  const k = ++n
  ;[dm, ann, bob, stranger] = await Promise.all(['dm', 'ann', 'bob', 'str'].map((x) => signUp(db, `${x}${k}`, 'long-enough')))
  camp = await call(dm, 'create_campaign', { p_name: 'Curse' })
  annChar = await newChar(ann); bobChar = await newChar(bob, { ...DATA, name: 'Bix' })
  const code = await invite()
  await call(ann, 'join_campaign', { p_code: code.toUpperCase(), p_character: annChar })
  await call(bob, 'join_campaign', { p_code: code, p_character: bobChar })
})

describe('joining', () => {
  it('needs the code, and a character of your own that is not in one already', async () => {
    const mine = await newChar(stranger)
    await expect(call(stranger, 'join_campaign', { p_code: 'nope', p_character: mine })).rejects.toThrow('bad_invite')
    await expect(call(stranger, 'join_campaign', { p_code: await invite(), p_character: annChar })).rejects.toThrow('not_found')
    await expect(call(ann, 'join_campaign', { p_code: await invite(), p_character: annChar })).rejects.toThrow('already_in_campaign')
  })
  it('a new code stops the old one, and only the DM sees it', async () => {
    const old = await invite()
    await expect(call(ann, 'new_invite', { p_id: camp })).rejects.toThrow('not_found')
    await call(dm, 'new_invite', { p_id: camp })
    expect(await call(stranger, 'find_campaign', { p_code: old })).toBeNull()
    expect((await call(stranger, 'find_campaign', { p_code: await invite() })).name).toBe('Curse')
    expect((await call(stranger, 'find_campaign', { p_code: await invite() })).party_quests).toBe(true)
    await call(dm, 'save_campaign_settings', { p_campaign: camp, p_settings: { questShare: 'own' } })
    expect((await call(stranger, 'find_campaign', { p_code: await invite() })).party_quests).toBe(false)
    expect((await state(ann)).invite).toBeNull()
  })
  it('players can leave, the DM can remove, others cannot', async () => {
    await expect(call(bob, 'leave_campaign', { p_character: annChar })).rejects.toThrow('not_found')
    await call(ann, 'leave_campaign', { p_character: annChar }); await call(dm, 'leave_campaign', { p_character: bobChar })
    expect((await state(dm)).members).toEqual([])
    expect(await call(ann, 'party_state')).toEqual([])
    expect((await call(ann, 'get_character', { p_id: annChar })).data.name).toBe('Vex')
  })
})

describe('what others can see', () => {
  it('strangers get nothing', async () => {
    expect(await call(stranger, 'party_state')).toEqual([])
    expect(await call(stranger, 'get_campaign', { p_id: camp })).toBeNull()
    expect(await call(stranger, 'get_party_sheet', { p_character: annChar })).toBeNull()
    await expect(call(null, 'party_state')).rejects.toThrow()
  })
  it('hidden sections and unknown fields are never sent', async () => {
    const other = await call(bob, 'get_party_sheet', { p_character: annChar })
    expect(other.data.name).toBe('Vex')
    expect(other.data.details).toEqual({ age: '30' })
    expect(JSON.stringify(other)).not.toMatch(/secret|imgback|themeColors/)
    expect(JSON.stringify(await call(bob, 'party_state'))).not.toMatch(/secret/)
    const seen = await call(dm, 'get_party_sheet', { p_character: annChar })
    expect(seen.data.details).toEqual({ age: '30', backstory: DATA.details.backstory, ideals: 'secret ideal' })
    expect(seen.data.notes).toBe('my secret notes')
    expect(JSON.stringify(seen)).not.toMatch(/secret field|secret detail/)
    await call(ann, 'set_visibility', { p_character: annChar, p_visibility: { notes: 'me', journal: 'me', quests: 'me' } })
    expect(JSON.stringify(await call(dm, 'get_party_sheet', { p_character: annChar }))).not.toMatch(/secret notes|secret journal|secret quest/)
    expect(await call(bob, 'get_character', { p_id: annChar })).toBeNull()
    expect(await call(dm, 'get_character', { p_id: annChar })).toBeNull()
    expect(await call(dm, 'list_versions', { p_id: annChar })).toEqual([])
  })
  it('the player decides, at once', async () => {
    await expect(call(bob, 'set_visibility', { p_character: annChar, p_visibility: { backstory: 'all' } })).rejects.toThrow('not_found')
    await expect(call(dm, 'set_visibility', { p_character: annChar, p_visibility: { notes: 'all' } })).rejects.toThrow('not_found')
    await expect(call(ann, 'set_visibility', { p_character: annChar, p_visibility: { notes: 'everyone' } })).rejects.toThrow('bad_data')
    await call(ann, 'set_visibility', { p_character: annChar, p_visibility: { backstory: 'me', notes: 'all', about: 'dm' } })
    const other = await call(bob, 'get_party_sheet', { p_character: annChar }), seen = await call(dm, 'get_party_sheet', { p_character: annChar })
    expect(other.data.notes).toBe('my secret notes'); expect(other.data.details).toEqual({})
    expect(seen.data.details).toEqual({ age: '30', ideals: 'secret ideal' })
  })
  it('pictures follow the section they are in', async () => {
    const path = (f: string) => `${ann}/${annChar}/${f}`
    for (const f of ['imgback-1', 'imgface-1', 'stray-1']) await as(db, ann, `insert into storage.objects (bucket_id, name, metadata) values ('pictures', $1, '{"size": 1}')`, [path(f)])
    const list = async (who: string) => (await as<{ name: string }>(db, who, `select name from storage.objects where name like $1 order by name`, [`${ann}/%`])).map((r) => r.name.split('/')[2])
    expect(await list(bob)).toEqual(['imgface-1'])
    expect(await list(dm)).toEqual(['imgback-1', 'imgface-1'])
    expect(await list(stranger)).toEqual([])
    expect(await as(db, dm, `delete from storage.objects where name = $1 returning name`, [path('imgface-1')])).toEqual([])
    await expect(as(db, dm, `insert into storage.objects (bucket_id, name) values ('pictures', $1)`, [path('x')])).rejects.toThrow()
  })
  it('every field the app saves has a section, and every section a setting in the app', async () => {
    const src = readFileSync(new URL('../src/engine/types.ts', import.meta.url), 'utf8')
    const body = src.slice(src.indexOf('export interface Character {'), src.indexOf('export interface RolledDie'))
    const keys = [...body.matchAll(/^ {2}(?:\/\*\*.*\*\/ )?(\w+)\??:/gm)].map((m) => m[1]).filter((k) => k !== 'id' && k !== 'details')
    expect(keys.length).toBeGreaterThan(60)
    const { rows } = await db.query<{ k: string }>(`select k from unnest($1::text[]) k where private.section_of(k) is null`, [keys])
    expect(rows).toEqual([])
    const details = ['age', 'alignment', 'faith', 'lifestyle', 'gender', 'personality', 'backstory', 'enemies', 'other'].map((d) => `details.${d}`)
    for (const k of [...keys, ...details]) {
      const { rows: [r] } = await db.query<{ s: string }>(`select private.section_of($1) s`, [k])
      expect(r.s === 'sheet' ? null : r.s, k).toBe(sectionOf(k))
    }
    for (const x of SECTIONS) expect((await db.query<{ s: string }>(`select private.section_default($1) s`, [x.id])).rows[0].s, x.id).toBe(x.start)
    expect((await call(bob, 'get_party_sheet', { p_character: annChar })).hidden.sort()).toEqual(SECTIONS.filter((x) => x.start !== 'all').map((x) => x.id).sort())
  })
})

describe("cards' pictures", () => {
  const save = (who: string, credit: string) => call(who, 'save_account', { p_base: 0, p_data: { cardPictures: { pics: { cardSun: 'imgsun', cardKey: 'imgkey' }, credit, link: 'https://art.example' } }, p_pictures: { imgsun: 'imgsun-1', imgother: 'imgother-1' }, p_format: 1 })
  const add = (who: string, file: string) => as(db, who, `insert into storage.objects (bucket_id, name, metadata) values ('pictures', $1, '{"size": 1}')`, [`${who}/account/${file}`])
  const seen = async (who: string | null, whose: string) => (await as<{ name: string }>(db, who, `select name from storage.objects where name like $1 order by name`, [`${whose}/account/%`])).map((r) => r.name.split('/')[2])
  it("are the DM's, or another player's, and only for those they play with", async () => {
    expect(await call(ann, 'get_card_pictures', { p_campaign: camp })).toBeNull()
    await save(bob, 'Bob')
    expect((await call(ann, 'get_card_pictures', { p_campaign: camp })).credit).toBe('Bob')
    await save(dm, 'An artist'); await add(dm, 'imgsun-1'); await add(dm, 'imgother-1')
    expect(await call(ann, 'get_card_pictures', { p_campaign: camp })).toEqual({ credit: 'An artist', link: 'https://art.example', pics: { cardSun: { img: 'imgsun', file: `${dm}/account/imgsun-1` } } })
    expect(await seen(ann, dm)).toEqual(['imgsun-1'])
    expect(await call(stranger, 'get_card_pictures', { p_campaign: camp })).toBeNull(); expect(await seen(stranger, dm)).toEqual([])
    expect(await call(stranger, 'get_site_cards')).toBeNull(); expect(await seen(null, dm)).toEqual([])
    await db.query(`select private.share_card_pictures((select username from private.profiles where user_id = $1))`, [dm])
    for (const who of [stranger, null]) { expect((await call(who, 'get_site_cards')).pics.cardSun.img).toBe('imgsun'); expect(await seen(who, dm)).toEqual(['imgsun-1']) }
    await db.query(`select private.share_card_pictures(null)`)
    expect(await seen(null, dm)).toEqual([])
    await call(ann, 'leave_campaign', { p_character: annChar })
    expect(await seen(ann, dm)).toEqual([]); expect(await call(ann, 'get_card_pictures', { p_campaign: camp })).toBeNull()
  })
})

describe('the new privacy defaults', () => {
  it('leave notes, journal and quests private for characters that joined before, and keep what a player chose', async () => {
    const next = '20261222194334', old = await makeDb(next)
    await old.query(`select private.set_signup_code('long-enough')`)
    const [d, a, b] = await Promise.all(['dungeon', 'anna', 'bobby'].map((x) => signUp(old, x, 'long-enough')))
    const id = await rpc(old, d, 'create_campaign', { p_name: 'Old' }), code = (await rpc(old, d, 'party_state'))[0].invite
    const chars: string[] = []
    for (const who of [a, b]) {
      const c = crypto.randomUUID(); chars.push(c)
      await rpc(old, who, 'create_character', { p_id: c, p_data: DATA, p_history: [], p_pictures: {}, p_format: 1 })
      await rpc(old, who, 'join_campaign', { p_code: code, p_character: c })
    }
    await rpc(old, b, 'set_visibility', { p_character: chars[1], p_visibility: { notes: 'all', allies: 'all' } })
    await migrate(old, next)
    const vis = (await rpc(old, d, 'party_state'))[0], sheet = (c: string, who = d) => rpc(old, who, 'get_party_sheet', { p_character: c })
    expect(vis.id).toBe(id)
    expect((await sheet(chars[0])).hidden.sort()).toEqual(['journal', 'notes', 'quests'])
    expect(JSON.stringify(await sheet(chars[0]))).not.toMatch(/secret notes|secret journal|secret quest/)
    expect((await sheet(chars[1], a)).hidden).not.toContain('allies')
    expect((await sheet(chars[1], a)).data.notes).toBe('my secret notes')
  }, 60000)
})

describe('the DM editing', () => {
  it('changes fields, keeps the version before, tells the player and says who did it', async () => {
    expect(await edit(dm, annChar, 1, { hp: { current: 13, temp: 0 }, 'details.age': '31', 'settings.xp': 9 }, ['level'])).toEqual({ version: 2 })
    const c = await call(ann, 'get_character', { p_id: annChar })
    expect(c.data).toMatchObject({ hp: { current: 13 }, notes: 'my secret notes', somethingNew: 'secret field', details: { age: '31', brandNew: 'secret detail' }, settings: { xp: 9, themeColors: { bg: 'red' } } })
    expect(c.data.level).toBeUndefined()
    expect(c.dm_version).toBe(2)
    expect((await call(ann, 'list_versions', { p_id: annChar })).map((v: { reason: string }) => v.reason)).toEqual(['dm'])
    expect((await state(bob)).events[0]).toMatchObject({ kind: 'dm', who: `dm${n}`, name: 'Vex', text: 'did it', mine: false })
  })
  it('only the DM can, not over a newer save, and not in "only me" sections', async () => {
    await expect(edit(bob, annChar, 1, { level: 9 })).rejects.toThrow('not_found')
    expect(await edit(dm, annChar, 7, { level: 9 })).toEqual({ conflict: true })
    await call(ann, 'set_visibility', { p_character: annChar, p_visibility: { notes: 'me', quests: 'me' } })
    for (const k of ['notes', 'questTags', 'details.brandNew', 'somethingNew', 'ownRules', 'details', 'id']) await expect(edit(dm, annChar, 1, { [k]: {} })).rejects.toThrow(/not_allowed|bad_data/)
    await expect(edit(dm, annChar, 1, {}, ['notes'])).rejects.toThrow('not_allowed')
    expect((await call(ann, 'get_character', { p_id: annChar })).version).toBe(1)
  })
  it('an edit to a hidden section is only in the history of those who can see it', async () => {
    await edit(dm, annChar, 1, { 'details.backstory': 'new' })
    expect((await state(ann)).events[0].kind).toBe('dm'); expect((await state(dm)).events[0].kind).toBe('dm')
    expect((await state(bob)).events.some((e: { kind: string }) => e.kind === 'dm')).toBe(false)
  })
})

describe('party card and history', () => {
  it('cards show to everyone, and an old one never replaces a new one', async () => {
    await call(ann, 'publish_card', { p_character: annChar, p_version: 5, p_card: { hp: 9 }, p_rules: { a: 1 } })
    await call(dm, 'publish_card', { p_character: annChar, p_version: 4, p_card: { hp: 1 }, p_rules: null })
    await expect(call(bob, 'publish_card', { p_character: annChar, p_version: 9, p_card: {}, p_rules: null })).rejects.toThrow('not_found')
    expect((await state(bob)).members[0].card).toEqual({ hp: 9 })
    await call(dm, 'publish_card', { p_character: annChar, p_version: 6, p_card: { hp: 2 }, p_rules: null })
    expect((await call(bob, 'get_party_sheet', { p_character: annChar })).rules).toEqual({ a: 1 })
  })
  it("players add their own entries, but can't pose as anyone or as the DM's tools", async () => {
    await call(ann, 'add_events', { p_campaign: camp, p_character: annChar, p_events: [{ kind: 'damage', text: 'Took 5 damage', time: Date.now() - 1000 }] })
    expect((await state(bob)).events[0]).toMatchObject({ kind: 'damage', who: `ann${n}`, name: 'Vex' })
    await expect(call(bob, 'add_events', { p_campaign: camp, p_character: annChar, p_events: [{ kind: 'damage', text: '', time: 1 }] })).rejects.toThrow('not_found')
    await expect(call(ann, 'add_events', { p_campaign: camp, p_character: annChar, p_events: [{ kind: 'dm', text: '', time: 1 }] })).rejects.toThrow('bad_data')
    await expect(call(ann, 'add_events', { p_campaign: camp, p_character: null, p_events: [] })).rejects.toThrow('not_found')
  })
  it('only new entries are sent after the first time', async () => {
    const last = (await state(bob)).events[0].id
    expect((await call(bob, 'party_state', { p_since: { [camp]: last } }))[0].events).toEqual([])
  })
})

describe('rules and homebrew', () => {
  const send = (who: string, text: string, key = 'feat:lucky') => call(who, 'submit_homebrew', { p_campaign: camp, p_key: key, p_kind: 'feat', p_name: 'Lucky', p_text: text })
  const list = async (who: string) => (await call(who, 'get_campaign', { p_id: camp })).homebrew
  it('only the DM changes rules, and everyone gets them', async () => {
    const rules = { values: { options: { encumbrance: 'variant' } }, required: ['option.encumbrance'] }
    await expect(call(ann, 'update_campaign', { p_id: camp, p_name: 'x', p_rules: rules })).rejects.toThrow('not_found')
    const before = (await state(ann)).version
    await call(dm, 'update_campaign', { p_id: camp, p_name: 'Curse', p_rules: rules })
    expect((await call(bob, 'get_campaign', { p_id: camp })).rules).toEqual(rules)
    expect((await state(ann)).version).toBeGreaterThan(before)
  })
  it('waits for the DM, unseen by others; a change waits while the approved one stays', async () => {
    await send(ann, 'v1')
    expect(await list(bob)).toEqual([]); expect((await list(ann))[0].status).toBe('waiting'); expect((await state(dm)).waiting).toBe(1)
    const id = (await list(dm))[0].id
    await expect(call(ann, 'decide_homebrew', { p_id: id, p_ok: true, p_note: '' })).rejects.toThrow('not_found')
    await call(dm, 'decide_homebrew', { p_id: id, p_ok: true, p_note: '' })
    expect((await list(bob))[0]).toMatchObject({ approved: 'v1', text: null })
    await send(ann, 'v2')
    expect((await list(bob))[0].approved).toBe('v1')
    await call(dm, 'decide_homebrew', { p_id: id, p_ok: false, p_note: 'too strong' })
    expect((await list(ann))[0]).toMatchObject({ approved: 'v1', status: 'declined', note: 'too strong' })
  })
  it('one of each key is in use, and the DM can take it out', async () => {
    await send(dm, 'dm'); expect((await list(bob))[0].approved).toBe('dm')
    await send(ann, 'ann'); const id = (await list(ann)).find((h: { mine: boolean }) => h.mine).id
    await call(dm, 'decide_homebrew', { p_id: id, p_ok: true, p_note: '' })
    expect((await list(bob)).map((h: { approved: string }) => h.approved)).toEqual(['ann'])
    await expect(call(bob, 'remove_homebrew', { p_id: id })).rejects.toThrow('not_found')
    await call(dm, 'remove_homebrew', { p_id: id }); expect(await list(bob)).toEqual([])
  })
})

it('live updates reach members only, and say nothing', async () => {
  const listen = (who: string) => db.transaction(async (tx) => {
    await tx.query(`select set_config('request.uid', $1, true), set_config('realtime.topic', $2, true)`, [who, `campaign:${camp}`]); await tx.exec('set local role authenticated')
    return (await tx.query<{ payload: object }>(`select payload from realtime.messages where topic = $1`, [`campaign:${camp}`])).rows
  })
  expect((await listen(bob)).length).toBeGreaterThan(0)
  expect((await listen(bob)).every((m) => JSON.stringify(m.payload) === '{}')).toBe(true)
  expect(await listen(stranger)).toEqual([])
})

it('deleting the DM account takes the campaign, not the characters', async () => {
  await call(dm, 'delete_my_account')
  expect(await call(ann, 'party_state')).toEqual([])
  expect((await call(ann, 'get_character', { p_id: annChar })).data.name).toBe('Vex')
})
