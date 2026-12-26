// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { badLoop, exactTime, inLoop, readTime } from '../src/music/loop'
import { linkTo, readLink, readLinks, songsFrom, timeOf } from '../src/music/links'
import { Deck, type DeckState } from '../src/music/deck'
import { loudness } from '../src/music/prefs'
import type { Player, Told } from '../src/music/players'
import { soundType, type NowPlaying } from '../src/online/music'

describe('links', () => {
  const yt = { kind: 'youtube', ref: 'dQw4w9WgXcQ' }
  it('are read however they were copied', () => {
    for (const l of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s', 'youtu.be/dQw4w9WgXcQ?si=abc', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ?x=1'])
      expect(readLink(l), l).toEqual({ song: yt })
    expect(readLink('https://www.youtube.com/playlist?list=PLabcdefghijkl')).toEqual({ list: 'PLabcdefghijkl' })
    expect(readLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijkl&index=2')).toEqual({ song: yt, list: 'PLabcdefghijkl' })
    expect(linkTo(yt as Parameters<typeof linkTo>[0])).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  })
  it("aren't taken from anywhere else", () => {
    for (const l of ['hello', 'https://example.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/@someone', 'https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl', 'javascript:alert(1)', '']) expect(readLink(l), l).toBeNull()
    expect(readLinks('youtu.be/dQw4w9WgXcQ\nhuh, youtu.be/dQw4w9WgXcQ')).toMatchObject({ found: [{}, {}], bad: ['huh'] })
  })
  it('get their titles, leaving out what the site refuses but not what could not be asked about', async () => {
    vi.stubGlobal('fetch', async (u: string) => { if (u.includes('offline')) throw new TypeError(); return u.includes('private') ? { ok: false, status: 401 } : { ok: true, status: 200, json: async () => ({ title: 'A song' }) } })
    const { songs, left } = await songsFrom(['aaaaaaaaaaa', 'private1234', 'offline1234'].map((ref) => ({ kind: 'youtube', ref })), true)
    expect(songs.map((s) => [s.ref, s.title])).toEqual([['aaaaaaaaaaa', 'A song'], ['offline1234', '']]); expect(left).toBe(1)
    vi.unstubAllGlobals()
  })
  it('shows lengths as people read them', () => expect([5, 65, 3725].map(timeOf)).toEqual(['0:05', '1:05', '1:02:05']))
  it('knows sound files by their name when the browser gives no type', () => {
    expect(soundType({ name: 'A.MP3', type: '' })).toBe('audio/mpeg'); expect(soundType({ name: 'a.xyz', type: 'audio/x-odd' })).toBe('audio/x-odd'); expect(soundType({ name: 'a.exe', type: '' })).toBeUndefined()
  })
})

