import type { Repeat, Song } from '../online/music'

// Whose turn it is among a player's own songs. The database does the same for a campaign's (step_music and the functions
// around it), where it has to be one answer for everyone.

export interface Turn {
  list: string | null; song: Song | null; repeat: Repeat; shuffle: boolean
  /** lined up by hand, to go before the rest of the playlist */ up: Song[]
  /** the playlist's songs still to come, by id. Null: those after this one, in its own order */ rest: string[] | null
  /** the playlist's song it goes on from. Not the one playing while that's from `up` */ spot: string | null
  /** the playlist's songs before this one, the last one last */ past: string[]
}
export const NOTHING: Turn = { list: null, song: null, repeat: 'list', shuffle: false, up: [], rest: null, spot: null, past: [] }

const find = (songs: Song[], id: string | null | undefined) => songs.find((s) => s.id === id) ?? null
export function shuffled(songs: Song[], but?: string | null) {
  const ids = songs.map((s) => s.id).filter((id) => id !== but)
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]] }
  return ids
}
const from = (t: Turn, song: Song): Turn => ({ ...t, song, spot: song.id, past: t.past.slice(-50) })
export const stopped = (t: Turn): Turn => ({ ...NOTHING, repeat: t.repeat, shuffle: t.shuffle })

/** What the playlist plays next, by id. */
export const coming = (t: Turn, songs: Song[]) => (t.song ? t.rest ?? songs.slice(songs.findIndex((s) => s.id === t.spot) + 1).map((s) => s.id) : [])

/** Play a playlist, from one of its songs, or from its first (any, when shuffled). */
export function playFrom(t: Turn, list: string, songs: Song[], id?: string): Turn {
  const song = id ? find(songs, id) : t.shuffle ? find(songs, shuffled(songs)[0]) : songs[0] ?? null
  if (!song) return t
  const past = t.list !== list || !t.song ? [] : t.song.id === t.spot ? [...t.past, t.spot] : t.past
  return from({ ...t, list, past, rest: t.shuffle ? shuffled(songs, song.id) : null }, song)
}

export function step(t: Turn, songs: Song[], what: 'next' | 'prev' | 'ended'): Turn {
  if (!t.song || (what === 'ended' && t.song.loop)) return t
  const own = t.song.id === t.spot
  if (what === 'prev') {
    if (!songs.length) return { ...t }
    const past = [...t.past]
    let song: Song | null = null
    while (!song && past.length) song = find(songs, past.pop())
    song ??= songs[Math.max(0, songs.findIndex((s) => s.id === t.spot) - 1)]
    // so that Next comes back to this one
    return from({ ...t, past, ...(!own ? { up: [t.song, ...t.up] } : t.rest ? { rest: [t.spot!, ...t.rest] } : {}) }, song)
  }
  const past = own ? [...t.past, t.spot!] : t.past
  if (t.up.length) return { ...t, song: t.up[0], up: t.up.slice(1), past }
  if (what === 'ended' && t.repeat === 'one') return { ...t, song: (own ? null : find(songs, t.spot)) ?? t.song }
  if (!songs.length) return stopped(t)
  const on = what === 'next' || t.repeat === 'list'
  if (!t.rest && !t.shuffle) {
    const song = songs[songs.findIndex((s) => s.id === t.spot) + 1] ?? (on ? songs[0] : null)
    return song ? from({ ...t, past }, song) : stopped(t)
  }
  const rest = [...t.rest ?? []]
  let song: Song | null = null
  while (!song && rest.length) song = find(songs, rest.shift())
  if (song) return from({ ...t, past, rest }, song)
  if (!on) return stopped(t)
  if (!t.shuffle) return from({ ...t, past, rest: null }, songs[0])
  const [first, ...more] = shuffled(songs, songs.length > 1 ? t.spot : null) // all played: once more round
  return from({ ...t, past, rest: more }, find(songs, first)!)
}
