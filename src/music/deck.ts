import { playedFor, type NowPlaying, type Song } from '../online/music'
import { backAt, inLoop, roundOf } from './loop'
import { swell } from './looper'
import { filePlayer, youtubePlayer, type Player, type Told } from './players'

// Plays what the campaign's jukebox says, keeping in step with everyone else. It only follows: what plays is decided in
// the database, and the page is told here when a song has ended, so it can say so there.

export type DeckState = { is: 'loading' | 'playing' | 'paused' | 'blocked' } | { is: 'failed'; why: string; /** for everyone */ gone?: boolean }
export type About = { title?: string; artist?: string; secs?: number }
export interface DeckTells {
  state(s: DeckState): void
  /** Said again every so often until another song starts, in case it didn't get through. */
  ended(now: NowPlaying, secs?: number): void
  /** the song's title and length, once its player knows them */ learnt(now: NowPlaying, about: About): void
  /** A video that's no longer on is still fading out, and has to stay in sight until it's gone. */ leaving?(video: boolean): void
}
export type MakePlayer = (box: HTMLElement, tell: Told) => Player

const STEP = 3 // seconds apart from the others before it's worth a jump
const NEW = 8 // seconds in, when a song still counts as just starting
const SETTLE = 60_000 // how long a song that's just started may be held up, such as by an advert, without skipping to catch up
/** How far behind the others this page is in a song it started late, kept for when the song goes to another window or is taken up again. */
const behind = new Map<string | undefined, { play: number; secs: number }>()
const CUT = 1.5 // the longest fade for a video that's cut short, as nothing else can start until it's gone
interface Leaving { player: Player; fade: number; /** when it began to fade. Not until the next song is heard */ since: number; video: boolean; volume: number }
const sameLoop = (a?: Song | null, b?: Song | null) => JSON.stringify(a?.loop ?? null) === JSON.stringify(b?.loop ?? null)
export class Deck {
  private player: Player | null = null
  private kind = ''
  private now: NowPlaying | null = null
  private is: DeckState = { is: 'paused' }
  private over = 0
  private moved = 0
  private told = false
  /** seconds behind the others, from starting late */ private late = 0
  /** until when a delay only makes it later. 0: it keeps up */ private settling = 0
  private volume = 0
  private sent = -1
  private fade = 0
  /** the song that's starting: since when it's been heard, 0 until then */ private rising: { fade: number; since: number } | null = null
  private leaving: Leaving[] = []
  /** a video fading out before the next takes its place */ private held: { since: number; fade: number; volume: number } | null = null
  /** a loop the deck takes back itself has been round */ private round = false
  private readonly timer: ReturnType<typeof setInterval>
  private readonly ticker: ReturnType<typeof setInterval>
  private readonly box: HTMLElement
  private readonly tells: DeckTells
  private readonly make: Record<Song['kind'], MakePlayer>
  constructor(box: HTMLElement, tells: DeckTells, fetchSong: (ref: string, of?: string) => Promise<Blob | undefined>, make?: Partial<Record<Song['kind'], MakePlayer>>) {
    this.box = box; this.tells = tells
    this.make = { youtube: youtubePlayer, file: (b, t) => { const of = this.now?.of; return filePlayer(b, t, (ref) => fetchSong(ref, of)) }, ...make }
    this.timer = setInterval(() => this.check(), 2000)
    this.ticker = setInterval(() => this.tick(), 100)
  }

  /** What should be playing. Null: nothing, here at least. */
  set(now: NowPlaying | null, volume: number) {
    const was = this.now, song = now?.song, before = this.volume
    this.now = now; this.volume = volume
    if (now?.fade !== undefined) this.fade = now.fade
    if (!now || !song) { this.part(now ? this.fade : 0, before); return }
    const next = !was || was.play !== now.play || was.of !== now.of
    if (this.kind && (this.kind !== song.kind || (next && this.kind === 'file'))) this.part(this.fade, before)
    if (!this.player) { this.make1(song.kind); this.begin(!!was || playedFor(now) < 5); return }
    if (next) { this.begin(true, before); return }
    if (!sameLoop(was.song, song)) { this.begin(false); return }
    this.level()
    if (was.playing !== now.playing) {
      if (Math.abs(playedFor(now) - playedFor(was)) > STEP) this.lag(0) // moved meanwhile
      if (now.playing) this.player.play(this.should(now)); else this.player.pause()
      if (this.is.is !== 'failed') this.say({ is: now.playing ? 'loading' : 'paused' })
    } else if (now.playing ? Math.abs(was.from - now.from) > 1000 : was.at !== now.at) { this.moved = Date.now(); this.over = 0; this.round = false; this.rising = null; this.settling = 0; this.lag(0); this.player.seek(this.should(now)) }
  }
  /** The person pressed to hear it, which the browser may have been waiting for. */
  press() { if (this.now?.playing && this.is.is === 'blocked') { this.settling = 0; this.lag(0); this.say({ is: 'loading' }); this.player?.play(this.should(this.now)) } }
  place() { return this.held ? null : this.player?.place() ?? null }
  destroy() { clearInterval(this.timer); clearInterval(this.ticker); this.now = null; this.part(0); this.gone(() => true) }

