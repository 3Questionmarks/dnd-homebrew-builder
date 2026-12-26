// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isWhole, linkTo, readLink, readLinks, songsFrom, timeOf } from '../src/music/links'
import { Deck, type DeckState } from '../src/music/deck'
import type { Player, Told } from '../src/music/players'
import { soundType, type NowPlaying } from '../src/online/music'

describe('links', () => {
  const yt = { kind: 'youtube', ref: 'dQw4w9WgXcQ' }, id = '11dFghVXANMlKmJXsNCbNl'
  it('are read however they were copied', () => {
    for (const l of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s', 'youtu.be/dQw4w9WgXcQ?si=abc', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://m.youtube.com/shorts/dQw4w9WgXcQ', 'https://www.youtube.com/live/dQw4w9WgXcQ?x=1'])
      expect(readLink(l), l).toEqual({ song: yt })
    expect(readLink('https://www.youtube.com/playlist?list=PLabcdefghijkl')).toEqual({ list: 'PLabcdefghijkl' })
    expect(readLink('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghijkl&index=2')).toEqual({ song: yt, list: 'PLabcdefghijkl' })
    for (const l of [`https://open.spotify.com/track/${id}?si=1`, `https://open.spotify.com/intl-de/track/${id}`, `spotify:track:${id}`]) expect(readLink(l), l).toEqual({ song: { kind: 'spotify', ref: `track:${id}` } })
    expect(isWhole(readLink(`https://open.spotify.com/playlist/${id}`)!.song!)).toBe(true)
    expect(linkTo({ kind: 'spotify', ref: `track:${id}` })).toBe(`https://open.spotify.com/track/${id}`)
  })
  it("aren't taken from anywhere else", () => {
    for (const l of ['hello', 'https://example.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/@someone', 'https://open.spotify.com/artist/11dFghVXANMlKmJXsNCbNl', 'javascript:alert(1)', '']) expect(readLink(l), l).toBeNull()
    expect(readLinks('youtu.be/dQw4w9WgXcQ\nhuh, youtu.be/dQw4w9WgXcQ')).toMatchObject({ found: [{}, {}], bad: ['huh'] })
  })
  it('get their titles, leaving out what the site refuses but not what could not be asked about', async () => {
    vi.stubGlobal('fetch', async (u: string) => { if (u.includes('offline')) throw new TypeError(); return u.includes('private') ? { ok: false, status: 401 } : { ok: true, status: 200, json: async () => ({ title: 'A song' }) } })
    const { songs, left } = await songsFrom(['aaaaaaaaaaa', 'private1234', 'offline1234'].map((ref) => ({ kind: 'youtube', ref })))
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
    deck = new Deck(document.createElement('div'), { state: (s) => states.push(s), ended: (p) => ended.push(p), learnt: () => {} }, async () => undefined, { youtube: fake, file: fake })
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
    deck.set(now(1), 50); tell.playing()
    at = 0; vi.advanceTimersByTime(10_000); expect(log.slice(1)).toEqual([expect.stringMatching(/^seek/)])
    secs = undefined; log = []; at = 0; vi.advanceTimersByTime(60_000); expect(log).toEqual([])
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
})
