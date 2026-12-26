import type { Song } from '../online/music'

// The two things that can play a song, all driven the same way by the deck (deck.ts).

export interface Told {
  /** it's really playing now */ playing(): void
  /** it isn't, and only the person can start it: the browser wants a click first, or they paused it in the player */ blocked(): void
  ended(): void
  /** `gone`: nobody else can play it either */ failed(why: string, gone?: boolean): void
}
export interface Player {
  /** `at`: asked when it's ready, as the song plays on meanwhile */
  start(song: Song, at: () => number, playing: boolean): void
  play(at: number): void
  pause(): void
  seek(at: number): void
  /** 0 to 100 */ volume(v: number): void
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
