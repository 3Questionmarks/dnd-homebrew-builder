import type { Song } from '../online/music'
import { isWhole } from './links'

// The three things that can play a song, all driven the same way by the deck (deck.ts).

export interface Told {
  /** it's really playing now */ playing(): void
  /** it isn't, and only the person can start it: the browser wants a click first, or they paused it in the player */ blocked(): void
  ended(): void
  /** `gone`: nobody else can play it either */ failed(why: string, gone?: boolean): void
  /** Spotify only plays the first half minute to someone who isn't signed in there */ preview(on: boolean): void
}
export interface Player {
  /** `at`: asked when it's ready, as the song plays on meanwhile */
  start(song: Song, at: () => number, playing: boolean): void
  play(at: number): void
  pause(): void
  seek(at: number): void
  /** 0 to 100. Spotify's can't be set */ volume(v: number): void
  /** Where it is, if that's known. Without `secs` it has no end, such as a live stream */ place(): { at: number; secs?: number; title?: string } | null
  destroy(): void
}

/** Load a script once. A failure is tried again next time. */
const scripts = new Map<string, Promise<unknown>>()
function script<T>(src: string, ready: (done: (api: T) => void) => void): Promise<T> {
  let p = scripts.get(src) as Promise<T> | undefined
  if (!p) {
    p = new Promise<T>((done, fail) => {
      ready(done)
      const s = document.createElement('script')
      s.src = src; s.async = true
      s.onerror = () => { s.remove(); scripts.delete(src); fail(new Error('unreachable')) }
      document.head.append(s)
    })
    scripts.set(src, p)
  }
  return p
}

// ---------- uploaded songs ----------

export function filePlayer(_box: HTMLElement, tell: Told, fetchSong: (ref: string) => Promise<Blob | undefined>): Player {
  const el = new Audio()
  let url = '', asked = 0, wanted = false, loading = false
  const go = () => el.play().catch((e: Error) => { if (e.name === 'NotAllowedError') tell.blocked() })
  el.onplaying = () => tell.playing()
  el.onended = () => tell.ended()
  el.onerror = () => { if (url) tell.failed("This browser can't play that file.") }
  // such as from the keyboard's media keys or unplugged headphones
  el.onpause = () => { if (wanted && !loading && !el.ended) tell.blocked() }
  const to = (at: number) => { el.currentTime = Number.isFinite(el.duration) ? Math.min(at, el.duration) : at }
  const drop = () => { if (url) URL.revokeObjectURL(url); url = '' }
  return {
    start(song, at, playing) {
      const n = ++asked
      wanted = playing; loading = true; el.pause()
      fetchSong(song.ref).then((b) => {
        if (n !== asked) return
        if (!b) { tell.failed('That file is no longer there.', true); return }
        drop(); url = URL.createObjectURL(b); el.src = url
        el.onloadedmetadata = () => { loading = false; to(at()); if (wanted) void go() }
      }).catch(() => { if (n === asked) tell.failed("That file couldn't be downloaded.") })
    },
    play(at) { wanted = true; if (!loading && url) { to(at); void go() } },
    pause() { wanted = false; el.pause() },
    seek(at) { if (!loading) to(at) },
    volume(v) { el.volume = v / 100 },
    place: () => (loading || !Number.isFinite(el.duration) ? null : { at: el.currentTime, secs: el.duration }),
    destroy() { asked++; wanted = false; el.pause(); el.onerror = null; el.removeAttribute('src'); drop() },
  }
}

// ---------- YouTube ----------
// https://developers.google.com/youtube/iframe_api_reference. The video has to stay in sight, at 200 by 200 or more.

