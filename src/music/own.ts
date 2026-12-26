import { useSyncExternalStore } from 'react'
import type { Change, NowPlaying, Playlist, QueueChange } from '../online/music'
import { askMusic, sayError } from '../online/party'
import { onlineState, onOnline } from '../online/session'
import { coming, NOTHING, playFrom, shuffled, step, stopped, type Turn } from './turn'

// A player's own playlists and what they play from them, which nobody else hears. The playlists are kept in their account.
// What's playing is kept on this device, and shared by its tabs, of which one makes the sound.

/** `play` goes up whenever a song starts. `wait`: it goes on again once the DM's music stops. `seen`: when a page last had it playing. */
interface Kept extends Turn { user: string; play: number; playing: boolean; at: number; from: number; wait: boolean; seen: number }
interface OwnState { lists: Playlist[] | null; /** as it is in the database */ now: NowPlaying | null; wait: boolean }

const KEY = 'dndb.mymusic', LOST = 20_000
const blank = (user: string): Kept => ({ ...NOTHING, user, play: 0, playing: false, at: 0, from: 0, wait: false, seen: 0 })
let kept: Kept | null = null, lists: Playlist[] | null = null, state: OwnState = { lists: null, now: null, wait: false }, taken = false, asked = 0
const subs = new Set<() => void>()

const songsOf = (id: string | null) => lists?.find((l) => l.id === id)?.songs ?? []
function show() {
  const k = kept, l = lists?.find((x) => x.id === k?.list)
  state = {
    lists, wait: !!k?.wait,
    now: k && lists ? { of: k.user, play: k.play, song: k.song, playing: k.playing, at: k.at, from: k.from, fade: l?.fade ?? 0, list: k.list, repeat: k.repeat, shuffle: k.shuffle, up: k.up, ...(l ? { coming: coming(k, l.songs) } : {}) } : null,
  }
  subs.forEach((f) => f())
}
function read(user: string): Kept {
  try { const k = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Kept | null; if (k?.user === user) return { ...blank(user), ...k } } catch { /* it starts afresh */ }
  return blank(user)
}
function put(k: Partial<Kept>) {
  if (!kept) return
  kept = { ...kept, ...k, seen: Date.now() }
  try { localStorage.setItem(KEY, JSON.stringify(kept)) } catch { /* only in this tab, until it's closed */ }
  show()
}
const place = () => (kept!.playing ? Math.max(0, (Date.now() - kept!.from) / 1000) : kept!.at)
/** Start what's next from its beginning, or have it wait while the DM's music plays. */
function start(t: Turn, playing = true) {
  const on = playing && !!t.song
  put({ ...t, play: kept!.play + 1, at: 0, from: Date.now(), playing: on && !taken, wait: on && taken })
}

/** The DM's music is on here, paused, or not: a player's own makes way for it, and goes on again once it stops. */
export function makeWay(theirs: 'playing' | 'paused' | 'none') {
  taken = theirs === 'playing'
  if (!kept) return
  if (taken && kept.playing) put({ at: place(), playing: false, wait: true })
  else if (theirs === 'none' && kept.wait) put({ from: Date.now() - kept.at * 1000, playing: true, wait: false })
}

// ---------- the playlists ----------

async function fetchOwn() {
  const user = onlineState().user?.id
  if (!user) return
  asked = Date.now()
  try {
    const got = await askMusic<{ lists: Playlist[] } | null>('get_my_music')
    if (onlineState().user?.id !== user || !got) return
    lists = got.lists
    // a song that has changed since, such as its name or its loop
    const s = kept?.song && songsOf(kept.list).find((x) => x.id === kept!.song!.id)
    if (s && JSON.stringify(s) !== JSON.stringify(kept!.song)) put({ song: s }); else show()
  } catch { /* offline, or the database hasn't got this yet: tried again at the next look */ }
}
async function change(fn: string, args: Record<string, unknown>) {
  try { await askMusic(fn, args) } catch (e) { void fetchOwn(); throw new Error(sayError(e)) }
  await fetchOwn()
}

