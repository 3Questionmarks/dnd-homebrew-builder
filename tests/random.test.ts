import { describe, expect, it } from 'vitest'
import { die } from '../src/engine/random'

describe('fair dice', () => {
  it('rolls every face of a d20 about equally often', () => {
    const N = 200_000
    const counts = new Array(21).fill(0)
    for (let i = 0; i < N; i++) counts[die(20)]++
    expect(counts[0]).toBe(0)
    // chi-squared with 19 degrees of freedom: 43.8 is the 0.1% critical value
    const e = N / 20
    const chi = counts.slice(1).reduce((a, c) => a + (c - e) ** 2 / e, 0)
    expect(chi).toBeLessThan(43.8)
  })
  it('stays in range for odd sizes', () => {
    for (let i = 0; i < 10_000; i++) { const v = die(7); expect(v >= 1 && v <= 7).toBe(true) }
  })
})
