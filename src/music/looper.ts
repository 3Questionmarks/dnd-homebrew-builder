import { backAt, inLoop, type Loop } from './loop'
import type { Song } from '../online/music'

// Plays an uploaded song round and round between two points. The browser's own clock for sound starts each round, so the
// join is where it was set to the sample, which an <audio> element can't do.

/** Longer ones would take too much memory: they're kept as plain sound, about 20 MB a minute. */
export const LOOPABLE = 600
let ctx: AudioContext | null = null
const AHEAD = 12, SOFT = .008 // seconds; the least fade there is, against clicks

/** Two different sounds stay about as loud all through when each follows a quarter of a circle. */
export const swell = (x: number) => Math.sin(Math.min(1, Math.max(0, x)) * Math.PI / 2)
const curve = (up: boolean) => Float32Array.from({ length: 33 }, (_, i) => swell(up ? i / 32 : 1 - i / 32))
const UP = curve(true), DOWN = curve(false)

export interface Looper { play(at: number): Promise<boolean>; pause(): void; volume(v: number): void; at(): number; secs: number; destroy(): void }
export async function looper(file: Blob, song: Song & { loop: Loop }): Promise<Looper> {
  const c = ctx ??= new AudioContext(), sound = await c.decodeAudioData(await file.arrayBuffer())
  const { start, fade } = song.loop, back = backAt(song), soft = Math.max(fade, SOFT), out = c.createGain()
  out.connect(c.destination)
  let rounds: { from: AudioBufferSourceNode; gain: GainNode; ends: number }[] = [], begun = 0, first = 0, next = 0, going = false, over = false, held = 0
  /** One time through from `from` to the join, and out. Gives when the next one starts. */
  const round = (when: number, from: number, joins: boolean) => {
    const s = c.createBufferSource(), g = c.createGain(), leaves = when + back - from
    s.buffer = sound; s.connect(g).connect(out)
    if (joins) g.gain.setValueCurveAtTime(UP, when, soft)
    g.gain.setValueCurveAtTime(DOWN, Math.max(leaves, when + (joins ? soft : 0) + .001), soft)
    s.start(when, from); s.stop(leaves + soft + .01)
    rounds.push({ from: s, gain: g, ends: leaves + soft + .01 })
    return leaves
  }
  const fill = () => {
    if (!going) return
    rounds = rounds.filter((r) => r.ends > c.currentTime)
    while (next < c.currentTime + AHEAD) next = round(next, start, true)
  }
  const timer = setInterval(fill, 1000)
  const hush = () => { for (const r of rounds) { try { r.from.stop() } catch { /* it has already */ } r.gain.disconnect() } rounds = [] }
  const at = () => (going ? inLoop(song, first + Math.max(0, c.currentTime - begun)) : held)
  return {
    secs: sound.duration, at,
    async play(p) {
      going = false; hush()
      // a page that hasn't been clicked yet is kept silent, and this never answers then
      if (c.state !== 'running') await Promise.race([c.resume(), new Promise((r) => setTimeout(r, 400))])
      if (over || c.state !== 'running') return false
      hush(); first = inLoop(song, p); begun = c.currentTime + .03; going = true
      next = round(begun, first, false); fill()
      return true
    },
    pause() { held = at(); going = false; hush() },
    volume(v) { out.gain.setTargetAtTime(v, c.currentTime, .02) },
    destroy() { over = true; going = false; clearInterval(timer); hush(); out.disconnect() },
  }
}
