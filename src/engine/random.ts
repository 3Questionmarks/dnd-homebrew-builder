// Dice randomness. Methods (Settings → Rolling → Randomness):
//  fair:   the browser's cryptographic generator (crypto.getRandomValues), mapped to 1..n by rejection
//          sampling so every face is exactly equally likely (no modulo bias).
//  basic:  Math.random(), the browser's ordinary generator.
//  karmic: fair, except for d20s after a run of low rolls (our own take on Baldur's Gate 3's Karmic Dice):
//          once `streak` d20s in a row came up at or below `low`, each further d20 rolls `extra` hidden
//          extra dice and keeps the highest, until a d20 comes up above `low`. This changes the odds.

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
let lowRun = (() => { try { return parseInt(localStorage.getItem('dnd.karma') ?? '0', 10) || 0 } catch { return 0 } })()
let helped = 0
export const karmaHelps = () => helped

/** A roll of an n-sided die: 1..n, using the chosen method. */
export function die(n: number): number {
  if (cfg.method === 'basic') return 1 + Math.floor(Math.random() * n)
  if (cfg.method !== 'karmic' || n !== 20) return fair(n)
  let v = fair(20)
  if (lowRun >= cfg.streak) {
    const first = v
    for (let i = 0; i < cfg.extra; i++) v = Math.max(v, fair(20))
    if (v !== first) helped++
  }
  lowRun = v <= cfg.low ? lowRun + 1 : 0
  try { localStorage.setItem('dnd.karma', String(lowRun)) } catch { /* no storage */ }
  return v
}
