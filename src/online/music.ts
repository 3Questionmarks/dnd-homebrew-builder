import { inLoop, type Loop } from '../music/loop'
import type { Campaign } from './campaigns'
import { connection } from './session'
import { may } from './stash'

// What the campaign's jukebox plays, and its uploaded songs. Songs from YouTube are only links: each player's own
// browser plays them from there (src/music).

export type SongKind = 'youtube' | 'file'
export interface Song { id: string; kind: SongKind; /** a video's id, or an uploaded file's name */ ref: string; title: string; /** how long it is, once known */ secs?: number; /** empty once it was looked for and not found */ artist?: string; album?: string; /** goes round until it's skipped */ loop?: Loop }
export interface Playlist { id: string; name: string; songs: Song[]; version: number; /** seconds one song runs into the next. Missing until the database has fades and loops */ fade?: number
  /** these are missing until the database has them */ tags?: string[]; /** what `songs` are in order of. The order they were given by hand is kept in the database */ sort?: Sort; /** a favourite of this player's */ pinned?: boolean; /** only whoever made it sees it. These two only for a campaign's */ hidden?: boolean; /** it's this player's to hide */ mine?: boolean }
/** What a playlist is to be. Parts left out stay as they are. */
export interface Change { name: string; songs?: Song[]; sort?: Sort; fade?: number; tags?: string[]; hidden?: boolean }
/** Songs to add need ids of their own, not the ones they have in a playlist. Or everything that's up next at once: the queue, the ids it had when this
 * was made, and which of the playlist's songs still follow it. */
export type QueueChange = { add: Song[] } | { up: Song[]; had: string[]; coming?: string[] }
export type Sort = 'custom' | 'name' | 'artist' | 'length' | 'likes'
export type Repeat = 'list' | 'one' | 'off'
export interface NowPlaying {
  /** the campaign it's playing in, or the player, for their own */ of?: string
  /** goes up whenever a song starts */ play: number; song: Song | null; playing: boolean
  /** seconds in, where it's paused */ at: number; /** while it plays: when it began, or would have, by this computer's clock */ from: number
  /** seconds one song runs into the next */ fade?: number
  /** these only for those who see the playlists */ list?: string | null; repeat?: Repeat; shuffle?: boolean; /** lined up by hand, to go before the rest of the playlist */ up?: Song[]; /** what the playlist plays after those, by id */ coming?: string[]
  /** whether this player likes the song. Null: they haven't said */ vote?: boolean | null
}
export interface Tunes { version: number; now: NowPlaying | null; /** only for those who see them */ lists?: Playlist[]; held?: string[]; votes?: Record<string, [number, number]> }

/** Seconds it has played for, which is more than its length once it has gone round. */
export const playedFor = (n: NowPlaying, now = Date.now()) => (n.playing ? Math.max(0, (now - n.from) / 1000) : n.at)
/** Seconds into the song everyone should be. */
export const placeIn = (n: NowPlaying, now = Date.now()) => (n.song ? inLoop(n.song, playedFor(n, now)) : 0)

/** Whether this player sees the playlists and the queue. */
export const seesLists = (c: Campaign) => may(c, 'music_pick') || may(c, 'music_queue') || may(c, 'music_edit')

type Call = <T>(fn: string, args?: Record<string, unknown>) => Promise<T>
/** The music as it is now, fetched only when it has changed, or when the player's roles now show them the playlists or no longer do. */
export async function fetchMusic(call: Call, c: Campaign, had: Tunes | undefined): Promise<Tunes | undefined> {
  if (had && had.version === c.music && !!had.lists === seesLists(c)) return had
  const t = await call<(Omit<Tunes, 'now'> & { now: Omit<NowPlaying, 'from'> | null }) | null>('get_music', { p_campaign: c.id })
  if (!t) return undefined
  const was = had?.now
  return { ...t, now: t.now && { ...t.now, of: c.id, from: from(t.now, was) } }
}
/** Someone changing a playlist mustn't make the song jump by however long the answer took. */
function from(n: Omit<NowPlaying, 'from'>, was: NowPlaying | null | undefined) {
  const f = Date.now() - n.at * 1000
  return was && was.play === n.play && was.playing && n.playing && Math.abs(was.from - f) < 1500 ? was.from : f
}