interface YT {
  Player: new (el: HTMLElement, o: object) => YTPlayer
}
interface YTPlayer {
  loadVideoById(o: { videoId: string; startSeconds?: number }): void; cueVideoById(o: { videoId: string; startSeconds?: number }): void
  cuePlaylist(o: { listType: 'playlist'; list: string }): void; getPlaylist(): string[] | null
  playVideo(): void; pauseVideo(): void; seekTo(s: number, ahead: boolean): void; setVolume(v: number): void; unMute(): void
  getCurrentTime(): number; getDuration(): number; getPlayerState(): number; destroy(): void
  /** not in the documentation, so it may go */ getVideoData?(): { title?: string; video_id?: string; isLive?: boolean } | undefined
}
const youtube = () => script<YT>('https://www.youtube.com/iframe_api', (done) => {
  const w = window as unknown as { YT?: YT; onYouTubeIframeAPIReady?: () => void }
  w.onYouTubeIframeAPIReady = () => done(w.YT!)
})
const inside = (box: HTMLElement) => { const el = document.createElement('div'); box.replaceChildren(el); return el }
const WHY: Record<number, string> = { 2: "That link doesn't lead to a video.", 5: "This browser can't play that video.", 100: 'That video is private or has been removed.', 101: "Its owner doesn't let it play outside YouTube.", 150: "Its owner doesn't let it play outside YouTube.", 153: "YouTube couldn't tell which site is asking. A privacy extension may be hiding it." }

export function youtubePlayer(box: HTMLElement, tell: Told): Player {
  let p: YTPlayer | null = null, over = false, song: Song | null = null, at = () => 0, wanted = false, vol = 50
  const load = () => {
    if (!p || !song) return
    const o = { videoId: song.ref, startSeconds: Math.floor(at()) }
    if (wanted) p.loadVideoById(o); else p.cueVideoById(o)
  }
  // it still answers for the video before this one until the new one has loaded
  const data = () => { const d = p?.getVideoData?.(); return d?.video_id && d.video_id !== song?.ref ? null : d ?? {} }
  youtube().then((yt) => {
    if (over) return
    const made = new yt.Player(inside(box), {
      width: '100%', height: '100%', playerVars: { autoplay: 0, controls: 0, disablekb: 1, playsinline: 1, rel: 0, origin: location.origin },
      events: {
        onReady: () => { if (over) return; p = made; p.setVolume(vol); load() },
        onStateChange: ({ data: s }: { data: number }) => {
          if (over) return
          if (s === 1) { if (wanted) tell.playing(); else p?.pauseVideo() }
          else if (s === 0) tell.ended()
          else if (s === 2 && wanted) tell.blocked()
        },
        onError: ({ data: n }: { data: number }) => { if (!over) tell.failed(WHY[n] ?? "YouTube can't play that video.", [2, 100, 101, 150].includes(n)) },
        onAutoplayBlocked: () => { if (!over) tell.blocked() },
      },
    })
  }).catch(() => { if (!over) tell.failed("YouTube couldn't be reached.") })
  return {
    start(s, a, playing) { song = s; at = a; wanted = playing; load() },
    play(a) { wanted = true; if (!p) return; p.seekTo(a, true); p.playVideo() },
    pause() { wanted = false; p?.pauseVideo() },
    // a video that's only been cued starts playing when it's moved
    seek(a) { if (p && (wanted || p.getPlayerState() === 2)) p.seekTo(a, true); else load() },
    volume(v) { vol = v; if (v) p?.unMute(); p?.setVolume(v) },
    place() {
      const d = data()
      if (!p || !d) return null
      const secs = p.getDuration() || 0
      return { at: p.getCurrentTime() || 0, ...(secs > 0 && !d.isLive ? { secs } : {}), ...(d.title ? { title: d.title } : {}) }
    },
    destroy() { over = true; p?.destroy(); box.replaceChildren() },
  }
}

