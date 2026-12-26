import type { Song } from '../online/music'

/** A song that goes round, in seconds: played up to `end`, it goes on from `start`. The last `fade` before the end is
 * where one runs into the other. */
export interface Loop { start: number; end: number; fade: number }
type Looping = Pick<Song, 'kind' | 'loop'>

/** Where it goes back. An uploaded song starts again while its end still fades; YouTube has one player, so there it fades out, then in. */
export const backAt = ({ kind, loop }: { kind: Song['kind']; loop: Loop }) => loop.end - (kind === 'file' ? loop.fade : 0)
export const roundOf = (s: { kind: Song['kind']; loop: Loop }) => backAt(s) - s.loop.start
/** Where in the song someone is who has listened for this long. The database works it out the same way (private.looped). */
export function inLoop({ kind, loop }: Looping, at: number): number {
  if (!loop) return at
  const back = backAt({ kind, loop })
  return at < back ? at : loop.start + (at - back) % (back - loop.start)
}
/** What's wrong with a loop, if anything. */
export function badLoop(l: Loop, secs?: number): string | undefined {
  if (!(l.start >= 0) || !(l.end > l.start)) return 'The end has to come after the start.'
  if (secs && l.end > secs + .05) return 'The end is past the end of the song.'
  if (l.end - l.start < 1 + 2 * l.fade) return l.fade ? 'That fade is too long for so short a loop.' : 'A loop has to be at least a second long.'
}

/** 1:02.345, 62.345 or 1:02 as seconds. */
export function readTime(text: string): number | undefined {
  const m = /^\s*(?:(?:(\d+):)?(\d+):)?(\d+(?:[.,]\d*)?)\s*$/.exec(text)
  return m ? Math.round(((+(m[1] ?? 0) * 60 + +(m[2] ?? 0)) * 60 + +m[3].replace(',', '.')) * 1000) / 1000 : undefined
}
/** To the thousandth, as readTime reads it. */
export function exactTime(secs: number): string {
  const ms = Math.round(secs * 1000), m = Math.floor(ms / 60_000), s = (ms % 60_000 / 1000).toFixed(3)
  return `${m}:${s.padStart(6, '0')}`
}
