// The exact probability distribution of an AnyDice-style formula (the same notation dice.ts rolls),
// for the roll panel's stats. Falls back to sampling only when a pool is too big to work out exactly.
import { finish, type Dist } from './distribution'
import { rollStrict, untyped } from './dice'

type P = Map<number, number>
/** iid: n dice that each follow `die`; sum: only the total is known */
type Pool = { kind: 'iid'; die: P; n: number } | { kind: 'sum'; dist: P }

class Unsupported extends Error {}

const add = (m: P, v: number, q: number) => m.set(v, (m.get(v) ?? 0) + q)
function combine(a: P, b: P, f: (x: number, y: number) => number): P {
  const out: P = new Map()
  for (const [x, p] of a) for (const [y, q] of b) add(out, f(x, y), p * q)
  return out
}
function sumOf(pool: Pool): P {
  if (pool.kind === 'sum') return pool.dist
  let acc: P = new Map([[0, 1]])
  for (let i = 0; i < pool.n; i++) acc = combine(acc, pool.die, (x, y) => x + y)
  return acc
}
const uniform = (faces: number[]): P => { const m: P = new Map(); for (const f of faces) add(m, f, 1 / faces.length); return m }
const iid = (pool: Pool) => { if (pool.kind !== 'iid') throw new Unsupported(); return pool }

/** Sum of the kept dice of n iid dice, by walking every multiset of results. */
function keep(pool: Pool, k: number, pick: 'highest' | 'lowest' | 'middle'): P {
  const { die, n } = iid(pool)
  const faces = [...die.keys()].sort((a, b) => b - a)
  // number of multisets: C(n + F - 1, n)
  let combos = 1
  for (let i = 1; i <= n; i++) { combos = (combos * (faces.length - 1 + i)) / i; if (combos > 400_000) throw new Unsupported() }
  const fact = [1]; for (let i = 1; i <= n; i++) fact[i] = fact[i - 1] * i
  const out: P = new Map()
  const counts = new Array(faces.length).fill(0)
  const walk = (fi: number, left: number) => {
    if (fi === faces.length - 1) {
      counts[fi] = left
      let prob = fact[n]
      const values: number[] = []
      for (let i = 0; i < faces.length; i++) {
        const c = counts[i]
        if (!c) continue
        prob *= die.get(faces[i])! ** c / fact[c]
        for (let j = 0; j < c; j++) values.push(faces[i])
      }
      // values are highest first
      let kept: number[]
      if (pick === 'highest') kept = values.slice(0, k)
      else if (pick === 'lowest') kept = values.slice(-k)
      else { const drop = Math.max(0, values.length - k); kept = values.slice(Math.floor(drop / 2), Math.floor(drop / 2) + k) }
      add(out, kept.reduce((a, b) => a + b, 0), prob)
      return
    }
    for (let c = left; c >= 0; c--) { counts[fi] = c; walk(fi + 1, left - c) }
  }
  walk(0, n)
  return out
}

class DistParser {
  i = 0
  s: string
  constructor(s: string) { this.s = s }
  ws() { while (this.s[this.i] === ' ') this.i++ }
  eat(t: string) { this.ws(); if (this.s.startsWith(t, this.i)) { this.i += t.length; return true } return false }
  word(w: string) { this.ws(); const m = this.s.slice(this.i).match(new RegExp(`^${w}\\b`, 'i')); if (m) { this.i += m[0].length; return true } return false }
  expect(t: string) { if (!this.eat(t)) throw new Error(`Expected "${t}"`) }
  num(): number | null { this.ws(); const m = this.s.slice(this.i).match(/^\d+/); if (!m) return null; this.i += m[0].length; return parseInt(m[0], 10) }