function look() {
  const user = onlineState().user?.id
  if (user === kept?.user) return
  lists = null; kept = null
  if (user) {
    kept = read(user)
    // it was playing when the last page was closed: it's paused where that was
    if (kept.playing && Date.now() - kept.seen > LOST) kept = { ...kept, playing: false, at: Math.max(0, (kept.seen - kept.from) / 1000) }
    void fetchOwn()
  }
  show()
}
if (typeof window !== 'undefined') {
  onOnline(look); look()
  window.addEventListener('storage', (e) => { if (e.key === KEY && kept) { kept = read(kept.user); show() } })
  window.addEventListener('focus', () => { if (kept && Date.now() - asked > (lists ? 60_000 : 5000)) void fetchOwn() })
  setInterval(() => { if (kept?.playing) { kept.seen = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(kept)) } catch { /* as above */ } } else if (kept && !lists && Date.now() - asked > 60_000) void fetchOwn() }, 5000)
}
export const useOwn = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => state)

export const own = {
  save: (id: string, base: number | null, p: Change) => change('save_playlist', saveArgs(null, id, base, p)),
  remove: (id: string) => change('delete_playlist', { p_campaign: null, p_id: id }),
  order: (ids: string[]) => change('order_playlists', { p_campaign: null, p_ids: ids }),
  pin: (id: string, on: boolean) => change('pin_playlist', { p_id: id, p_on: on }),
  async play(list: string, song?: string) { if (kept) start(playFrom(kept, list, songsOf(list), song)) },
  /** `play`: the song it's about, so several tabs saying it at once skip only one. */
  async step(play: number, what: 'next' | 'prev' | 'ended') {
    if (!kept || kept.play !== play || !kept.song || (what === 'ended' && kept.song.loop)) return
    start(step(kept, songsOf(kept.list), what), kept.playing || kept.wait || what !== 'ended')
  },
  async set(play: number, s: { paused?: boolean; at?: number; stop?: true; repeat?: Turn['repeat']; shuffle?: boolean }) {
    if (!kept) return
    if (s.repeat) put({ repeat: s.repeat })
    if (s.shuffle !== undefined && s.shuffle !== kept.shuffle) put({ shuffle: s.shuffle, rest: s.shuffle ? shuffled(songsOf(kept.list), kept.spot) : null })
    if (kept.play !== play || !kept.song) return
    if (s.stop) { put({ ...stopped(kept), play: play + 1, playing: false, wait: false, at: 0 }); return }
    if (s.paused === undefined && s.at === undefined) return
    const at = s.at ?? place(), on = s.paused === undefined ? kept.playing || kept.wait : !s.paused
    put({ at, from: Date.now() - at * 1000, playing: on && !taken, wait: on && taken })
  },
  async queue(q: QueueChange) {
    if (!kept) return
    if ('add' in q) {
      const up = [...kept.up, ...q.add]
      if (kept.song) put({ up }); else if (up.length) start({ ...stopped(kept), song: up[0], up: up.slice(1) })
    } else put({ up: q.up, ...(q.coming ? { rest: q.coming } : {}) })
  },
}

/** What to send for a playlist. Only what the database has had from the start is always sent. */
export const saveArgs = (campaign: string | null, id: string, base: number | null, { name, songs = null, fade, tags, hidden, sort }: { songs?: Change['songs'] | null } & Omit<Change, 'songs'>): Record<string, unknown> => ({
  p_campaign: campaign, p_id: id, p_base: base, p_name: name, p_songs: songs,
  ...(fade === undefined ? {} : { p_fade: fade }), ...(tags === undefined ? {} : { p_tags: tags }), ...(hidden === undefined ? {} : { p_hidden: hidden }), ...(sort === undefined ? {} : { p_sort: sort }),
})