// ---------- uploaded songs ----------

export const MAX_SONG = 20 * 1024 * 1024, MAX_MUSIC = 100 * 1024 * 1024, MAX_OWN = 50 * 1024 * 1024
const TYPES: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', webm: 'audio/webm' }
export const SOUND_FILES = ['audio/*', ...Object.keys(TYPES).map((x) => `.${x}`)].join(',')
/** Undefined if it isn't a sound file. */
export const soundType = (f: { name: string; type: string }) => TYPES[f.name.split('.').pop()!.toLowerCase()] ?? (f.type.startsWith('audio/') ? f.type : undefined)

const online = async () => { const c = await connection(); if (!c) throw new Error("You're offline. Try again when you're connected."); return c.music }

/** Put a song online. Gives the name it's kept under. */
export async function uploadSong(campaign: string, file: File): Promise<string> {
  const type = soundType(file)
  if (!type) throw new Error(`${file.name} isn't a sound file.`)
  if (file.size > MAX_SONG) throw new Error(`${file.name} is ${mb(file.size)} MB. A song can be up to ${mb(MAX_SONG)} MB.`)
  const m = await online(), ref = crypto.randomUUID(), path = `${campaign}/${ref}`
  if (!await m.upload(path, file, type)) throw new Error(`${file.name} couldn't be uploaded. There may be no room left for more music.`)
  await keep(path, file) // whoever added it needn't download it
  return ref
}
export const mb = (bytes: number) => Math.round(bytes / 1024 / 1024 * 10) / 10

/** Bytes used by a campaign's or player's uploads. Those that no playlist and nothing in `playing` has any more are taken out, but not ones added in the last hour,
 * which may be in a playlist that hasn't been saved yet. */
export async function musicUse(campaign: string, lists: Playlist[], playing: Song[], held: string[] = []): Promise<number> {
  const m = await online(), used = new Set([...[...lists.flatMap((l) => l.songs), ...playing].map((s) => s.ref), ...held])
  const files = await m.list(campaign), old = files.filter((f) => !used.has(f.name) && Date.now() - f.created > 3600_000)
  if (old.length) await m.remove(old.map((f) => `${campaign}/${f.name}`))
  return files.filter((f) => !old.includes(f)).reduce((n, f) => n + f.size, 0)
}
/** Put uploads where another campaign or player's playlists find them, under the same names. */
export async function copySongs(from: string, to: string, songs: Song[]) {
  const m = await online(), had = new Set((await m.list(to)).map((f) => f.name))
  for (const ref of new Set(songs.filter((s) => s.kind === 'file').map((s) => s.ref))) {
    if (had.has(ref)) continue
    if (!await m.copy(`${from}/${ref}`, `${to}/${ref}`)) throw new Error("Its uploaded songs couldn't be copied. There may be no room left for more music.")
  }
}
/** Before a campaign is deleted: only its members can reach the files. */
export async function clearMusic(campaign: string) {
  const m = await online(), files = await m.list(campaign).catch(() => []) // no such place while the database hasn't got music yet
  if (files.length) await m.remove(files.map((f) => `${campaign}/${f.name}`))
}

// Songs stay on this device once heard, as the free plan only allows so much downloading each month.
const CACHE = 'dndb-music', KEPT = 60, address = (path: string) => `https://music.invalid/${path}`
async function keep(path: string, song: Blob) {
  try {
    const c = await caches.open(CACHE)
    await c.put(address(path), new Response(song, { headers: { 'content-type': song.type } }))
    const all = await c.keys()
    for (const old of all.slice(0, Math.max(0, all.length - KEPT))) await c.delete(old)
  } catch { /* no room, or a private window: it's downloaded again next time */ }
}
/** Undefined if it's not there any more. */
export async function songFile(campaign: string, ref: string): Promise<Blob | undefined> {
  const path = `${campaign}/${ref}`
  try { const had = await (await caches.open(CACHE)).match(address(path)); if (had) return await had.blob() } catch { /* as above */ }
  const song = await (await online()).download(path)
  if (song) void keep(path, song)
  return song
}
