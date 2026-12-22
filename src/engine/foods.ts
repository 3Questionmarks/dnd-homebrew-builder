import { itemOf } from './compute'
import type { Character, Registry } from './types'

/** Food you carry: one entry per inventory stack with a food value. */
export function foodsOf(char: Character, reg: Registry) {
  return char.inventory.map((e) => ({ e, it: itemOf(reg, e) })).filter((x) => (x.it?.food ?? 0) > 0)
    .map(({ e, it }) => ({ uid: e.uid, name: it!.name, food: it!.food!, qty: e.qty, excluded: !!e.noAutoFood }))
}

/**
 * Auto pick: the combination of food (left-out items aside) whose total is closest to the need without falling short,
 * using as few items as possible. Short of food: everything that's allowed.
 */
export function autoPickFood(foods: { uid: string; food: number; qty: number; excluded?: boolean }[], need: number): Record<string, number> {
  const pool = foods.filter((f) => !f.excluded && f.food > 0)
  const total = pool.reduce((n, f) => n + f.food * f.qty, 0)
  if (total <= need) return Object.fromEntries(pool.map((f) => [f.uid, f.qty]))
  const cap = need + Math.max(...pool.map((f) => f.food))
  // best[s]: fewest items reaching exactly s, with the counts used
  let best: (null | { n: number; use: Record<string, number> })[] = Array(cap + 1).fill(null)
  best[0] = { n: 0, use: {} }
  for (const f of pool) {
    const next = best.slice()
    for (let s = 0; s <= cap; s++) {
      const b = best[s]
      if (!b) continue
      for (let k = 1; k <= f.qty; k++) {
        const t = s + k * f.food
        if (t > cap) break
        if (!next[t] || next[t]!.n > b.n + k) next[t] = { n: b.n + k, use: { ...b.use, [f.uid]: k } }
      }
    }
    best = next
  }
  for (let s = need; s <= cap; s++) if (best[s]) return best[s]!.use
  return Object.fromEntries(pool.map((f) => [f.uid, f.qty]))
}