/** The videos in a YouTube playlist (it gives the first 200), read by the player itself, as asking YouTube any other way needs a key. */
export async function videosIn(box: HTMLElement, list: string): Promise<string[]> {
  const yt = await youtube().catch(() => { throw new Error("YouTube couldn't be reached.") })
  let p: YTPlayer | undefined
  try {
    return await new Promise<string[]>((done, fail) => {
      const none = () => fail(new Error("YouTube didn't open that playlist. It has to be public or unlisted, not private.")), late = setTimeout(none, 20_000)
      const look = () => { const ids = p?.getPlaylist(); if (ids?.length) { clearTimeout(late); done(ids) } }
      const every = setInterval(() => { try { look() } catch { /* not ready yet */ } }, 300)
      setTimeout(() => clearInterval(every), 20_500)
      p = new yt.Player(inside(box), {
        width: '100%', height: '100%', playerVars: { controls: 0, playsinline: 1, origin: location.origin },
        // an error is about its first video, which may be private while the rest aren't, so that doesn't stop it
        events: { onReady: () => p!.cuePlaylist({ listType: 'playlist', list }), onStateChange: look },
      })
    })
  } finally { p?.destroy(); box.replaceChildren() }
}

// ---------- Spotify ----------
// https://developer.spotify.com/documentation/embeds/references/iframe-api. It has no volume, and doesn't say why it won't play.

interface SpotifyApi { createController(el: HTMLElement, o: object, made: (c: Controller) => void): void }
interface Controller {
  loadEntity?(uri: string): void; loadUri(uri: string): void; play(): void; pause(): void; resume(): void; seek(s: number): void; destroy(): void
  addListener(event: string, f: (e: { data: { isPaused: boolean; position: number; duration: number } }) => void): void
}
const spotify = () => script<SpotifyApi>('https://open.spotify.com/embed/iframe-api/v1', (done) => { (window as unknown as { onSpotifyIframeApiReady: (api: SpotifyApi) => void }).onSpotifyIframeApiReady = done })

export function spotifyPlayer(box: HTMLElement, tell: Told): Player {
  let c: Controller | null = null, over = false, song: Song | null = null, at = () => 0, wanted = false
  let last: { at: number; secs: number } | null = null, heard = false, late: ReturnType<typeof setTimeout> | undefined
  const begin = () => {
    clearTimeout(late)
    if (!c || !wanted) return
    // it says nothing when the browser stops it, so: no sound after a while means the person has to press
    late = setTimeout(() => { if (wanted && !heard) tell.blocked() }, 5000)
  }
  const fresh = () => { last = null; heard = false }
  spotify().then((api) => {
    if (over || !song) return
    const first = song
    api.createController(inside(box), { uri: `spotify:${first.ref}`, width: '100%', height: 152 }, (made) => {
      if (over) { made.destroy(); return }
      c = made
      made.addListener('ready', () => { if (over) return; if (song !== first) load(); else if (wanted) { made.play(); begin() } })
      made.addListener('playback_update', ({ data: d }) => {
        if (over || !song) return
        const was = last, short = d.duration > 0 && d.duration <= 31_000
        last = { at: d.position / 1000, secs: d.duration / 1000 }
        if (!d.isPaused && d.position > 0) {
          if (!wanted) { made.pause(); return }
          if (!heard) { heard = true; clearTimeout(late); tell.preview(short); tell.playing(); const a = at(); if (!short && !isWhole(song) && a > 4 && a < last.secs - 2) made.seek(a) }
        } else if (heard && wanted && d.isPaused) {
          // a song that's over is paused at one of its ends
          if (was && was.secs - was.at < 2.5) { heard = false; if (!short && !isWhole(song)) tell.ended() } else { heard = false; tell.blocked() }
        }
      })
    })
  }).catch(() => { if (!over) tell.failed("Spotify couldn't be reached.") })
  const load = () => { if (!c || !song) return; fresh(); const uri = `spotify:${song.ref}`; if (c.loadEntity) c.loadEntity(uri); else c.loadUri(uri); if (wanted) { c.play(); begin() } }
  return {
    start(s, a, playing) { song = s; at = a; wanted = playing; load() },
    play() { wanted = true; heard = false; if (last?.at) c?.resume(); else c?.play(); begin() },
    pause() { wanted = false; clearTimeout(late); c?.pause() },
    seek(a) { if (song && !isWhole(song)) c?.seek(a) },
    volume() { /* Spotify doesn't let a page set it */ },
    place: () => (last && last.secs > 31 && song && !isWhole(song) ? last : null),
    destroy() { over = true; clearTimeout(late); c?.destroy(); box.replaceChildren() },
  }
}