describe('the deck', () => {
  let deck: Deck, log: string[], states: DeckState[], ended: number[], tell: Told, at: number, secs: number | undefined
  const fake = (_: HTMLElement, t: Told): Player => { tell = t; return { start: (s, a, p) => { at = a(); log.push(`start ${s.ref} ${Math.round(a())} ${p}`) }, play: (a) => log.push(`play ${Math.round(a)}`), pause: () => log.push('pause'), seek: (a) => { at = a; log.push(`seek ${Math.round(a)}`) }, volume: () => {}, place: () => ({ at, secs }), destroy: () => log.push('destroy') } }
  const now = (play: number, x: Partial<NowPlaying> = {}): NowPlaying => ({ play, song: { id: 'a', kind: 'youtube', ref: `v${play}`, title: 'A' }, playing: true, at: 0, from: Date.now(), ...x })
  beforeEach(() => {
    vi.useFakeTimers(); log = []; states = []; ended = []; secs = 200; at = 0
    deck = new Deck(document.createElement('div'), { state: (s) => states.push(s), ended: (n) => ended.push(n.play), learnt: () => {} }, async () => undefined, { youtube: fake, file: fake })
  })
  afterEach(() => { deck.destroy(); vi.useRealTimers() })
  it('joins in where the others are, and follows pausing, moving and the next song', () => {
    const n = now(1, { from: Date.now() - 30_000 })
    deck.set(n, 50); deck.set({ ...n }, 20)
    deck.set({ ...n, playing: false, at: 31 }, 20); deck.set({ ...n, from: Date.now() - 31_000 }, 20); deck.set({ ...n, from: Date.now() - 90_000 }, 20)
    deck.set(now(2), 20); deck.set(null, 20)
    expect(log).toEqual(['start v1 30 true', 'pause', 'play 31', 'seek 90', 'start v2 0 true', 'destroy'])
  })
  it('catches up when it falls behind, but leaves small differences and live streams alone', () => {
    deck.set(now(1, { from: Date.now() - 30_000 }), 50); tell.playing()
    at = 28; vi.advanceTimersByTime(1000); at = 30; vi.advanceTimersByTime(9000); expect(log.slice(1)).toEqual([expect.stringMatching(/^seek (38|40)/)])
    secs = undefined; log = []; at = 0; vi.advanceTimersByTime(60_000); expect(log).toEqual([])
  })
  /** the song plays on for this long */
  const plays = (s: number) => { for (let i = 0; i < s * 10; i++) { at += .1; vi.advanceTimersByTime(100) } }
  it('plays a new song from its beginning without a skip, however long it takes to start', () => {
    const n = now(1, { of: 'slow' })
    deck.set(n, 50); vi.advanceTimersByTime(6000); tell.playing(); plays(20); expect(log).toEqual(['start v1 0 true'])
    at -= 12; plays(20); expect(log).toHaveLength(1) // an advert in the first minute
    // pausing, and moving it to another window, carry on from where it was heard
    const t = at, stop = (Date.now() - n.from) / 1000; deck.set({ ...n, playing: false, at: stop }, 50); vi.advanceTimersByTime(5000)
    const on = { ...n, from: Date.now() - stop * 1000 }; deck.set(on, 50); expect(log.at(-1)).toBe(`play ${Math.round(t)}`)
    plays(30); deck.destroy(); log = []
    deck = new Deck(document.createElement('div'), { state: () => {}, ended: () => {}, learnt: () => {} }, async () => undefined, { youtube: fake })
    const u = at; deck.set(on, 50); expect(log).toEqual([`start v1 ${Math.round(u)} true`])
    // going to a place in the song is exact again
    deck.set({ ...on, from: Date.now() - 120_000 }, 50); expect(log.at(-1)).toBe('seek 120')
    tell.playing(); plays(2); at -= 10; plays(12); expect(log.at(-1)).toMatch(/^seek 13/)
  })
  it('starts at the beginning when the file or player itself was slow', () => {
    let ready = () => {}
    deck.destroy(); deck = new Deck(document.createElement('div'), { state: () => {}, ended: () => {}, learnt: () => {} }, async () => undefined, { file: (b, t) => ({ ...fake(b, t), start: (_, a) => { ready = () => { at = a() } } }) })
    const n = now(1, { of: 'file' }); at = -1; deck.set({ ...n, song: { ...n.song!, kind: 'file' } }, 50); vi.advanceTimersByTime(7000); ready(); expect(at).toBe(0)
  })
  it('says a song has ended again until another starts, and at once when it was long over', () => {
    deck.set(now(1), 50); tell.playing(); tell.ended(); tell.ended(); expect(ended).toEqual([1])
    vi.advanceTimersByTime(13_000); expect(ended).toEqual([1, 1])
    deck.set(now(2, { from: Date.now() - 999_000 }), 50); tell.playing(); vi.advanceTimersByTime(2000); expect(ended).toEqual([1, 1, 2])
  })
  it('plays once the person presses, when the browser wanted that first', () => {
    deck.set(now(1), 50); tell.blocked(); expect(states.at(-1)).toEqual({ is: 'blocked' })
    vi.advanceTimersByTime(9000); deck.press(); expect(log.at(-1)).toBe('play 9')
  })
  describe('fades', () => {
    interface F { log: string[]; vol: number; at: number; secs?: number; tell: Told; gone: boolean }
    let made: F[], d: Deck, left: boolean[]
    const make = (_: HTMLElement, t: Told): Player => { const f: F = { log: [], vol: -1, at: 0, secs: 100, tell: t, gone: false }; made.push(f); return { start: (s, a) => { f.at = a(); f.log.push(`start ${s.ref}`) }, play: (a) => { f.at = a; f.log.push(`play ${a}`) }, pause: () => {}, seek: (a) => { f.at = a; f.log.push(`seek ${a}`) }, volume: (v) => { f.vol = v }, place: () => ({ at: f.at, secs: f.secs }), destroy: () => { f.gone = true } } }
    const on = (play: number, kind: 'file' | 'youtube', x: Partial<NowPlaying> = {}, song: object = {}) => { const n = now(play, { fade: 4, ...x }); return { ...n, song: { ...n.song!, kind, ...song } } }
    beforeEach(() => { made = []; left = []; d = new Deck(document.createElement('div'), { state: (s) => states.push(s), ended: (n) => ended.push(n.play), learnt: () => {}, leaving: (v) => left.push(v) }, async () => undefined, { youtube: make, file: make }) })
    afterEach(() => d.destroy())
    it('run one uploaded song into the next, which is asked for in time', () => {
      d.set(on(1, 'file'), 80); made[0].tell.playing(); vi.advanceTimersByTime(4200); expect(made[0].vol).toBe(80)
      made[0].at = 95; vi.advanceTimersByTime(200); expect(ended).toEqual([]); made[0].at = 95.7; vi.advanceTimersByTime(100); expect(ended).toEqual([1])
      d.set(on(2, 'file'), 80); expect(made[1].vol).toBe(0); vi.advanceTimersByTime(1000); expect(made[0].vol).toBe(80) // until the next is heard
      made[1].tell.playing(); vi.advanceTimersByTime(2000); expect(made[0].vol).toBeGreaterThan(50); expect(made[0].vol).toBeLessThan(62); expect(Math.abs(made[1].vol - made[0].vol)).toBeLessThan(8)
      vi.advanceTimersByTime(2200); expect(made[0].gone).toBe(true); expect(made[1].vol).toBe(80)
    })
    it('take YouTube down before the next video, and keep it in sight until it is gone', () => {
      d.set(on(1, 'youtube'), 80); made[0].tell.playing(); vi.advanceTimersByTime(4200)
      made[0].at = 98; vi.advanceTimersByTime(100); expect(made[0].vol).toBeLessThan(60); made[0].at = 20
      d.set(on(2, 'youtube'), 80); expect(made).toHaveLength(1); expect(made[0].log).toEqual(['start v1']); vi.advanceTimersByTime(1700); expect(made[0].log).toEqual(['start v1', 'start v2'])
      made[0].tell.playing(); vi.advanceTimersByTime(4200); d.set(on(3, 'file'), 80); expect(left).toEqual([true]); vi.advanceTimersByTime(1700); expect(left).toEqual([true, false]); expect(made[0].gone).toBe(true)
    })
    it('keep each song at its own volume', () => {
      d.set(on(1, 'file'), 30); made[0].tell.playing(); vi.advanceTimersByTime(4200); d.set(on(2, 'file'), 90); made[1].tell.playing(); vi.advanceTimersByTime(200)
      expect(made[0].vol).toBeGreaterThan(25); expect(made[0].vol).toBeLessThanOrEqual(30); vi.advanceTimersByTime(4200); expect(made[1].vol).toBe(90)
    })
    it('are left out when joining a song that is well under way, or with none set', () => {
      d.set(on(1, 'file', { from: Date.now() - 60_000 }), 80); made[0].tell.playing(); expect(made[0].vol).toBe(80)
      d.set(on(2, 'file', { fade: 0 }), 80); expect(made[0].gone).toBe(true); expect(made[1].vol).toBe(80)
    })
    it('take a video back to where its loop starts, down before and up after', () => {
      const loop = { start: 10, end: 50, fade: 2 }
      d.set(on(1, 'youtube', { fade: 0 }, { loop }), 80); made[0].tell.playing(); made[0].at = 49; vi.advanceTimersByTime(1000); expect(made[0].vol).toBeLessThan(60)
      made[0].at = 50; vi.advanceTimersByTime(100); expect(made[0].log.at(-1)).toBe('seek 10'); expect(made[0].vol).toBe(0)
      made[0].at = 11; vi.advanceTimersByTime(100); expect(made[0].vol).toBeGreaterThan(50); made[0].at = 12; vi.advanceTimersByTime(100); expect(made[0].vol).toBe(80); expect(ended).toEqual([])
    })
  })
})

