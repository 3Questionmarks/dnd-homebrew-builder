// Exact (or, for huge dice pools, sampled) probability distributions for the rolling settings,
// so Settings can preview them the way anydice does.
import type { CharacterSettings } from './types'

export interface Dist {
  /** value -> probability */
  p: Map<number, number>
  mean: number
  sd: number
  min: number
  max: number
  /** true when estimated from random samples rather than worked out exactly */
  sampled: boolean
}

export function finish(p: Map<number, number>, sampled: boolean): Dist {
  const keys = [...p.keys()].sort((a, b) => a - b)
  const sorted = new Map(keys.map((k) => [k, p.get(k)!]))
  let mean = 0
  for (const [v, q] of sorted) mean += v * q
  let varr = 0
  for (const [v, q] of sorted) varr += (v - mean) ** 2 * q
  return { p: sorted, mean, sd: Math.sqrt(varr), min: keys[0], max: keys[keys.length - 1], sampled }
}

/** One die of `n` sides, re-rolling results <= below up to maxRerolls times (0 = until higher). */
export function singleDie(n: number, below: number, maxRerolls: number): Map<number, number> {
  const b = Math.max(0, Math.min(below, n - 1))
  const p = new Map<number, number>()
  if (b === 0) { for (let v = 1; v <= n; v++) p.set(v, 1 / n); return p }
  if (maxRerolls === 0) { for (let v = b + 1; v <= n; v++) p.set(v, 1 / (n - b)); return p }
  const low = b / n
  // a high face can come up on any of the (maxRerolls + 1) rolls; a low face only sticks on the last
  let reach = 0
  for (let t = 0; t <= maxRerolls; t++) reach += low ** t
  for (let v = 1; v <= n; v++) p.set(v, v > b ? reach / n : low ** maxRerolls / n)
  return p
}

export function hpDist(st: CharacterSettings, hitDie: number): Dist {
  const die = singleDie(hitDie, st.hpRoll.rerollBelow, st.hpRoll.rerollMax)
  if (!st.hpRoll.avgFloor) return finish(die, false)
  const avg = Math.floor(hitDie / 2) + 1
  const p = new Map<number, number>()
  for (const [v, q] of die) { const k = Math.max(v, avg); p.set(k, (p.get(k) ?? 0) + q) }
  return finish(p, false)
}

const keep = (dice: number[], cfg: CharacterSettings['abilityRoll']) => {
  const s = [...dice].sort((a, b) => a - b)
  const low = Math.min(cfg.dropLowest, s.length - 1)
  const high = Math.min(cfg.dropHighest, s.length - 1 - low)
  return s.slice(low, s.length - high).reduce((a, b) => a + b, 0)
}

export function abilityDist(cfg: CharacterSettings['abilityRoll']): Dist {
  const die = singleDie(cfg.die, cfg.rerollBelow, cfg.rerollMax)
  const faces = [...die.entries()]
  const count = Math.max(1, cfg.count)
  const p = new Map<number, number>()
  if (faces.length ** count <= 300_000) {
    // walk every combination of faces
    const idx = new Array(count).fill(0)
    for (;;) {
      let q = 1
      const dice = idx.map((i) => { q *= faces[i][1]; return faces[i][0] })
      const t = keep(dice, cfg)
      p.set(t, (p.get(t) ?? 0) + q)
      let k = 0
      while (k < count && ++idx[k] === faces.length) idx[k++] = 0
      if (k === count) break
    }
    return finish(p, false)
  }
  // too many combinations: sample
  const N = 100_000
  const cum: [number, number][] = []
  let acc = 0
  for (const [v, q] of faces) { acc += q; cum.push([v, acc]) }
  const pick = () => { const r = Math.random() * acc; return cum.find(([, c]) => r <= c)![0] }
  for (let i = 0; i < N; i++) {
    const t = keep(Array.from({ length: count }, pick), cfg)
    p.set(t, (p.get(t) ?? 0) + 1 / N)
  }
  return finish(p, true)
}
