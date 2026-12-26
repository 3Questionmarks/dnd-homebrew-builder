import type { Song } from '../online/music'
import { channel } from './links'
import { looper, LOOPABLE, type Looper } from './looper'
import type { Loop } from './loop'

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
  /** Where it is, if that's known. Without `secs` it has no end, such as a live stream */ place(): { at: number; secs?: number; title?: string; artist?: string } | null
  /** Whether it takes a looping song back by itself. Otherwise the deck does, with less care. */ loops?(): boolean
  destroy(): void
}

/** YouTube's script, once in each window that has a player, as it only hears from players in its own. A failure is tried again next time. */
const scripts = new WeakMap<Window, Promise<YT>>()
function youtube(box: HTMLElement): Promise<YT> {
  const doc = box.ownerDocument, w = doc.defaultView as (Window & { YT?: YT; onYouTubeIframeAPIReady?: () => void }) | null
  if (!w) return Promise.reject(new Error('closed'))
  let p = scripts.get(w)
  if (!p) {
    p = new Promise<YT>((done, fail) => {
      w.onYouTubeIframeAPIReady = () => done(w.YT!)
      const s = doc.createElement('script')
      s.src = 'https://www.youtube.com/iframe_api'; s.async = true
      s.onerror = () => { s.remove(); scripts.delete(w); fail(new Error('unreachable')) }
      doc.head.append(s)
    })
    scripts.set(w, p)
  }
  return p
}

// ---------- uploaded songs ----------

type FetchSong = (ref: string) => Promise<Blob | undefined>
const looping = (s: Song): s is Song & { loop: Loop } => !!s.loop && !!s.secs && s.secs <= LOOPABLE && 'AudioContext' in window
/** For one song: the deck makes another for the next, so the two can run together. */
export function filePlayer(box: HTMLElement, tell: Told, fetchSong: FetchSong): Player {
  let p: Player | null = null, vol = 50
  return {
    start(song, at, playing) {
      p?.destroy()
      const plain = () => { p = elementPlayer(box, tell, fetchSong); p.volume(vol); p.start(song, at, playing) }
      if (!looping(song)) { plain(); return }
      p = loopPlayer(tell, fetchSong, song, plain); p.volume(vol); p.start(song, at, playing)
    },
    play: (at) => p?.play(at), pause: () => p?.pause(), seek: (at) => p?.seek(at), volume(v) { vol = v; p?.volume(v) },
    place: () => p?.place() ?? null, loops: () => !!p?.loops?.(), destroy: () => p?.destroy(),
  }
}

/** `plain`: play it the other way, when the browser can't take it apart. */
function loopPlayer(tell: Told, fetchSong: FetchSong, song: Song & { loop: Loop }, plain: () => void): Player {
  let l: Looper | null = null, over = false, wanted = false, vol = 50
  const go = async (at: number) => { if (await l!.play(at)) { if (over) return; if (wanted) tell.playing(); else l!.pause() } else if (!over && wanted) tell.blocked() }
  return {
    start(_, at, playing) {
      wanted = playing
      fetchSong(song.ref).then(async (b) => {
        if (over) return
        if (!b) { tell.failed('That file is no longer there.', true); return }
        let made: Looper
        try { made = await looper(b, song) } catch { if (!over) plain(); return }
        if (over) { made.destroy(); return }
        l = made; l.volume(vol / 100)
        if (wanted) void go(at())
      }).catch(() => { if (!over) tell.failed("That file couldn't be downloaded.") })
    },
    play(at) { wanted = true; if (l) void go(at) },
    pause() { wanted = false; l?.pause() },
    seek(at) { if (l && wanted) void go(at) },
    volume(v) { vol = v; l?.volume(v / 100) },
    place: () => (l ? { at: l.at(), secs: l.secs } : null),
    loops: () => true,
    destroy() { over = true; l?.destroy() },
  }
}

function elementPlayer(_box: HTMLElement, tell: Told, fetchSong: FetchSong): Player {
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
  /** not in the documentation, so it may go */ getVideoData?(): { title?: string; author?: string; video_id?: string; isLive?: boolean } | undefined
}
const inside = (box: HTMLElement) => { const el = box.ownerDocument.createElement('div'); box.replaceChildren(el); return el }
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
  youtube(box).then((yt) => {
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
      return { at: p.getCurrentTime() || 0, ...(secs > 0 && !d.isLive ? { secs } : {}), ...(d.title ? { title: d.title } : {}), ...(d.author ? { artist: channel(d.author) } : {}) }
    },
    destroy() { over = true; try { p?.destroy() } catch { /* its window has gone */ } box.replaceChildren() },
  }
}

/** The videos in a YouTube playlist (it gives the first 200), read by the player itself, as asking YouTube any other way needs a key. */
export async function videosIn(box: HTMLElement, list: string): Promise<string[]> {
  const yt = await youtube(box).catch(() => { throw new Error("YouTube couldn't be reached.") })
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