  /** Seconds into the song this page should be. */
  private should(now: NowPlaying) { return now.song ? inLoop(now.song, Math.max(0, playedFor(now) - this.late)) : 0 }
  private lag(secs: number) { this.late = secs; if (this.now) behind.set(this.now.of, { play: this.now.play, secs }) }
  private make1(kind: Song['kind']) { this.kind = kind; this.sent = -1; const p: Player = this.make[kind](this.box, this.listener(() => this.player === p)); this.player = p }
  /** Let go of what's playing: at once, or fading while the next song starts. */
  private part(fade: number, volume = this.volume) {
    const player = this.player, video = this.kind === 'youtube', heard = this.is.is === 'playing' && !this.held && !(video && this.over)
    this.player = null; this.kind = ''; this.held = null; this.rising = null
    if (!player) return
    if (!heard || fade <= 0) { player.destroy(); return }
    // the next song isn't here yet to be heard, but it shouldn't be waited for too long
    const last = !this.now?.song || video
    this.leaving.push({ player, fade: video ? Math.min(fade, CUT) : fade, since: last ? Date.now() : Date.now() + 5000, video, volume })
    if (video) this.tells.leaving?.(true)
  }
  private gone(which: (l: Leaving) => boolean) {
    const out = this.leaving.filter(which)
    if (!out.length) return
    this.leaving = this.leaving.filter((l) => !out.includes(l))
    for (const l of out) l.player.destroy()
    if (out.some((l) => l.video)) this.tells.leaving?.(false)
  }
  /** How loud it should be now, with the fades. */
  private level() {
    if (!this.player) return
    const { now, player, rising, held } = this, t = Date.now(), song = now?.song, p = held ? null : player.place()
    let v = 1
    if (rising) { const x = rising.since ? (t - rising.since) / 1000 / rising.fade : 0; if (x >= 1) this.rising = null; else v *= swell(x) }
    if (held) v *= swell(1 - (t - held.since) / 1000 / held.fade)
    if (p && song?.loop && !player.loops?.()) {
      const { start, fade } = song.loop, back = backAt({ kind: song.kind, loop: song.loop })
      if (fade > 0) v *= swell(Math.min((back - p.at) / fade, this.round ? (p.at - start) / fade : 1))
    } else if (p?.secs && song && !song.loop && this.kind === 'youtube' && this.fade > 0) v *= swell((p.secs - p.at) / Math.min(this.fade, p.secs / 3))
    const to = Math.round((held ? held.volume : this.volume) * v)
    if (to !== this.sent) { this.sent = to; player.volume(to) }
  }
  /** Ten times a second: fades, the join of a loop, and an uploaded song that's about to run into the next. */
  private tick() {
    const t = Date.now(), { now } = this, song = now?.song
    for (const l of this.leaving) if (t > l.since) l.player.volume(l.volume * swell(1 - (t - l.since) / 1000 / l.fade))
    this.gone((l) => t - l.since > l.fade * 1000)
    if (this.held && t - this.held.since > this.held.fade * 1000) { this.held = null; this.start() }
    if (!this.player || !song || !(this.fade > 0 || song.loop || this.rising || this.held)) return
    if (now.playing && this.is.is === 'playing' && !this.held) {
      const p = this.player.place()
      if (p && song.loop && !this.player.loops?.() && p.at >= backAt({ kind: song.kind, loop: song.loop }) - .03 && t - this.moved > 700) { this.moved = t; this.round = true; this.player.seek(song.loop.start) }
      // said a little early, as it takes a moment to reach everyone
      if (p?.secs && !song.loop && !this.over && this.kind === 'file' && this.fade > 0 && p.at >= p.secs - Math.min(this.fade, p.secs / 3) - .4) { this.over = t; this.tells.ended(now, p.secs) }
    }
    this.level()
  }
  private say(s: DeckState) { this.is = s; this.tells.state(s) }
  /** `fresh`: it's just starting for everyone, so it may fade in. */
  private begin(fresh: boolean, before = this.volume) {
    const now = this.now!, cut = this.kind === 'youtube' && this.is.is === 'playing' && !this.over && this.fade > 0 && fresh
    const had = behind.get(now.of)
    this.late = had?.play === now.play ? had.secs : 0
    this.settling = playedFor(now) - this.late < NEW ? Date.now() + SETTLE : 0
    this.over = 0; this.told = false; this.moved = Date.now(); this.round = playedFor(now) - this.late > this.should(now) + .5
    this.rising = fresh && this.fade > 0 && now.playing ? { fade: this.fade, since: 0 } : null
    if (this.kind === 'youtube') this.gone((l) => l.video) // only one at a time
    if (cut) this.held ??= { since: Date.now(), fade: Math.min(this.fade, CUT), volume: before }
    this.say({ is: now.playing ? 'loading' : 'paused' })
    if (!this.held) this.start()
  }
  private start() {
    const now = this.now
    if (!now?.song || !this.player) return
    this.level()
    this.player.start(now.song, () => this.from(), now.playing)
  }
  /** Where to start, once it has loaded: a new song from its beginning, however long that took. */
  private from() {
    if (!this.now) return 0
    if (this.settling && this.now.playing) this.lag(playedFor(this.now))
    return this.should(this.now)
  }
  private listener(mine: () => boolean): Told {
    return {
      playing: () => {
        if (!mine() || !this.now?.playing || this.held) return
        const t = Date.now()
        if (this.rising && !this.rising.since) this.rising.since = t
        for (const l of this.leaving) l.since = Math.min(l.since, t)
        this.say({ is: 'playing' })
      },
      blocked: () => { if (mine() && this.now?.playing && !this.over && !this.held && this.is.is !== 'failed') this.say({ is: 'blocked' }) },
      ended: () => {
        if (!mine() || !this.now?.playing || this.held) return
        const loop = this.now.song?.loop
        // the loop was set to end past where the song does
        if (loop) { this.moved = Date.now(); this.round = true; this.player!.play(loop.start); return }
        if (!this.over) { this.over = Date.now(); this.tells.ended(this.now, this.player?.place()?.secs) }
      },
      failed: (why, gone) => { if (mine()) this.say({ is: 'failed', why, gone }) },
    }
  }
  private check() {
    const { now, player } = this, p = this.place()
    if (!now?.song || !player || !p) return
    if (this.settling && now.playing && this.is.is === 'playing' && !this.over) {
      const song = now.song, round = song.loop ? roundOf({ kind: song.kind, loop: song.loop }) : 0
      let more = this.should(now) - p.at
      if (round && more < -round / 2) more += round
      if (more > .5) this.lag(this.late + more)
      if (Date.now() > this.settling) this.settling = 0
    }
    if (!this.told && (p.secs || p.title) && this.is.is === 'playing') {
      this.told = true
      this.tells.learnt(now, { title: p.title, artist: p.artist, secs: p.secs })
      // it was over before anyone was here to hear it
      if (p.secs && !now.song.loop && this.should(now) > p.secs && !this.over) { this.over = Date.now(); this.tells.ended(now, p.secs) }
    }
    if (!now.playing || !p.secs) return
    if (this.over) { if (Date.now() - this.over > 10_000) { this.over = Date.now(); this.tells.ended(now, p.secs) } return }
    if (this.is.is !== 'playing') return
    const should = this.should(now), loop = now.song.loop, apart = Math.abs(should - p.at)
    if (loop) {
      // either side of the join is close by. Taking a video back takes it a moment each time, so it's let drift further
      const round = roundOf({ kind: now.song.kind, loop }), off = p.at >= loop.start && should >= loop.start ? Math.min(apart, Math.abs(round - apart)) : apart
      if (off > (player.loops?.() ? STEP : 15) && Date.now() - this.moved > 8000) { this.moved = Date.now(); player.seek(should) }
      return
    }
    // held up at the start, such as by an advert, it plays to its end: whoever is ahead decides when the next one starts
    if (should < p.secs - 2 && apart > STEP && Date.now() - this.moved > 8000) { this.moved = Date.now(); player.seek(should) }
  }
}
