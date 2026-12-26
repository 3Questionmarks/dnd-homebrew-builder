import type { DiceFinish, DicePattern } from '../engine/diceLook'
import type { V3 } from './shapes'

// Patterns that run through a die as if it were cut from one block: each spot's colour comes from where it is in the
// die, so they carry on from one face to the next.

const hash = (x: number, y: number, z: number) => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177)
  h = Math.imul(h ^ (h >>> 13), 1103515245)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295
}
const ease = (t: number) => t * t * (3 - 2 * t)
const between = (lo: number, hi: number, v: number) => ease(Math.max(0, Math.min(1, (v - lo) / (hi - lo))))
/** Smooth random hills, 0 to 1. */
function hills([x, y, z]: V3): number {
  const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = ease(x - X), v = ease(y - Y), w = ease(z - Z)
  const row = (b: number, c: number) => hash(X, Y + b, Z + c) * (1 - u) + hash(X + 1, Y + b, Z + c) * u
  return (row(0, 0) * (1 - v) + row(1, 0) * v) * (1 - w) + (row(0, 1) * (1 - v) + row(1, 1) * v) * w
}
function rough(p: V3, layers: number) {
  let sum = 0, size = 0.5, total = 0
  for (let i = 0, k = 1; i < layers; i++, k *= 2, size /= 2) { sum += hills([p[0] * k + i * 17, p[1] * k + i * 31, p[2] * k + i * 47]) * size; total += size }
  return sum / total
}

/** How much of the second colour there is at a point in the die, 0 to 1. */
export function patternAt(pattern: DicePattern, p: V3): number {
  const at = (k: number): V3 => [p[0] * k + 9, p[1] * k + 5, p[2] * k + 7]
  if (pattern === 'marble') return 0.9 * (1 - between(0, 0.055, Math.abs(rough(at(1.3), 4) - 0.5))) + 0.18 * rough(at(0.8), 2)
  if (pattern === 'swirl') return between(0.36, 0.62, rough(at(1.25), 3))
  if (pattern === 'speckle') return between(0.68, 0.76, hills(at(8)))
  return 0
}

/** The grain of a material at a point in the die: how much lighter or darker it is there (-1 to 1), and how high its surface is (0 to 1). */
const GRAIN: Partial<Record<DiceFinish, (p: V3) => [shade: number, height: number]>> = {
  // growth rings around a slanted trunk that isn't quite round, with fine fibres along it
  wood: ([x, y, z]) => {
    const u = x * 0.94 + z * 0.34, w = z * 0.94 - x * 0.34, bend = hills([u * 0.9 + 3, y * 0.5 + 3, w * 0.9 + 3])
    const ring = (Math.hypot(u + 1.7, w + 0.9) * 4.2 + bend * 2.2) % 1, line = ring < 0.8 ? ring / 0.8 : (1 - ring) / 0.2, fibre = hills([u * 22 + 40, y * 2 + 40, w * 22 + 40])
    return [0.08 - line * 0.3 - fibre * 0.16, 1 - line * 0.5 - fibre * 0.3]
  },
  stone: ([x, y, z]) => { const big = rough([x * 2.4 + 9, y * 2.4 + 9, z * 2.4 + 9], 3), fine = hills([x * 17 + 60, y * 17 + 60, z * 17 + 60]); return [(big - 0.5) * 0.5 + (fine - 0.5) * 0.22, big * 0.6 + fine * 0.4] },
  hammered: ([x, y, z]) => { const h = hills([x * 4.2 + 30, y * 4.2 + 30, z * 4.2 + 30]); return [(h - 0.5) * 0.25, h] },
  glitter: ([x, y, z]) => { const k = 26, f = hash(Math.floor(x * k), Math.floor(y * k), Math.floor(z * k)); return [f > 0.86 ? 0.35 + (f - 0.86) * 4.5 : -0.12 * f, 0] },
}
export const grainOf = (f: DiceFinish) => GRAIN[f]