it('a song can be louder or quieter for one person, but never past full', () => {
  const s = { kind: 'file', ref: 'x' } as const, p = { on: true, volume: 40, songs: { 'file:x': 50, 'youtube:x': 200 } }
  expect([loudness(p, s), loudness(p, { ...s, kind: 'youtube' }), loudness(p, { ...s, ref: 'y' }), loudness({ ...p, volume: 80 }, { ...s, kind: 'youtube' })]).toEqual([20, 80, 40, 100])
})

describe('loops', () => {
  it('go round from the join', () => {
    const loop = { start: 10, end: 50, fade: 2 }
    expect([5, 47.9, 48, 50, 86, 96].map((x) => +inLoop({ kind: 'file', loop }, x).toFixed(3))).toEqual([5, 47.9, 10, 12, 10, 20]); expect(inLoop({ kind: 'youtube', loop }, 50)).toBe(10); expect(inLoop({ kind: 'file' }, 99)).toBe(99)
    expect(badLoop(loop, 60)).toBeUndefined(); expect(badLoop(loop, 40)).toMatch('past'); expect(badLoop({ ...loop, fade: 25 })).toMatch('too long'); expect(badLoop({ ...loop, end: 5 })).toMatch('after')
  })
  it('have exact times', () => {
    expect(['1:02.345', '62.345', '62,345', '1:00:00', ' 5 '].map(readTime)).toEqual([62.345, 62.345, 62.345, 3600, 5]); expect(['', 'x', '1:', '-1'].map(readTime)).toEqual([undefined, undefined, undefined, undefined])
    expect([62.3454, 59.9999, 0].map(exactTime)).toEqual(['1:02.345', '1:00.000', '0:00.000'])
  })
})
