import type { Playlist, Song } from '../online/music'

/** Favourites first, each part in the order they were put in. */
export const inOrder = (lists: Playlist[]) => [...lists.filter((l) => l.pinned), ...lists.filter((l) => !l.pinned)]

/** Whether every word of a search is somewhere in a playlist's name and tags, or a song's title, artist and album. Everything matches an empty one. */
export function matches(x: Playlist | Song, find: string) {
  const text = ('songs' in x ? [x.name, ...x.tags ?? []] : [x.title, x.artist, x.album]).join(' ').toLowerCase()
  return find.toLowerCase().split(/\s+/).every((w) => text.includes(w))
}
export const anySong = (l: Playlist, find: string) => !!find.trim() && l.songs.some((s) => matches(s, find))

/** The list with one thing moved to where another is. */
export function moved(ids: string[], id: string, to: number) {
  const rest = ids.filter((x) => x !== id)
  rest.splice(Math.max(0, Math.min(to, rest.length)), 0, id)
  return rest
}

export interface Next { /** its own id while it's queued, or the playlist's */ id: string; song: Song; queued: boolean }
/** Everything up next, the queue first. */
export const upNext = (up: Song[], coming: string[], songs: Song[]): Next[] =>
  [...up.map((song) => ({ id: `q:${song.id}`, song, queued: true })), ...coming.flatMap((id) => { const song = songs.find((s) => s.id === id); return song ? [{ id: `p:${id}`, song, queued: false }] : [] })]
/** Another order for it, or less of it. One of the playlist's that now comes before something queued has to be queued as well, under an id of its own. */
export function putNext(list: Next[], ids: string[], newId: () => string) {
  const order = ids.flatMap((id) => { const x = list.find((n) => n.id === id); return x ? [x] : [] }), last = order.findLastIndex((x) => x.queued)
  return { up: order.slice(0, last + 1).map((x) => (x.queued ? x.song : { ...x.song, id: newId() })), coming: order.slice(last + 1).map((x) => x.song.id), had: list.filter((x) => x.queued).map((x) => x.song.id) }
}
