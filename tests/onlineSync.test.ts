import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { newCharacter } from '../src/state'
import { makeDb, rpc, signUp } from './support/db'
import { Computer } from './support/computer'

let db: PGlite, n = 0, a: Computer, b: Computer
beforeAll(async () => { db = await makeDb(); await db.query(`select private.set_signup_code('long-enough')`) }, 60000)
beforeEach(async () => {
  const user = await signUp(db, `player${++n}`, 'long-enough')
  a = new Computer(db, user); b = new Computer(db, user)
  a.list = [{ ...newCharacter(['str']), name: 'Vex', notes: 'start' }]
  await a.engine.start(a.list[0].id)
})
const both = async () => { await a.engine.run(); await b.engine.run(); await a.engine.run() }

describe('two computers', () => {
  it('a character saved online opens on the other one', async () => {
    await b.engine.run()
    expect(b.list).toHaveLength(1)
    expect({ ...b.list[0], id: '' }).toEqual({ ...JSON.parse(JSON.stringify(a.list[0])), id: '' })
  })
  it('characters not marked "Save online" stay put', async () => {
    a.list.push({ ...newCharacter(['str']), name: 'Local only' })
    await both()
    expect(b.list.map((c) => c.name)).toEqual(['Vex'])
  })
  it('offline edits on both are both kept', async () => {
    await b.engine.run()
    a.net.on = b.net.on = false
    a.edit({ hp: { current: 7, temp: 0 } }); b.edit({ notes: 'from b' })
    await expect(a.engine.run()).rejects.toThrow('fetch'); await expect(b.engine.run()).rejects.toThrow('fetch')
    a.net.on = b.net.on = true
    await both()
    for (const c of [a, b]) { expect(c.list[0]).toMatchObject({ hp: { current: 7 }, notes: 'from b' }); expect(c.asked).toEqual([]) }
  })
  it('the same thing changed on both asks, and the other side is kept as an older version', async () => {
    await b.engine.run()
    a.edit({ notes: 'A' }); b.edit({ notes: 'B' }); b.answer = 'online'
    await both()
    expect(b.asked).toEqual([['notes']])
    expect([a.list[0].notes, b.list[0].notes]).toEqual(['A', 'A'])
    const id = a.l.chars[a.list[0].id].id
    const vs = await rpc(db, a.user, 'list_versions', { p_id: id })
    const kept = vs.find((v: { reason: string }) => v.reason === 'conflict')
    expect((await rpc(db, a.user, 'get_version', { p_id: id, p_version_id: kept.id })).data.notes).toBe('B')
  })
  it('an edit made while a save is on its way is not lost', async () => {
    await b.engine.run()
    b.edit({ level: 4 }); await b.engine.run()
    const get = a.image.bind(a)
    a.edit({ portrait: { img: 'img1' } }); a.pics.set('img1', 'data:x')
    a.image = async (id) => { a.edit({ notes: 'typed meanwhile' }); a.image = get; return get(id) }
    await a.engine.run(); await a.engine.run(); await b.engine.run()
    expect(b.list[0]).toMatchObject({ level: 4, notes: 'typed meanwhile' })
  })
  it('deleting it online leaves the other computer its copy, with a notice', async () => {
    await b.engine.run()
    await a.engine.stop(a.list[0].id)
    await b.engine.run()
    expect(b.list).toHaveLength(1); expect(b.notices).toHaveLength(1); expect(b.l.chars).toEqual({})
    await a.engine.run()
    expect(a.list).toHaveLength(1)
  })
  it('a delete made offline goes through later, and it does not come back', async () => {
    const id = a.list[0].id
    a.net.on = false; a.list = []
    await expect(a.engine.stop(id)).rejects.toThrow()
    a.net.on = true
    await a.engine.run()
    expect(a.list).toEqual([]); await b.engine.run(); expect(b.list).toEqual([])
  })
  it('settles: running again changes nothing', async () => {
    await both()
    const v = a.l.chars[a.list[0].id].version
    await both(); await both()
    expect(a.l.chars[a.list[0].id].version).toBe(v)
  })
  it('restores an older version, keeping the current one', async () => {
    a.edit({ notes: 'second' }); await a.engine.run()
    const id = a.l.chars[a.list[0].id].id
    const [old] = await rpc(db, a.user, 'list_versions', { p_id: id })
    await a.engine.restore(a.list[0].id, old.id)
    expect(a.list[0].notes).toBe('start')
    await b.engine.run(); expect(b.list[0].notes).toBe('start')
    expect((await rpc(db, a.user, 'list_versions', { p_id: id }))[0].reason).toBe('restore')
  })
  it('a manual backup keeps its pictures when room runs out, and deleting it frees them', async () => {
    const id = a.list[0].id, MB = 1024 * 1024
    a.pics.set('p1', 'x'.repeat(20 * MB)); a.pics.set('p2', 'y')
    a.edit({ portrait: { img: 'p1' } }); expect(await a.engine.backUp(id)).toBe(true)
    a.edit({ portrait: { img: 'p2' } }); await a.engine.run()
    expect(a.engine.full.has(id)).toBe(true)
    const l = a.l.chars[id].id, names = async () => (await a.engine.cloud.files(`${a.user}/${l}`)).map((f) => f.name.split('-')[0])
    expect(await names()).toContain('p1')
    const mine = (await rpc(db, a.user, 'list_versions', { p_id: l })).find((v: { reason: string }) => v.reason === 'manual')
    await a.engine.deleteBackup(id, mine.id); await a.engine.run()
    expect(a.engine.full.has(id)).toBe(false)
    expect(await names()).toEqual(['p2'])
  })
  it('a manual backup has the latest changes, pictures included, until it is deleted', async () => {
    const id = a.list[0].id, l = a.l.chars[id].id
    const files = async () => (await a.engine.cloud.files(`${a.user}/${l}`)).map((f) => f.name.split('-')[0])
    a.pics.set('old', 'data:old'); a.pics.set('new', 'data:new')
    a.edit({ notes: 'not sent yet', portrait: { img: 'old' } })
    expect(await a.engine.backUp(id)).toBe(true)
    a.edit({ notes: 'later', portrait: { img: 'new' } }); await a.engine.run()
    expect((await files()).sort()).toEqual(['new', 'old'])
    const mine = (await rpc(db, a.user, 'list_versions', { p_id: l })).find((v: { reason: string }) => v.reason === 'manual')
    await a.engine.restore(id, mine.id)
    expect(a.list[0]).toMatchObject({ notes: 'not sent yet', portrait: { img: 'old' } })
    await a.engine.deleteBackup(id, mine.id)
    expect((await rpc(db, a.user, 'list_versions', { p_id: l })).some((v: { reason: string }) => v.reason === 'manual')).toBe(false)
    expect(await files()).toContain('old')
  })
})

