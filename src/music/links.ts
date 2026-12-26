import type { Song } from '../online/music'

// Links to songs and playlists on YouTube and Spotify, as people copy them from the address bar or the Share button.

export interface Found { /** one song, or a Spotify album or playlist, which plays as one */ song?: Pick<Song, 'kind' | 'ref'>; /** a YouTube playlist's id */ list?: string }

/** What a link leads to. Null if it's nothing the jukebox can play. */
export function readLink(text: string): Found | null {
  const uri = /^spotify:(track|album|playlist|episode|show):([A-Za-z0-9]{10,40})$/.exec(text.trim())
  if (uri) return { song: { kind: 'spotify', ref: `${uri[1]}:${uri[2]}` } }
  let u: URL
  try { u = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`) } catch { return null }
  const host = u.hostname.replace(/^(www|m|music)\./, ''), parts = u.pathname.split('/').filter(Boolean)
  if (host === 'open.spotify.com') {
    // such as /intl-de/track/… and /embed/track/…
    const at = parts.findIndex((p) => /^(track|album|playlist|episode|show)$/.test(p)), id = parts[at + 1]
    return at >= 0 && /^[A-Za-z0-9]{10,40}$/.test(id ?? '') ? { song: { kind: 'spotify', ref: `${parts[at]}:${id}` } } : null
  }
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

/** Where to open it in its own app or site. Nothing for an uploaded song. */
export const linkTo = (s: Pick<Song, 'kind' | 'ref'>) => (s.kind === 'youtube' ? `https://www.youtube.com/watch?v=${s.ref}` : s.kind === 'spotify' ? `https://open.spotify.com/${s.ref.replace(':', '/')}` : undefined)
/** Spotify plays an album or playlist through by itself, and doesn't say when it's over. */
export const isWhole = (s: Pick<Song, 'kind' | 'ref'>) => s.kind === 'spotify' && !/^(track|episode):/.test(s.ref)

// Both sites give a link's title to any page that asks (oEmbed), without a key.
const ASK = { youtube: 'https://www.youtube.com/oembed?format=json&url=', spotify: 'https://open.spotify.com/oembed?url=' }
/** Null if the site won't have it played here: it's private, gone, or kept to the site itself. Undefined if it couldn't be found out. */
export async function titleOf(kind: 'youtube' | 'spotify', link: string): Promise<string | null | undefined> {
  try {
    const r = await fetch(ASK[kind] + encodeURIComponent(link), { signal: AbortSignal.timeout(8000) })
    if ([400, 401, 403, 404].includes(r.status)) return null
    const title = r.ok ? (await r.json() as { title?: unknown }).title : undefined
    return typeof title === 'string' && title.trim() ? title.trim().slice(0, 200) : undefined
  } catch { return undefined }
}
/** Songs from links, with their titles, a few at a time. `left`: how many can't be played here. */
export async function songsFrom(links: Pick<Song, 'kind' | 'ref'>[], progress: (done: number) => void = () => {}): Promise<{ songs: Song[]; left: number }> {
  const out: (Song | null)[] = []
  let next = 0, done = 0
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < links.length) {
      const i = next++, s = links[i], title = s.kind === 'file' ? undefined : await titleOf(s.kind, linkTo(s)!)
      out[i] = title === null ? null : { id: newSongId(), kind: s.kind, ref: s.ref, title: title ?? '' }
      progress(++done)
    }
  }))
  const songs = out.filter((s): s is Song => !!s)
  return { songs, left: out.length - songs.length }
}
export const newSongId = () => crypto.randomUUID().slice(0, 13)
export const nameOf = (s: Pick<Song, 'kind' | 'ref' | 'title'>) => s.title || (s.kind === 'youtube' ? 'YouTube video' : s.kind === 'spotify' ? `Spotify ${s.ref.split(':')[0]}` : 'Uploaded song')
export const timeOf = (secs: number) => { const s = Math.floor(secs), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}` }
