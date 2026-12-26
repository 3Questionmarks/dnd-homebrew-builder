// Dice randomness. Methods (Settings → Rolling → Randomness):
//  fair:   the browser's cryptographic generator (crypto.getRandomValues), mapped to 1..n by rejection
//          sampling so every face is exactly equally likely (no modulo bias).
//  basic:  Math.random(), the browser's ordinary generator.
//  karmic: fair, except after a run of low rolls (our own take on Baldur's Gate 3's Karmic Dice):
//          once `streak` dice of one size in a row came up low, each further die of that size rolls `extra`
//          hidden extra dice and keeps the highest, until one comes up above the low line. "Low" is `low` or
//          less on a d20, scaled to other dice (7 on a d20 = the bottom 35%: 1 on a d4, 2 on a d6…).
//          Every die size keeps its own streak. This changes the odds.

export interface RngConfig { method: 'fair' | 'basic' | 'karmic'; low: number; streak: number; extra: number }
export const DEFAULT_RNG: RngConfig = { method: 'fair', low: 7, streak: 2, extra: 1 }

let cfg: RngConfig = DEFAULT_RNG
export function setRng(c: RngConfig) { cfg = c }

const buf = new Uint32Array(64)
let pos = buf.length
function u32(): number {
  if (pos >= buf.length) { crypto.getRandomValues(buf); pos = 0 }
  return buf[pos++]
}

function fair(n: number): number {
  if (n <= 1) return 1
  // the largest multiple of n that fits in 2^32; values at or above it are thrown away and redrawn
  const limit = 2 ** 32 - (2 ** 32 % n)
  for (;;) {
    const x = u32()
    if (x < limit) return (x % n) + 1
  }
}

// karmic state: how many low d20s in a row, and how many times karma has stepped in (so a roll can say so)
const lowRun: Record<number, number> = (() => { try { const v = JSON.parse(localStorage.getItem('dnd.karma') ?? '{}'); return typeof v === 'object' && v ? v : {} } catch { return {} } })()
/** the low line for an n-sided die, scaled from the d20 setting */
export const lowLine = (n: number, low: number) => (n === 20 ? low : Math.floor((n * low) / 20))
let helped = 0
export const karmaHelps = () => helped

/** Rolls that aren't a player's: karmic dice neither help with these nor remember them. */
export function unbiased<T>(fn: () => T): T {
  const was = cfg
  if (cfg.method === 'karmic') cfg = { ...cfg, method: 'fair' }
  try { return fn() } finally { cfg = was }
}

/** A roll of an n-sided die: 1..n, using the chosen method. */
export function die(n: number): number {
  if (cfg.method === 'basic') return 1 + Math.floor(Math.random() * n)
  const line = lowLine(n, cfg.low)
  if (cfg.method !== 'karmic' || n <= 1 || line < 1) return fair(n)
  let v = fair(n)
  if ((lowRun[n] ?? 0) >= cfg.streak) {
    const first = v
    for (let i = 0; i < cfg.extra; i++) v = Math.max(v, fair(n))
    if (v !== first) helped++
  }
  lowRun[n] = v <= line ? (lowRun[n] ?? 0) + 1 : 0
  try { localStorage.setItem('dnd.karma', JSON.stringify(lowRun)) } catch { /* no storage */ }
  return v
}
