import type { Song } from '../online/music'

// Links to songs and playlists on YouTube, as people copy them from the address bar or the Share button.

export interface Found { /** a video */ song?: Pick<Song, 'kind' | 'ref'>; /** a playlist's id */ list?: string }

/** What a link leads to. Null if it's nothing the jukebox can play. */
export function readLink(text: string): Found | null {
  let u: URL
  try { u = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`) } catch { return null }
  const host = u.hostname.replace(/^(www|m|music)\./, ''), parts = u.pathname.split('/').filter(Boolean)
  if (!['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) return null
  const id = host === 'youtu.be' ? parts[0] : u.searchParams.get('v') ?? (['shorts', 'live', 'embed', 'v'].includes(parts[0]) ? parts[1] : undefined)
  const list = u.searchParams.get('list') ?? undefined
  const found: Found = { ...(/^[\w-]{11}$/.test(id ?? '') && id !== 'videoseries' ? { song: { kind: 'youtube' as const, ref: id! } } : {}), ...(/^[\w-]{10,60}$/.test(list ?? '') ? { list } : {}) }
  return found.song || found.list ? found : null
}
/** Every link in some pasted text, and the pieces that aren't one. */
export function readLinks(text: string) {
  const parts = text.split(/[\s,]+/).filter(Boolean), found = parts.map(readLink)
  return { found: found.filter((f): f is Found => !!f), bad: parts.filter((_, i) => !found[i]) }
}

/** Where to open it on YouTube. Nothing for an uploaded song. */
export const linkTo = (s: Pick<Song, 'kind' | 'ref'>) => (s.kind === 'youtube' ? `https://www.youtube.com/watch?v=${s.ref}` : undefined)

// YouTube gives a link's title to any page that asks (oEmbed), without a key.
/** What it's called and whose channel it's on. Null if YouTube won't have it played here: it's private, gone, or kept to YouTube itself. Undefined if it couldn't be found out. */
export async function aboutOf(link: string): Promise<{ title: string; artist?: string } | null | undefined> {
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link)}`, { signal: AbortSignal.timeout(8000) })
    if ([400, 401, 403, 404].includes(r.status)) return null
    const { title, author_name: by } = r.ok ? await r.json() as { title?: unknown; author_name?: unknown } : {}
    return typeof title === 'string' && title.trim() ? { title: title.trim().slice(0, 200), ...(typeof by === 'string' && by.trim() ? { artist: channel(by) } : {}) } : undefined
  } catch { return undefined }
}
/** YouTube's own music channels are called "<artist> - Topic". */
export const channel = (name: string) => name.trim().replace(/ - Topic$/, '').slice(0, 200)
/** Songs from links, with their titles, a few at a time. `artists`: whether they can be kept with those yet. `left`: how many can't be played here. */
export async function songsFrom(links: Pick<Song, 'kind' | 'ref'>[], artists: boolean, progress: (done: number) => void = () => {}): Promise<{ songs: Song[]; left: number }> {
  const out: (Song | null)[] = []
  let next = 0, done = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < links.length) {
      const i = next++, s = links[i], link = linkTo(s), about = link ? await aboutOf(link) : undefined
      out[i] = about === null ? null : { id: newSongId(), kind: s.kind, ref: s.ref, title: about?.title ?? '', ...(artists && about?.artist ? { artist: about.artist } : {}) }
      progress(++done)
    }
  }))
  const songs = out.filter((s): s is Song => !!s)
  return { songs, left: out.length - songs.length }
}
export const newSongId = () => crypto.randomUUID().slice(0, 13)
export const nameOf = (s: Pick<Song, 'kind' | 'ref' | 'title'>) => s.title || (s.kind === 'youtube' ? 'YouTube video' : 'Uploaded song')
export const byOf = (s: Pick<Song, 'artist' | 'album'>) => [s.artist, s.album].filter(Boolean).join(' · ')
export const timeOf = (secs: number) => { const s = Math.floor(secs), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}` }
