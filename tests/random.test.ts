import { describe, expect, it } from 'vitest'
import { die } from '../src/engine/random'

describe('fair dice', () => {
  it('rolls every face of a d20 about equally often', () => {
    const N = 200_000
    const counts = new Array(21).fill(0)
    for (let i = 0; i < N; i++) counts[die(20)]++
    expect(counts[0]).toBe(0)
    // chi-squared with 19 degrees of freedom: about 66 is the one-in-a-million critical value (0.1% failed by chance now and then; a real bias at 200,000 rolls lands far above either)
    const e = N / 20
    const chi = counts.slice(1).reduce((a, c) => a + (c - e) ** 2 / e, 0)
    expect(chi).toBeLessThan(66)
  })
  it('stays in range for odd sizes', () => {
    for (let i = 0; i < 10_000; i++) { const v = die(7); expect(v >= 1 && v <= 7).toBe(true) }
  })
})

import { setRng, DEFAULT_RNG } from '../src/engine/random'
describe('karmic dice', () => {
  it('raises the average d20 and cuts long low streaks', () => {
    setRng({ method: 'karmic', low: 7, streak: 2, extra: 1 })
    const N = 100_000
    // runs of four low rolls: about 975 with fair dice, about 120 with these. The longest run alone is down to luck.
    let sum = 0, run = 0, fours = 0
    for (let i = 0; i < N; i++) { const v = die(20); sum += v; run = v <= 7 ? run + 1 : 0; if (run === 4) fours++ }
    setRng(DEFAULT_RNG)
    expect(sum / N).toBeGreaterThan(10.6)
    expect(fours).toBeLessThan(300)
  })
})
