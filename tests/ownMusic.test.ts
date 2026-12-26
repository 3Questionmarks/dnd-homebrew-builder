import { describe, expect, it } from 'vitest'
import type { Song } from '../src/online/music'
import { matches, moved, inOrder, putNext, upNext } from '../src/music/order'
import { readTags } from '../src/music/tags'
import { coming, NOTHING, playFrom, step, type Turn } from '../src/music/turn'

const song = (id: string, x: Partial<Song> = {}): Song => ({ id, kind: 'youtube', ref: `v${id}`, title: `Song ${id}`, ...x }), SONGS = ['a', 'b', 'c', 'd'].map((x) => song(x))
const start = (id?: string, x: Partial<Turn> = {}) => playFrom({ ...NOTHING, ...x }, 'l', SONGS, id)
const run = (t: Turn, n: number, what: 'next' | 'prev' | 'ended' = 'next') => Array.from({ length: n }, () => (t = step(t, SONGS, what)).song?.id)

describe("whose turn it is among a player's own songs", () => {
  it('goes through the playlist, round again, and back', () => {
    expect(coming(start('b'), SONGS)).toEqual(['c', 'd'])
    expect(run(start('b'), 4)).toEqual(['c', 'd', 'a', 'b'])
    let t = start('a'); t = step(step(t, SONGS, 'next'), SONGS, 'next'); expect(run(t, 3, 'prev')).toEqual(['b', 'a', 'a'])
    expect(run(start('d', { repeat: 'off' }), 2, 'ended')).toEqual([undefined, undefined]); expect(run(start('d', { repeat: 'off' }), 1)).toEqual(['a'])
    expect(run(start('b', { repeat: 'one' }), 2, 'ended')).toEqual(['b', 'b']); expect(run(start('b', { repeat: 'one' }), 1)).toEqual(['c'])
  })
  it('plays what was queued first, and Next comes back to it after Previous', () => {
    let t: Turn = { ...start('a'), up: [song('x'), song('y')] }
    t = step(t, SONGS, 'next'); expect(t.song!.id).toBe('x'); t = step(t, SONGS, 'prev'); expect(t.song!.id).toBe('a')
    expect(run(t, 4)).toEqual(['x', 'y', 'b', 'c'])
  })
  it('keeps an order given by hand for this time through only', () => {
    expect(run({ ...start('a'), rest: ['d', 'gone', 'b'] }, 5)).toEqual(['d', 'b', 'a', 'b', 'c'])
    expect(run({ ...start('a', { repeat: 'off' }), rest: [] }, 1, 'ended')).toEqual([undefined])
  })
  it('shuffles through all of them before any comes round again', () => {
    for (let i = 0; i < 20; i++) { const t = start(undefined, { shuffle: true }), ids = [t.song!.id, ...run(t, 4)]; expect([...ids.slice(0, 4)].sort()).toEqual(['a', 'b', 'c', 'd']); expect(ids[4]).not.toBe(ids[3]) }
  })
  it('stays on a song that loops until it is skipped', () => {
    const t: Turn = { ...start('a'), song: song('a', { loop: { start: 1, end: 5, fade: 0 } }) }
    expect(step(t, SONGS, 'ended')).toBe(t); expect(step(t, SONGS, 'next').song!.id).toBe('b')
  })
})

describe('putting music in order', () => {
  it('queues what is dragged ahead of the queue, and leaves the rest to the playlist', () => {
    const list = upNext([song('q')], ['b', 'c', 'd'], SONGS); expect(list.map((x) => x.id)).toEqual(['q:q', 'p:b', 'p:c', 'p:d'])
    expect(putNext(list, ['p:c', 'q:q', 'p:d', 'p:b'], () => 'new')).toEqual({ up: [song('c', { id: 'new' }), song('q')], coming: ['d', 'b'], had: ['q'] })
    expect(putNext(list, ['p:b', 'p:d'], () => 'new')).toEqual({ up: [], coming: ['b', 'd'], had: ['q'] })
  })
  it('moves one, and puts favourites first', () => {
    expect(moved(['a', 'b', 'c'], 'a', 2)).toEqual(['b', 'c', 'a']); expect(moved(['a', 'b', 'c'], 'c', -1)).toEqual(['c', 'a', 'b'])
    const l = (id: string, pinned = false) => ({ id, name: id, songs: [], version: 1, pinned }); expect(inOrder([l('a'), l('b', true), l('c')]).map((x) => x.id)).toEqual(['b', 'a', 'c'])
  })
  it('searches names, tags, artists and albums', () => {
    expect(matches({ id: 'x', name: 'Boss fights', songs: [], version: 1, tags: ['Combat'] }, 'combat boss')).toBe(true)
    expect(matches(song('a', { artist: 'Two Steps' }), 'steps a')).toBe(true); expect(matches(song('a'), 'steps')).toBe(false); expect(matches(song('a'), ' ')).toBe(true)
  })
})

it("reads an MP3's own title, artist and album, and makes do without", async () => {
  const text = (id: string, s: string) => { const b = Buffer.from(`\x03${s}`, 'utf8'), h = Buffer.alloc(10); h.write(id); h.writeUInt32BE(b.length, 4); return Buffer.concat([h, b]) }
  const frames = Buffer.concat([text('TIT2', 'Ambush'), text('TPE1', 'The Bards'), text('TALB', 'Côté')]), head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, frames.length >> 7, frames.length & 127])
  const mp3 = Buffer.concat([head, frames, Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(2000)])
  expect(await readTags(new Blob([mp3], { type: 'audio/mpeg' }))).toEqual({ title: 'Ambush', artist: 'The Bards', album: 'Côté' })
  expect((await readTags(new Blob(['nothing'], { type: 'audio/mpeg' }))).title).toBeUndefined()
})
