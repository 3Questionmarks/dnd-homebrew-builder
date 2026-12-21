// Dice randomness. Uses the browser's cryptographic generator (crypto.getRandomValues), and maps
// it to 1..n by rejection sampling so every face is exactly equally likely (no modulo bias).

const buf = new Uint32Array(64)
let pos = buf.length
function u32(): number {
  if (pos >= buf.length) { crypto.getRandomValues(buf); pos = 0 }
  return buf[pos++]
}

/** A fair roll of an n-sided die: 1..n. */
export function die(n: number): number {
  if (n <= 1) return 1
  // the largest multiple of n that fits in 2^32; values at or above it are thrown away and redrawn
  const limit = 2 ** 32 - (2 ** 32 % n)
  for (;;) {
    const x = u32()
    if (x < limit) return (x % n) + 1
  }
}