describe('pictures', () => {
  it('travel with the character, except uncropped originals', async () => {
    a.pics.set('img1', 'data:one'); a.pics.set('orig1', 'data:big')
    a.edit({ portrait: { img: 'img1', orig: 'orig1' }, notes: '<img data-img="img2" data-orig="orig1">' }); a.pics.set('img2', 'data:two')
    await both()
    expect([...b.pics.entries()].sort()).toEqual([['img1', 'data:one'], ['img2', 'data:two']])
  })
  it('a picture redrawn under the same id reaches the other computer', async () => {
    a.pics.set('img1', 'data:one'); a.edit({ portrait: { img: 'img1' } })
    await both()
    b.pics.set('img1', 'data:redrawn'); await b.engine.run(); await a.engine.run()
    expect(a.pics.get('img1')).toBe('data:redrawn')
  })
  it('past the limit the character still saves, and says it is full', async () => {
    const big = 'x'.repeat(6e6), id = a.list[0].id
    for (let i = 0; i < 5; i++) a.pics.set(`p${i}`, `${i}${big}`)
    a.edit({ notes: [0, 1, 2, 3, 4].map((i) => `<img data-img="p${i}">`).join('') })
    await a.engine.run()
    expect(a.engine.full.has(id)).toBe(true)
    a.edit({ notes: 'fewer <img data-img="p4">' }); await a.engine.run()
    expect(a.engine.full.has(id)).toBe(false)
    await b.engine.run(); expect(b.pics.has('p4')).toBe(true)
  })
})

describe('account', () => {
  it('homebrew and standard settings follow the player', async () => {
    a.acc = { standard: { units: 'metric' }, homebrew: [{ name: 'a.yaml', text: '1' }] }
    b.acc = { standard: { units: 'squares' }, homebrew: [{ name: 'b.yaml', text: '2' }] }
    await both()
    expect(b.acc.standard).toEqual({ units: 'metric' })
    for (const c of [a, b]) expect(c.acc.homebrew.map((f) => f.name).sort()).toEqual(['a.yaml', 'b.yaml'])
  })
  it("cards' pictures follow the player, and both computers' are kept", async () => {
    a.acc = { standard: null, homebrew: [], cardPictures: { pics: { cardSun: 'sun1' }, credit: 'An artist' } }; a.pics.set('sun1', 'sun')
    b.acc = { standard: null, homebrew: [], cardPictures: { pics: { cardKey: 'key1' }, credit: '' } }; b.pics.set('key1', 'key')
    await both()
    for (const c of [a, b]) expect(c.acc.cardPictures).toEqual({ pics: { cardSun: 'sun1', cardKey: 'key1' }, credit: 'An artist' })
    expect(b.pics.get('sun1')).toBe('sun')
    a.acc = { ...a.acc, cardPictures: { pics: { cardKey: 'key1' }, credit: 'An artist' } }
    await both()
    expect(b.acc.cardPictures!.pics).toEqual({ cardKey: 'key1' })
  })
  it('pictures that belong to no character are counted, and said to be full past their own limit', async () => {
    a.acc = { standard: { sheetBackground: { img: 'bg1' } }, homebrew: [] }; a.pics.set('bg1', 'x'.repeat(1e6))
    await a.engine.run()
    expect(await a.engine.accountUsage()).toBe(1e6); expect(await a.engine.usage(a.list[0].id)).toBe(0)
    expect(a.engine.accountFull).toBe(false)
    a.acc = { standard: { sheetBackground: { img: 'bg1' } }, homebrew: [{ name: 'a.yaml', text: '<img data-img="p1"><img data-img="p2">' }] }
    a.pics.set('p1', 'y'.repeat(20.5e6)); a.pics.set('p2', 'z'.repeat(5e6))
    await a.engine.run()
    expect(a.engine.accountFull).toBe(true); expect(a.engine.full.size).toBe(0)
    a.acc = { ...a.acc, homebrew: [] }; await a.engine.run()
    expect(a.engine.accountFull).toBe(false)
  })
})
