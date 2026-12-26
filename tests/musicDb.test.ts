import { beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { inLoop } from '../src/music/loop'
import { newCharacter } from '../src/state'
import { Computer } from './support/computer'
import { as, everyoneMay, makeDb, rpc, signUp } from './support/db'

let db: PGlite, dm: string, ann: string, out: string, camp: string
const LIST = '11111111-1111-4111-8111-111111111111', FILE = '22222222-2222-4222-8222-222222222222'
const song = (id: string, x: object = {}) => ({ id, kind: 'youtube', ref: `abcdefghij${id[0]}`, title: `Song ${id}`, ...x })
const call = (who: string, fn: string, args: object = {}) => rpc(db, who, fn, { p_campaign: camp, ...args })
const music = (who = dm) => call(who, 'get_music')
const step = async (who: string, what: string, secs: number | null = null) => call(who, 'step_music', { p_play: (await music()).now.play, p_do: what, p_secs: secs })
const set = async (s: object) => call(dm, 'set_music', { p_play: (await music()).now?.play ?? 0, p_set: s })
/** As if the song had started this long ago. */
const wait = (secs: number) => db.query(`update private.now_playing set since = since - $1 * interval '1 second'`, [secs])
const playing = async () => (await music()).now.song?.id
beforeAll(async () => {
  db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`)
  dm = await signUp(db, 'the_dm', 'long-enough'); ann = await signUp(db, 'ann', 'long-enough'); out = await signUp(db, 'out', 'long-enough')
  camp = await rpc(db, dm, 'create_campaign', { p_name: 'C' })
  const pc = new Computer(db, ann)
  pc.list = [{ ...newCharacter(['str']), id: 'a', name: 'ANN' }]
  await pc.engine.start('a')
  await rpc(db, ann, 'join_campaign', { p_code: (await rpc(db, dm, 'party_state'))[0].invite, p_character: pc.l.chars.a.id })
  await call(dm, 'save_playlist', { p_id: LIST, p_base: null, p_name: 'Combat', p_songs: [song('a'), song('b'), song('c')] })
})

describe('playlists', () => {
  it('are only for those a role shows them to', async () => {
    expect((await music()).lists).toMatchObject([{ id: LIST, name: 'Combat', version: 1 }])
    expect(await music(ann)).not.toHaveProperty('lists')
    expect(await music(out)).toBeNull()
    await expect(call(ann, 'save_playlist', { p_id: LIST, p_base: 1, p_name: 'Mine', p_songs: [] })).rejects.toThrow('no_permission')
    await expect(call(ann, 'play_music', { p_list: LIST })).rejects.toThrow('no_permission')
    await expect(call(out, 'play_music', { p_list: LIST })).rejects.toThrow('not_found')
  })
  it("aren't saved over someone else's change, and only hold what can be played", async () => {
    await call(dm, 'save_playlist', { p_id: LIST, p_base: 1, p_name: 'Fights', p_songs: [song('a'), song('b'), song('c')] })
    await expect(call(dm, 'save_playlist', { p_id: LIST, p_base: 1, p_name: 'Old', p_songs: [] })).rejects.toThrow('playlist_changed')
    for (const bad of [[song('a'), song('a')], [song('a', { ref: 'no' })], [song('a', { kind: 'other' })], [song('a', { ref: null })], [song('a', { kind: 'spotify', ref: 'track:"><script>' })], [song('a', { x: 1 })], {}])
      await expect(call(dm, 'save_playlist', { p_id: LIST, p_base: 2, p_name: 'X', p_songs: bad }), JSON.stringify(bad)).rejects.toThrow('bad_data')
    await expect(call(dm, 'save_playlist', { p_id: LIST, p_base: 2, p_name: 'X', p_songs: Array.from({ length: 501 }, (_, i) => song(`a${i}`)) })).rejects.toThrow('songs_full')
  })
})

describe('playing', () => {
  it('tells everyone what plays and how far in it is, and only that', async () => {
    const before = (await rpc(db, ann, 'party_state'))[0].music
    await call(dm, 'play_music', { p_list: LIST, p_song: 'b' })
    expect((await rpc(db, ann, 'party_state'))[0].music).toBeGreaterThan(before)
    await wait(30)
    const { now } = await music(ann)
    expect(now).toEqual({ play: expect.any(Number), song: song('b'), playing: true, at: expect.any(Number), fade: 0, vote: null })
    expect(now.at).toBeGreaterThanOrEqual(30); expect(now.at).toBeLessThan(35)
  })
  it('pauses where it was, goes on from there, and moves to where it is told', async () => {
    await set({ paused: true })
    const { now } = await music(ann)
    expect(now.playing).toBe(false); expect(now.at).toBeGreaterThanOrEqual(30)
    await set({ paused: false }); await wait(10)
    expect((await music()).now.at).toBeGreaterThanOrEqual(40)
    await set({ at: 5 })
    expect((await music()).now).toMatchObject({ playing: true }); expect((await music()).now.at).toBeLessThan(8)
    await expect(call(ann, 'set_music', { p_play: now.play, p_set: { paused: true } })).rejects.toThrow('no_permission')
    await expect(set({ at: 'x' })).rejects.toThrow('bad_data'); await expect(set({ other: 1 })).rejects.toThrow('bad_data')
  })
  it('goes on once however many say so, round to the start again, and back', async () => {
    const { play } = (await music()).now
    expect(await Promise.all([1, 2].map(() => call(dm, 'step_music', { p_play: play, p_do: 'next' })))).toEqual([true, false])
    expect(await playing()).toBe('c')
    await step(dm, 'next'); expect(await playing()).toBe('a')
    await step(dm, 'prev'); expect(await playing()).toBe('c')
    await step(dm, 'prev'); expect(await playing()).toBe('b')
    await step(dm, 'prev'); expect(await playing()).toBe('a')
    await step(dm, 'prev'); expect(await playing()).toBe('a')
  })
  it("believes a player that a song has ended only once it has had time to, and doesn't let them skip", async () => {
    expect(await step(ann, 'ended', 100)).toBe(false)
    expect(await step(ann, 'ended')).toBe(false)
    await expect(step(ann, 'next')).rejects.toThrow('no_permission')
    await expect(step(out, 'ended', 1)).rejects.toThrow('not_found')
    await wait(100)
    expect(await step(ann, 'ended', 100)).toBe(true); expect(await playing()).toBe('b')
  })
  it('repeats a song, or stops at the end', async () => {
    await set({ repeat: 'one' }); const { play } = (await music()).now
    await step(dm, 'ended'); expect((await music()).now).toMatchObject({ play: play + 1, song: { id: 'b' } })
    await step(dm, 'next'); expect(await playing()).toBe('c')
    await set({ repeat: 'off' }); await step(dm, 'ended')
    expect((await music(ann)).now).toMatchObject({ song: null, playing: false })
    await set({ repeat: 'list' })
  })
  it('plays every song once before any again when shuffled', async () => {
    await set({ shuffle: true })
    await call(dm, 'play_music', { p_list: LIST })
    for (let round = 0; round < 3; round++) {
      const heard = [await playing()]
      for (let i = 0; i < 2; i++) { await step(dm, 'ended'); heard.push(await playing()) }
      expect(heard.sort()).toEqual(['a', 'b', 'c'])
      const last = await playing(); await step(dm, 'ended'); expect(await playing()).not.toBe(last)
      await call(dm, 'play_music', { p_list: LIST })
    }
    const first = await playing(); await step(dm, 'next'); const second = await playing()
    await step(dm, 'prev'); expect(await playing()).toBe(first); await step(dm, 'next'); expect(await playing()).toBe(second)
    await set({ shuffle: false })
  })
  it('follows changes to its playlist, and plays to the end when that is deleted', async () => {
    await call(dm, 'play_music', { p_list: LIST, p_song: 'a' })
    await call(dm, 'save_playlist', { p_id: LIST, p_base: 2, p_name: 'Fights', p_songs: [song('a', { title: 'New name' }), song('c')] })
    expect((await music(ann)).now.song.title).toBe('New name')
    await step(dm, 'next'); expect(await playing()).toBe('c')
    await call(dm, 'delete_playlist', { p_id: LIST })
    expect(await playing()).toBe('c')
    await step(dm, 'ended'); expect((await music()).now.song).toBeNull()
    await call(dm, 'save_playlist', { p_id: LIST, p_base: null, p_name: 'Empty', p_songs: [] })
    await expect(call(dm, 'play_music', { p_list: LIST })).rejects.toThrow('playlist_empty')
  })
})

describe('uploaded songs', () => {
  const add = (who: string, name: string, size = 1000) => as(db, who, `insert into storage.objects (bucket_id, name, metadata) values ('music', $1, $2)`, [name, JSON.stringify({ size })])
  const see = (who: string) => as(db, who, `select name from storage.objects where bucket_id = 'music'`)
  it('are heard by the party and added by those who edit playlists', async () => {
    await add(dm, `${camp}/${FILE}`)
    await expect(add(ann, `${camp}/33333333-3333-4333-8333-333333333333`)).rejects.toThrow('row-level security')
    for (const bad of [`${camp}/x`, `${FILE}/${FILE}`, FILE, `${camp}/${FILE}/${FILE}`]) await expect(add(dm, bad)).rejects.toThrow('row-level security')
    expect([await see(dm), await see(ann), await see(out)].map((r) => r.length)).toEqual([1, 1, 0])
    await as(db, ann, `delete from storage.objects where bucket_id = 'music'`); expect(await see(dm)).toHaveLength(1)
  })
  it('stop fitting at 100 MB', async () => {
    await add(dm, `${camp}/44444444-4444-4444-8444-444444444444`, 104857600)
    await expect(add(dm, `${camp}/55555555-5555-4555-8555-555555555555`)).rejects.toThrow('row-level security')
    await as(db, dm, `delete from storage.objects where bucket_id = 'music'`); expect(await see(dm)).toHaveLength(0)
  })
})

describe('roles', () => {
  const allow = (...perms: string[]) => everyoneMay(db, dm, camp, perms)
  const tries: [string, () => Promise<unknown>][] = [
    ['music_play', async () => call(ann, 'set_music', { p_play: (await music()).now.play, p_set: { paused: false } })],
    ['music_skip', () => step(ann, 'next')], ['music_skip', () => step(ann, 'prev')],
    ['music_queue', () => call(ann, 'queue_music', { p_do: { remove: 'none' } })],
    ['music_pick', () => call(ann, 'play_music', { p_list: LIST })],
    ...[{ repeat: 'list' }, { shuffle: false }, { stop: true }].map((p_set): [string, () => Promise<unknown>] => ['music_pick', async () => call(ann, 'set_music', { p_play: (await music()).now.play, p_set })]),
    ['music_edit', async () => call(ann, 'save_playlist', { p_id: LIST, p_base: (await music()).lists[0].version, p_name: 'Hers', p_songs: [song('a'), song('b')] })],
    ['music_edit', () => call(ann, 'delete_playlist', { p_id: FILE })],
    ['music_edit', () => as(db, ann, `insert into storage.objects (bucket_id, name, metadata) values ('music', $1, '{"size":1}')`, [`${camp}/${crypto.randomUUID()}`])],
  ]
  it('give each part of the jukebox on its own', async () => {
    await call(dm, 'save_playlist', { p_id: LIST, p_base: 1, p_name: 'Fights', p_songs: [song('a'), song('b')] })
    for (const perm of ['', 'music_play', 'music_skip', 'music_queue', 'music_pick', 'music_edit']) {
      await allow(...(perm ? [perm] : []))
      await call(dm, 'play_music', { p_list: LIST })
      expect('lists' in await music(ann), perm).toBe(['music_queue', 'music_pick', 'music_edit'].includes(perm))
      for (const [needs, go] of tries) {
        if (needs === perm) await go()
        else await expect(go(), `${needs} with ${perm}`).rejects.toThrow(needs === 'music_edit' ? /no_permission|row-level security/ : 'no_permission')
      }
    }
  })
  it("don't let half of a change through", async () => {
    await allow('music_play'); await call(dm, 'play_music', { p_list: LIST })
    await expect(call(ann, 'set_music', { p_play: (await music()).now.play, p_set: { paused: true, stop: true } })).rejects.toThrow('no_permission')
    expect((await music()).now.playing).toBe(true)
  })
})

describe('the queue', () => {
  const q = (p_do: unknown, who = dm) => call(who, 'queue_music', { p_do }), up = async () => (await music()).now.up.map((s: { id: string }) => s.id)
  beforeAll(async () => {
    await everyoneMay(db, dm, camp, [])
    await call(dm, 'save_playlist', { p_id: LIST, p_base: (await music()).lists[0].version, p_name: 'Fights', p_songs: [song('a'), song('b'), song('c')] })
    await call(dm, 'play_music', { p_list: LIST, p_song: 'a' })
  })
  it('is put in order, and kept from players who may not see it', async () => {
    await q({ add: [song('x'), song('y')] }); await q({ add: [song('x')] }); expect(await up()).toEqual(['x', 'y'])
    await q({ add: [song('z')], first: true }); expect(await up()).toEqual(['z', 'x', 'y'])
    await q({ move: 'z', to: 2 }); expect(await up()).toEqual(['x', 'y', 'z'])
    await q({ move: 'z', to: 0 }); await q({ remove: 'z' }); await q({ move: 'z', to: 1 }); expect(await up()).toEqual(['x', 'y'])
    expect((await music(ann)).now).not.toHaveProperty('up')
    for (const bad of [{}, [], { move: 'x' }, { move: 'x', to: -1 }, { add: [song('w', { ref: 'no' })] }]) await expect(q(bad), JSON.stringify(bad)).rejects.toThrow('bad_data')
    await expect(q({ add: Array.from({ length: 99 }, (_, i) => song(`a${i}`)) })).rejects.toThrow('queue_full')
  })
  it('goes before the playlist, which then goes on from where it was', async () => {
    await step(dm, 'ended'); expect(await playing()).toBe('x')
    await step(dm, 'prev'); expect(await playing()).toBe('a'); expect(await up()).toEqual(['x', 'y'])
    await step(dm, 'next'); await step(dm, 'next'); expect(await playing()).toBe('y')
    await step(dm, 'next'); expect(await playing()).toBe('b')
    await step(dm, 'prev'); expect(await playing()).toBe('a')
  })
  it('does the same when shuffled, and goes back to a song on repeat', async () => {
    await set({ shuffle: true }); await call(dm, 'play_music', { p_list: LIST })
    const heard = [await playing()]
    await q({ add: [song('x')] }); await step(dm, 'ended'); expect(await playing()).toBe('x')
    for (let i = 0; i < 2; i++) { await step(dm, 'ended'); heard.push(await playing()) }
    expect(heard.sort()).toEqual(['a', 'b', 'c'])
    await set({ shuffle: false, repeat: 'one' }); await call(dm, 'play_music', { p_list: LIST, p_song: 'b' })
    await q({ add: [song('x')] }); await step(dm, 'ended'); expect(await playing()).toBe('x')
    await step(dm, 'ended'); expect(await playing()).toBe('b'); await step(dm, 'ended'); expect(await playing()).toBe('b')
    await set({ repeat: 'list' })
  })
  it('starts by itself when nothing plays, ends with its last song, and is emptied by Stop', async () => {
    await q({ add: [song('x')] }); await set({ stop: true }); expect(await up()).toEqual([])
    await q({ add: [song('x'), song('y')] }); expect(await playing()).toBe('x'); expect(await up()).toEqual(['y'])
    await step(dm, 'prev'); expect(await playing()).toBe('x')
    await step(dm, 'ended'); expect(await playing()).toBe('y'); await step(dm, 'ended'); expect((await music()).now.song).toBeNull()
  })
})

describe('fades and loops', () => {
  const lists = async () => (await music()).lists[0], save = async (songs: object[], x: object = {}) => call(dm, 'save_playlist', { p_id: LIST, p_base: (await lists()).version, p_name: 'Fights', p_songs: songs, ...x })
  const loop = { start: 10, end: 40.5, fade: 2 }
  it('a fade is kept when nothing is said about it, and told to everyone', async () => {
    await save([song('a'), song('b')], { p_fade: 3 }); await save([song('a', { secs: 100 }), song('b')])
    expect((await lists()).fade).toBe(3)
    await call(dm, 'play_music', { p_list: LIST, p_song: 'a' }); expect((await music(ann)).now.fade).toBe(3)
    await expect(save([], { p_fade: 16 })).rejects.toThrow('bad_data')
    // it may end the length of the fade early
    await everyoneMay(db, dm, camp, []); await wait(90); expect(await step(ann, 'ended', 100)).toBe(false)
    await wait(3); expect(await step(ann, 'ended', 100)).toBe(true); expect(await playing()).toBe('b')
  })
  it('a loop has to make sense', async () => {
    for (const bad of [{ ...loop, end: 10.5 }, { ...loop, start: -1 }, { ...loop, fade: 15 }, { ...loop, fade: '2' }, { start: 1, end: 9 }, { ...loop, x: 1 }, 5]) await expect(save([song('a', { loop: bad })]), JSON.stringify(bad)).rejects.toThrow('bad_data')
  })
  it('a looping song never ends by itself, and goes on from where it is when its loop changes', async () => {
    await save([song('a', { secs: 100, loop }), song('b')]); await call(dm, 'play_music', { p_list: LIST, p_song: 'a' })
    await wait(500); expect(await step(dm, 'ended', 100)).toBe(false); expect(await playing()).toBe('a')
    await save([song('a', { secs: 100 }), song('b')]) // 500 s in: 10 + (500 - 40.5) mod 30.5
    const { at } = (await music()).now; expect(at).toBeGreaterThan(12); expect(at).toBeLessThan(14)
    await step(dm, 'next'); expect(await playing()).toBe('b')
  })
  it('the app and the database agree on where a loop is', async () => {
    for (const kind of ['file', 'youtube'] as const) for (const at of [0, 9, 38.4, 38.5, 40.5, 77, 1234.5]) {
      const { rows } = await db.query<{ at: number }>('select private.looped($1, $2) at', [JSON.stringify({ kind, loop }), at])
      expect(rows[0].at, `${kind} ${at}`).toBeCloseTo(inLoop({ kind, loop }, at), 6)
    }
  })
})

const OWN = '33333333-3333-4333-8333-333333333333', SECRET = '44444444-4444-4444-8444-444444444444'
const mine = async (who: string) => (await rpc(db, who, 'get_my_music')).lists
const save = (who: string, campaign: string | null, id: string, base: number | null, x: object = {}) => rpc(db, who, 'save_playlist', { p_campaign: campaign, p_id: id, p_base: base, p_name: 'L', p_songs: [song('a')], ...x })
const names = async (who = dm) => (await music(who)).lists.map((l: { name: string }) => l.name)
/** Ann may do these. */
const letAnn = (perms: string[]) => everyoneMay(db, dm, camp, perms)

describe("a player's own playlists", () => {
  it('are only theirs', async () => {
    await save(ann, null, OWN, null, { p_name: 'Focus', p_tags: ['calm'], p_songs: [song('a', { artist: 'Someone', album: 'Else' })] })
    expect(await mine(ann)).toMatchObject([{ id: OWN, name: 'Focus', tags: ['calm'], pinned: false, songs: [{ artist: 'Someone' }] }])
    expect(await mine(dm)).toEqual([])
    expect((await music()).lists.map((l: { id: string }) => l.id)).not.toContain(OWN)
    for (const [who, c] of [[dm, null], [dm, camp], [ann, camp]] as const) await expect(save(who, c, OWN, 1)).rejects.toThrow(/not_found|no_permission/)
    await rpc(db, dm, 'delete_playlist', { p_campaign: null, p_id: OWN }); await call(dm, 'delete_playlist', { p_id: OWN })
    await expect(call(dm, 'play_music', { p_list: OWN })).rejects.toThrow('not_found')
    await expect(rpc(db, dm, 'pin_playlist', { p_id: OWN, p_on: true })).rejects.toThrow('not_found')
    expect(await mine(ann)).toHaveLength(1)
    await expect(save(ann, null, OWN, 1, { p_hidden: true })).rejects.toThrow('bad_data')
    for (const bad of [['a', 'A'], [''], [1], 'x', ['x'.repeat(31)]]) await expect(save(ann, null, OWN, 1, { p_tags: bad })).rejects.toThrow()
  })
  it('have files only they can reach, with 50 MB of room', async () => {
    const put = (who: string, folder: string, n: number, size: number) => as(db, who, `insert into storage.objects (bucket_id, name, metadata) values ('music', $1, $2)`, [`${folder}/00000000-0000-4000-8000-00000000000${n}`, JSON.stringify({ size })])
    await put(ann, ann, 1, 50 * 1024 * 1024 + 1)
    await expect(put(ann, ann, 2, 1)).rejects.toThrow(); await expect(put(dm, ann, 3, 1)).rejects.toThrow()
    const see = (who: string) => as(db, who, `select 1 from storage.objects where name like $1`, [`${ann}/%`])
    expect(await see(ann)).toHaveLength(1); expect(await see(dm)).toHaveLength(0); expect(await see(out)).toHaveLength(0)
    await expect(rpc(db, ann, 'delete_my_account')).rejects.toThrow('pictures_left')
    await as(db, ann, `delete from storage.objects where name like $1`, [`${ann}/%`]); expect(await see(ann)).toHaveLength(0)
  })
})

describe('keeping playlists in order', () => {
  it("hides one from everyone but whoever made it, without losing its files", async () => {
    await letAnn(['music_edit', 'music_pick'])
    await save(ann, camp, SECRET, null, { p_name: 'Surprise', p_hidden: true, p_songs: [song('a'), { id: 'f', kind: 'file', ref: FILE, title: 'F' }] })
    expect(await names(ann)).toContain('Surprise'); expect(await names()).not.toContain('Surprise')
    expect((await music()).held).toContain(FILE); expect((await music(ann)).held).toEqual([])
    await expect(save(dm, camp, SECRET, 1)).rejects.toThrow('not_found'); await expect(call(dm, 'play_music', { p_list: SECRET })).rejects.toThrow('not_found')
    await call(dm, 'delete_playlist', { p_id: SECRET }); expect(await names(ann)).toContain('Surprise')
    await call(ann, 'play_music', { p_list: SECRET }); expect((await music()).now).not.toHaveProperty('coming'); expect((await music(ann)).now.coming).toEqual(['f'])
    // someone else's can't be hidden from them, but the DM's older ones are the DM's
    const l = (await music(ann)).lists.find((x: { id: string }) => x.id === LIST); expect(l.mine).toBe(false)
    await expect(save(ann, camp, LIST, l.version, { p_hidden: true })).rejects.toThrow('no_permission')
    await save(ann, camp, SECRET, 1, { p_name: 'Surprise', p_hidden: false }); expect(await names()).toContain('Surprise')
  })
  it('takes an order, and leaves what it does not name', async () => {
    const extra = '55555555-5555-4555-8555-555555555555'; await save(dm, camp, extra, null, { p_name: 'Extra' })
    const ids = (await music()).lists.map((l: { id: string }) => l.id); await call(dm, 'order_playlists', { p_ids: [...ids].reverse() })
    expect((await music()).lists.map((l: { id: string }) => l.id)).toEqual([...ids].reverse())
    await call(dm, 'order_playlists', { p_ids: [ids[0], ids.at(-1)] })
    expect((await music()).lists.map((l: { id: string }) => l.id)).toEqual([ids[0], ...[...ids].reverse().slice(1, -1), ids.at(-1)])
    await call(dm, 'delete_playlist', { p_id: extra })
  })
  it("keeps each player's favourites to them", async () => {
    await rpc(db, ann, 'pin_playlist', { p_id: LIST, p_on: true }); const pinned = async (who: string) => (await music(who)).lists.filter((l: { pinned: boolean }) => l.pinned).map((l: { id: string }) => l.id)
    expect(await pinned(ann)).toEqual([LIST]); expect(await pinned(dm)).toEqual([])
    await rpc(db, ann, 'pin_playlist', { p_id: LIST, p_on: false }); expect(await pinned(ann)).toEqual([])
  })
})

describe('the order of a playlist', () => {
  const BY = '66666666-6666-4666-8666-666666666666', ids = async () => (await music()).lists.find((l: { id: string }) => l.id === BY).songs.map((x: { id: string }) => x.id).join(''), v = async () => (await music()).lists.find((l: { id: string }) => l.id === BY).version
  const put = async (x: object) => save(dm, camp, BY, await v(), { p_songs: null, ...x })
  it('goes by name, artist, length or likes, and back to the one given by hand', async () => {
    await save(dm, camp, BY, null, { p_songs: [song('c', { title: 'zed', artist: 'Bo', secs: 5 }), song('a', { title: 'Beta', artist: '' }), song('b', { title: 'alpha', artist: 'al', secs: 90 })] })
    for (const [sort, order] of [['name', 'bac'], ['artist', 'bca'], ['length', 'cba'], ['likes', 'cab'], ['custom', 'cab']]) { await put({ p_sort: sort }); expect(await ids(), sort).toBe(order) }
    // changed while it's sorted, the order given by hand stays, with what's new last
    await put({ p_sort: 'name' }); const sorted = (await music()).lists.find((l: { id: string }) => l.id === BY).songs
    await put({ p_songs: [song('d', { title: 'aaa' }), ...sorted.slice(1)] }); expect(await ids()).toBe('dac'); await put({ p_sort: 'custom' }); expect(await ids()).toBe('cad')
    await put({ p_sort: 'custom', p_songs: [song('a'), song('d'), song('c')] }); expect(await ids()).toBe('adc')
    await expect(put({ p_sort: 'odd' })).rejects.toThrow('bad_data'); await expect(save(ann, null, OWN, 1, { p_sort: 'likes' })).rejects.toThrow('bad_data')
  })
  it('is the order it plays in, which likes given meanwhile only change the next time round', async () => {
    await put({ p_songs: [song('a', { title: 'C' }), song('d', { title: 'B' }), song('c', { title: 'A' })], p_sort: 'name' }); await set({ stop: true, shuffle: false, repeat: 'list' })
    await call(dm, 'play_music', { p_list: BY }); const heard = async (n: number) => { let o = await playing(); while (--n) { await step(dm, 'ended', 0); o += await playing() } return o }
    expect(await heard(4)).toBe('cdac')
    await put({ p_sort: 'likes' }); await call(dm, 'play_music', { p_list: BY }); expect(await playing()).toBe('a'); await step(dm, 'next'); expect(await playing()).toBe('d')
    await call(dm, 'vote_song', { p_play: (await music()).now.play, p_up: true }); expect(await ids()).toBe('dac'); expect(await heard(5)).toBe('dcdac')
    await call(dm, 'vote_song', { p_play: (await music()).now.play, p_up: null }); await db.query('delete from private.song_votes'); await call(dm, 'delete_playlist', { p_id: BY })
  })
})

describe('up next', () => {
  const next = async () => { const { now } = await music(); return [now.up.map((s: { id: string }) => s.id), now.coming] }
  it('shows what the playlist plays next, and takes another order without changing the playlist', async () => {
    const l = (await music()).lists.find((x: { id: string }) => x.id === LIST)
    await save(dm, camp, LIST, l.version, { p_name: 'Fights', p_songs: ['a', 'b', 'c', 'd'].map((x) => song(x)) }); await set({ stop: true, shuffle: false, repeat: 'list' })
    await call(dm, 'play_music', { p_list: LIST, p_song: 'a' }); expect(await next()).toEqual([[], ['b', 'c', 'd']])
    await call(dm, 'queue_music', { p_do: { add: [song('q')] } })
    await call(dm, 'queue_music', { p_do: { had: ['q'], up: [song('c1'), song('q')], coming: ['d', 'b'] } }); expect(await next()).toEqual([['c1', 'q'], ['d', 'b']])
    const heard = []; for (let i = 0; i < 6; i++) { await step(dm, 'next'); heard.push(await playing()) }
    expect(heard).toEqual(['c1', 'q', 'd', 'b', 'a', 'b'])
    expect((await music()).lists.find((x: { id: string }) => x.id === LIST).songs.map((s: { id: string }) => s.id)).toEqual(['a', 'b', 'c', 'd'])
  })
  it('goes back through it, and keeps what others add meanwhile', async () => {
    await call(dm, 'play_music', { p_list: LIST, p_song: 'a' }); await call(dm, 'queue_music', { p_do: { had: [], up: [], coming: ['d', 'c'] } })
    await step(dm, 'next'); expect(await playing()).toBe('d'); await step(dm, 'prev'); expect(await playing()).toBe('a'); expect(await next()).toEqual([[], ['d', 'c']])
    await call(dm, 'queue_music', { p_do: { add: [song('x'), song('y')] } }); await call(dm, 'queue_music', { p_do: { had: ['x', 'gone'], up: [song('gone')] } }); expect(await next()).toEqual([['y'], ['d', 'c']])
    await call(dm, 'queue_music', { p_do: { had: ['y'], up: [], coming: [] } }); await step(dm, 'ended', 0); expect(await playing()).toBe('a')
  })
  it('is only for those who may queue', async () => {
    await letAnn(['music_edit']); await expect(call(ann, 'queue_music', { p_do: { had: [], up: [] } })).rejects.toThrow('no_permission')
    await letAnn([]); expect((await music(ann)).now).not.toHaveProperty('coming')
  })
})

describe('thumbs', () => {
  it('count once each, and nobody is told who', async () => {
    await call(dm, 'play_music', { p_list: LIST, p_song: 'a' }); const { play } = (await music()).now, key = `youtube:${song('a').ref}`
    await call(ann, 'vote_song', { p_play: play, p_up: false }); await call(ann, 'vote_song', { p_play: play, p_up: false }); await call(dm, 'vote_song', { p_play: play, p_up: true })
    const seen = await music(); expect(seen.votes).toEqual({ [key]: [1, 1] }); expect(seen.now.vote).toBe(true); expect((await music(ann)).now.vote).toBe(false)
    expect(JSON.stringify(seen)).not.toContain(ann); expect(JSON.stringify(seen)).not.toContain('"ann"')
    expect(await music(ann)).not.toHaveProperty('votes')
    await call(ann, 'vote_song', { p_play: play, p_up: null }); expect((await music()).votes).toEqual({ [key]: [1, 0] })
    await expect(call(out, 'vote_song', { p_play: play, p_up: true })).rejects.toThrow('not_found')
    await step(dm, 'next'); await expect(call(ann, 'vote_song', { p_play: play, p_up: true })).rejects.toThrow('song_over')
    await expect(as(db, dm, 'select * from private.song_votes')).rejects.toThrow('permission denied')
  })
})