  expr(): P {
    let a = this.term()
    for (;;) {
      if (this.eat('+')) a = combine(a, this.term(), (x, y) => x + y)
      else if (this.eat('-')) a = combine(a, this.term(), (x, y) => x - y)
      else return a
    }
  }
  term(): P {
    let a = this.unary()
    for (;;) {
      if (this.eat('*')) a = combine(a, this.unary(), (x, y) => x * y)
      else if (this.eat('/')) a = combine(a, this.unary(), (x, y) => (y === 0 ? 0 : Math.trunc(x / y)))
      else return a
    }
  }
  unary(): P {
    if (this.eat('-')) return combine(new Map([[0, 1]]), this.unary(), (_, y) => -y)
    return this.atom()
  }
  atom(): P {
    if (this.eat('(')) { const a = this.expr(); this.expect(')'); return a }
    const p = this.tryPool()
    if (p) return sumOf(p)
    const n = this.num()
    if (n === null) throw new Error('Unexpected input')
    return new Map([[n, 1]])
  }
  tryPool(): Pool | null {
    const start = this.i
    if (this.eat('[')) return this.func()
    const n = this.num()
    if (!this.eat('d')) { this.i = start; return null }
    const count = Math.min(n ?? 1, 200)
    let die: P
    if (this.eat('{')) {
      const faces: number[] = []
      do { const f = this.num(); if (f === null) throw new Error('face'); faces.push(f) } while (this.eat(','))
      this.expect('}')
      die = uniform(faces)
    } else if (this.eat('%')) die = uniform(Array.from({ length: 100 }, (_, i) => i + 1))
    else { const x = this.num() ?? 0; die = uniform(Array.from({ length: x }, (_, i) => i + 1)) }
    const pool: Pool = { kind: 'iid', die, n: count }
    const k = this.s.slice(this.i).match(/^(kh|kl)(\d+)/i)
    if (k) { this.i += k[0].length; return { kind: 'sum', dist: keep(pool, parseInt(k[2], 10), k[1].toLowerCase() === 'kh' ? 'highest' : 'lowest') } }
    return pool
  }
  func(): Pool {
    for (const pick of ['highest', 'lowest', 'middle'] as const) {
      if (this.word(pick)) {
        const k = this.num() ?? 1
        this.word('of')
        const inner = this.pool(); this.expect(']')
        return { kind: 'sum', dist: keep(inner, k, pick) }
      }
    }
    if (this.word('explode')) {
      const inner = iid(this.pool()); this.expect(']')
      const max = Math.max(...inner.die.keys())
      // same as rolling: a maximum explodes, at most twice per die
      const explode = (depth: number): P => {
        const out: P = new Map()
        for (const [v, q] of inner.die) {
          if (v === max && depth < 2) for (const [w, r] of explode(depth + 1)) add(out, v + w, q * r)
          else add(out, v, q)
        }
        return out
      }
      return { kind: 'iid', die: explode(0), n: inner.n }
    }
    if (this.word('reroll')) {
      const below = this.num() ?? 1
      this.word('or'); this.word('below'); this.word('on')
      const inner = iid(this.pool())
      let times = 1
      if (this.word('up')) { this.word('to'); times = this.num() ?? 1; this.word('times') || this.word('time') }
      this.expect(']')
      let low = 0
      for (const [v, q] of inner.die) if (v <= below) low += q
      const die: P = new Map()
      if (low >= 1) return inner
      if (times === 0) { for (const [v, q] of inner.die) if (v > below) die.set(v, q / (1 - low)) }
      else {
        let geo = 0
        for (let j = 0; j <= times; j++) geo += low ** j
        for (const [v, q] of inner.die) die.set(v, v > below ? q * geo : q * low ** times)
      }
      return { kind: 'iid', die, n: inner.n }
    }
    if (this.word('treat')) {
      const below = this.num() ?? 1
      this.word('or'); this.word('below'); this.word('as')
      const as = this.num() ?? below + 1
      this.word('on')
      const inner = iid(this.pool()); this.expect(']')
      const die: P = new Map()
      for (const [v, q] of inner.die) add(die, v <= below ? as : v, q)
      return { kind: 'iid', die, n: inner.n }
    }
    throw new Error('Unknown function')
  }
  pool(): Pool { const p = this.tryPool(); if (!p) throw new Error('Expected dice'); return p }
}

/** Distribution of a formula; null if it can't be read. */
export function exprDist(expr: string): Dist | null {
  const e = untyped(expr)
  if (!e) return null
  try { rollStrict(e) } catch { return null }
  try {
    const p = new DistParser(e)
    const d = p.expr()
    return finish(d, false)
  } catch (err) {
    if (!(err instanceof Unsupported)) return null
    // too big (or a function on already-kept dice): estimate from rolls
    const N = 40_000
    const m: P = new Map()
    for (let i = 0; i < N; i++) add(m, rollStrict(e).total, 1 / N)
    return finish(m, true)
  }
}
