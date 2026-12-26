import { placeIn, type NowPlaying, type Song } from '../online/music'
import { filePlayer, spotifyPlayer, youtubePlayer, type Player, type Told } from './players'

// Plays what the campaign's jukebox says, keeping in step with everyone else. It only follows: what plays is decided in
// the database, and the page is told here when a song has ended, so it can say so there.

export type DeckState = { is: 'loading' | 'playing' | 'paused' | 'blocked' } | { is: 'failed'; why: string; /** for everyone */ gone?: boolean }
export interface DeckTells {
  state(s: DeckState, preview: boolean): void
  /** Said again every so often until another song starts, in case it didn't get through. */
  ended(play: number, secs?: number): void
  /** the song's title and length, once its player knows them */ learnt(song: Song, about: { title?: string; secs?: number }): void
}
export type MakePlayer = (box: HTMLElement, tell: Told) => Player

const STEP = 3 // seconds apart from the others before it's worth a jump
export class Deck {
  private player: Player | null = null
  private kind = ''
  private now: NowPlaying | null = null
  private is: DeckState = { is: 'paused' }
  private preview = false
  private over = 0
  private moved = 0
  private told = false
  private readonly timer: ReturnType<typeof setInterval>
  private readonly box: HTMLElement
  private readonly tells: DeckTells
  private readonly make: Record<Song['kind'], MakePlayer>
  constructor(box: HTMLElement, tells: DeckTells, fetchSong: (ref: string) => Promise<Blob | undefined>, make?: Partial<Record<Song['kind'], MakePlayer>>) {
    this.box = box; this.tells = tells
    this.make = { youtube: youtubePlayer, spotify: spotifyPlayer, file: (b, t) => filePlayer(b, t, fetchSong), ...make }
    this.timer = setInterval(() => this.check(), 2000)
  }

  /** What should be playing. Null: nothing, here at least. */
  set(now: NowPlaying | null, volume: number) {
    const was = this.now, song = now?.song
    this.now = now
    if (!now || !song) { this.drop(); return }
    if (this.kind !== song.kind) this.drop()
    if (!this.player) { this.kind = song.kind; this.player = this.make[song.kind](this.box, this.listener()); this.player.volume(volume); this.begin(); return }
    this.player.volume(volume)
    if (!was || was.play !== now.play) { this.begin(); return }
    if (was.playing !== now.playing) {
      if (now.playing) this.player.play(placeIn(now)); else this.player.pause()
      if (this.is.is !== 'failed') this.say({ is: now.playing ? 'loading' : 'paused' })
    } else if (now.playing ? Math.abs(was.from - now.from) > 1000 : was.at !== now.at) { this.moved = Date.now(); this.over = 0; this.player.seek(placeIn(now)) }
  }
  /** The person pressed to hear it, which the browser may have been waiting for. */
  press() { if (this.now?.playing && this.is.is === 'blocked') { this.say({ is: 'loading' }); this.player?.play(placeIn(this.now)) } }
  place() { return this.player?.place() ?? null }
  destroy() { clearInterval(this.timer); this.now = null; this.drop() }

  private drop() { this.player?.destroy(); this.player = null; this.kind = '' }
  private say(s: DeckState) { this.is = s; this.tells.state(s, this.preview) }
  private begin() {
    const now = this.now!
    this.over = 0; this.preview = false; this.told = false; this.moved = Date.now()
    this.say({ is: now.playing ? 'loading' : 'paused' })
    this.player!.start(now.song!, () => (this.now ? placeIn(this.now) : 0), now.playing)
  }
  private listener(): Told {
    return {
      playing: () => { if (this.now?.playing) this.say({ is: 'playing' }) },
      blocked: () => { if (this.now?.playing && !this.over && this.is.is !== 'failed') this.say({ is: 'blocked' }) },
      ended: () => { if (this.now?.playing && !this.over) { this.over = Date.now(); this.tells.ended(this.now.play, this.player?.place()?.secs) } },
      failed: (why, gone) => this.say({ is: 'failed', why, gone }),
      preview: (on) => { this.preview = on },
    }
  }
  private check() {
    const { now, player } = this, p = player?.place()
    if (!now?.song || !player || !p) return
    if (!this.told && (p.secs || p.title) && this.is.is === 'playing') {
      this.told = true
      this.tells.learnt(now.song, { title: p.title, secs: p.secs })
      // it was over before anyone was here to hear it
      if (p.secs && placeIn(now) > p.secs && !this.over) { this.over = Date.now(); this.tells.ended(now.play, p.secs) }
    }
    if (!now.playing || !p.secs) return
    if (this.over) { if (Date.now() - this.over > 10_000) { this.over = Date.now(); this.tells.ended(now.play, p.secs) } return }
    if (this.is.is !== 'playing') return
    const should = placeIn(now)
    // held up at the start, such as by an advert, it plays to its end: whoever is ahead decides when the next one starts
    if (should < p.secs - 2 && Math.abs(should - p.at) > STEP && Date.now() - this.moved > 8000) { this.moved = Date.now(); player.seek(should) }
  }
}
