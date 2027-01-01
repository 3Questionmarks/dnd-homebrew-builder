import { die, karmaHelps } from './random'

/** One die as it was rolled: what it shows, and whether the roll counts it. */
export interface RolledDie { sides: number; value: number; /** its faces, when they aren't 1 to `sides` */ faces?: number[]; dropped?: boolean }

export interface RollResult {
  id: number
  label: string
  expr: string
  total: number
  detail: string
  /** natural d20 result when the roll was a single kept d20 */
  natural?: number
  time: number
  /** sent to the DM only, whoever the player sends rolls to (private death saves) */
  dmOnly?: boolean
  /** totals per damage type, when the formula names types ("2d6 + 3 slashing + 1d6 fire") */
  split?: { type: string; total: number }[]
  /** the dice rolled for it just now, to show them rolling. A reroll has only what was rolled again. */
  dice?: RolledDie[]
  /** a hit's damage: the formula before a critical hit changed it, and with a penalty, the two rolls it's made of */
  hit?: { expr: string; body?: RollResult; less?: RollResult }
}

export const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder']
const TYPE_RE = new RegExp(`\\b(${DAMAGE_TYPES.join('|')})\\b`, 'gi')

/**
 * A formula with damage types after its parts ("2d6 + 3 slashing + 1d6 fire") split into those parts:
 * [{expr: "2d6 + 3", type: "slashing"}, {expr: "1d6", type: "fire"}]. Null when it names no type.
 */
export function splitTyped(expr: string): { expr: string; type?: string }[] | null {
  const parts: { expr: string; type?: string }[] = []
  let last = 0
  const clean = (t: string) => t.trim().replace(/^\+\s*/, '').trim()
  for (const m of expr.matchAll(TYPE_RE)) {
    parts.push({ expr: clean(expr.slice(last, m.index)), type: m[1].toLowerCase() })
    last = m.index! + m[0].length
  }
  if (!parts.length) return null
  const rest = clean(expr.slice(last))
  if (rest) parts.push({ expr: rest })
  return parts
}
/** The formula without its damage type words, for working out averages and ranges. */
export const untyped = (expr: string) => expr.replace(TYPE_RE, ' ').replace(/\s+/g, ' ').trim()
/** Each die of a damage roll counted as at least `min`, or rolled again once at or below `reroll`, by its type: Elemental Adept's fire dice at least 2 */
export function withDieRules(expr: string, rule: (type?: string) => { min?: number; reroll?: number }, main?: string): string {
  const one = (e: string, type?: string) => {
    const r = rule(type ?? main)
    if ((!r.min || r.min < 2) && !r.reroll) return e
    if (e.includes('[')) return e
    return e.replace(/(?<![\d}])(\d*)d(\d+)(?![\d{])/g, (_, n, s) => {
      let d = `${n || 1}d${s}`
      if (r.reroll) d = `[reroll ${r.reroll} or below on ${d}]`
      if (r.min && r.min > 1) d = `[treat ${r.min - 1} or below as ${r.min} on ${d}]`
      return d
    })
  }
  const typed = splitTyped(expr)
  return typed ? joinTyped(typed.map((p) => ({ ...p, expr: one(p.expr, p.type) }))) : one(expr)
}
const joinTyped = (parts: { expr: string; type?: string }[]) => parts.map((p) => `${p.expr}${p.type ? ` ${p.type}` : ''}`).join(' + ')

/**
 * Damage formulas added into one, each keeping its own type: what a formula leaves untyped is `main` damage, so
 * "1d8+4" and "1d6 fire" on a slashing weapon make "1d8+4 slashing + 1d6 fire". With no known main type the untyped
 * parts go last, where no type word follows to claim them.
 */
export function addDamage(formulas: string[], main?: string): string {
  const type = main && DAMAGE_TYPES.includes(main.toLowerCase()) ? main.toLowerCase() : undefined
  const parts = formulas.filter((f) => f.trim()).flatMap((f) => splitTyped(f) ?? [{ expr: f.trim() }]).map((p) => ({ ...p, type: p.type ?? type }))
  return joinTyped([...parts.filter((p) => p.type), ...parts.filter((p) => !p.type)])
}

/** Damage totals with those of the same type added together. */
export function mergeSplit(split: { type: string; total: number }[]): { type: string; total: number }[] {
  const out: { type: string; total: number }[] = []
  for (const s of split) { const same = out.find((x) => x.type === s.type); if (same) same.total += s.total; else out.push({ ...s }) }
  return out
}

let nextId = 1
const rnd = die

/*
 * Dice expressions use AnyDice notation:
 *   d20 + 5 · 2d6 + 1d4 - 1 · 3 * (d6 + 2) · d{1,2,3,3} (custom faces) · d%
 *   [highest 1 of 2d20]  [lowest 1 of 2d20]  [middle 3 of 5d6]  [explode d6]
 * plus two functions in the same style (AnyDice needs a user function for these):
 *   [reroll 1 or below on 2d6]  [reroll 2 or below on 4d6 up to 3 times]   (0 times = until it isn't)
 *   [treat 2 or below as 3 on 2d6]
 * The older shorthand still works: 2d20kh1, 2d20kl1.
 */
interface Pool { dice: number[]; sides: number | number[]; shown: string; /** the die behind each number in `dice` */ from: RolledDie[] }

class DiceParser {
  i = 0
  natural: number[] = []
  rolled: RolledDie[] = []
  s: string
  constructor(s: string) { this.s = s }
  peek() { this.ws(); return this.s[this.i] }
  ws() { while (this.s[this.i] === ' ') this.i++ }
  eat(t: string) { this.ws(); if (this.s.startsWith(t, this.i)) { this.i += t.length; return true } return false }
  word(w: string) { this.ws(); const re = new RegExp(`^${w}\\b`, 'i'); const m = this.s.slice(this.i).match(re); if (m) { this.i += m[0].length; return true } return false }
  expect(t: string) { if (!this.eat(t)) throw new Error(`Expected "${t}" at ${this.i + 1}`) }
  num(): number | null { this.ws(); const m = this.s.slice(this.i).match(/^\d+/); if (!m) return null; this.i += m[0].length; return parseInt(m[0], 10) }

  // expr := term (+|- term)*
  expr(): { v: number; d: string } {
    let a = this.term()
    for (;;) {
      if (this.eat('+')) { const b = this.term(); a = { v: a.v + b.v, d: `${a.d} + ${b.d}` } }
      else if (this.eat('-')) { const b = this.term(); a = { v: a.v - b.v, d: `${a.d} - ${b.d}` } }
      else return a
    }
  }
  term(): { v: number; d: string } {
    let a = this.unary()
    for (;;) {
      if (this.eat('*')) { const b = this.unary(); a = { v: a.v * b.v, d: `${a.d} × ${b.d}` } }
      else if (this.eat('/')) { const b = this.unary(); a = { v: b.v === 0 ? 0 : Math.trunc(a.v / b.v), d: `${a.d} / ${b.d}` } }
      else return a
    }
  }
  unary(): { v: number; d: string } {
    if (this.eat('-')) { const a = this.unary(); return { v: -a.v, d: `-${a.d}` } }
    return this.atom()
  }
  atom(): { v: number; d: string } {
    if (this.eat('(')) { const a = this.expr(); this.expect(')'); return { v: a.v, d: `(${a.d})` } }
    const p = this.tryPool()
    if (p) { const v = p.dice.reduce((x, y) => x + y, 0); return { v, d: p.shown } }
    const n = this.num()
    if (n === null) throw new Error(`Unexpected "${this.s.slice(this.i, this.i + 6) || 'end'}"`)
    return { v: n, d: String(n) }
  }
  /** a pool of dice: NdX, dX, d{…}, d%, or a [function …] */
  tryPool(): Pool | null {
    const start = this.i
    if (this.eat('[')) return this.func()
    const n = this.num()
    if (!this.eat('d')) { this.i = start; return null }
    const count = n ?? 1
    let faces: number[] | null = null, sides = 0
    if (this.eat('{')) {
      faces = []
      do { const f = this.num(); if (f === null) throw new Error('Expected a number in {…}'); faces.push(f) } while (this.eat(','))
      this.expect('}')
    } else if (this.eat('%')) sides = 100
    else { const x = this.num(); if (x === null) throw new Error('Expected dice sides'); sides = x }
    const label = `${count}d${faces ? `{${faces.join(',')}}` : sides}`
    // old shorthand: 2d20kh1 / 2d20kl1
    const k = this.s.slice(this.i).match(/^(kh|kl)(\d+)/i)
    const dice = Array.from({ length: Math.min(count, 200) }, () => (faces ? faces[rnd(faces.length) - 1] : rnd(sides)))
    const from = dice.map((value): RolledDie => (faces ? { sides: faces.length, value, faces } : { sides, value }))
    this.rolled.push(...from)
    if (k) {
      this.i += k[0].length
      const keep = parseInt(k[2], 10)
      const order = dice.map((_, i) => i).sort((a, b) => (k[1].toLowerCase() === 'kh' ? dice[b] - dice[a] : dice[a] - dice[b]))
      const sorted = order.slice(0, keep).map((i) => dice[i])
      for (const i of order.slice(keep)) from[i].dropped = true
      if (sides === 20 && keep === 1) this.natural.push(sorted[0])
      return { dice: sorted, from: order.slice(0, keep).map((i) => from[i]), sides, shown: `${label}${k[0]}[${dice.join(', ')} → ${sorted.join(', ')}]` }
    }
    if (sides === 20 && count === 1) this.natural.push(dice[0])
    return { dice, from, sides: faces ?? sides, shown: `${label}[${dice.join(', ')}]` }
  }
  /** after "[": highest / lowest / middle / explode / reroll / treat */
  func(): Pool {
    const kept = (pick: 'highest' | 'lowest' | 'middle') => {
      const k = this.num() ?? 1
      this.word('of')
      const inner = this.pool()
      this.expect(']')
      const sorted = inner.dice.map((_, i) => i).sort((a, b) => inner.dice[b] - inner.dice[a])
      let stay: number[]
      if (pick === 'highest') stay = sorted.slice(0, k)
      else if (pick === 'lowest') stay = sorted.slice(-k)
      else { const drop = Math.max(0, sorted.length - k); stay = sorted.slice(Math.floor(drop / 2), Math.floor(drop / 2) + k) }
      for (const i of sorted) if (!stay.includes(i)) inner.from[i].dropped = true
      const keep = stay.map((i) => inner.dice[i])
      if (inner.sides === 20 && k === 1) this.natural.push(keep[0])
      return { dice: keep, from: stay.map((i) => inner.from[i]), sides: inner.sides, shown: `[${pick} ${k} of ${inner.shown} → ${keep.join(', ')}]` }
    }
    if (this.word('highest')) return kept('highest')
    if (this.word('lowest')) return kept('lowest')
    if (this.word('middle')) return kept('middle')
    if (this.word('explode')) {
      const inner = this.pool(); this.expect(']')
      const max = typeof inner.sides === 'number' ? inner.sides : Math.max(...inner.sides)
      const out: number[] = [], extra: string[] = []
      for (const d0 of inner.dice) {
        let d = d0, total = d0, depth = 0
        while (d === max && depth < 2 && typeof inner.sides === 'number') { d = rnd(inner.sides); total += d; extra.push(String(d)); this.rolled.push({ sides: inner.sides, value: d }); depth++ }
        out.push(total)
      }
      return { dice: out, from: inner.from, sides: inner.sides, shown: `[explode ${inner.shown}${extra.length ? ` +${extra.join(', +')}` : ''} → ${out.join(', ')}]` }
    }
    if (this.word('reroll')) {
      const below = this.num() ?? 1
      this.word('or'); this.word('below'); this.word('on')
      const inner = this.pool()
      let times = 1
      if (this.word('up')) { this.word('to'); times = this.num() ?? 1; this.word('times') || this.word('time') }
      this.expect(']')
      const limit = times === 0 ? 100 : times
      const notes: string[] = []
      const out = inner.dice.map((d0, i) => {
        let d = d0, n = 0
        const seq = [d0]
        while (d <= below && n < limit) { d = typeof inner.sides === 'number' ? rnd(inner.sides) : inner.sides[rnd(inner.sides.length) - 1]; seq.push(d); n++ }
        if (seq.length > 1) { notes.push(seq.join('→')); inner.from[i].value = d }
        return d
      })
      if (inner.sides === 20 && out.length === 1) { this.natural.pop(); this.natural.push(out[0]) }
      return { dice: out, from: inner.from, sides: inner.sides, shown: `[reroll ≤${below}${times === 1 ? '' : ` ×${times || '∞'}`} on ${inner.shown}${notes.length ? ` (${notes.join(', ')})` : ''} → ${out.join(', ')}]` }
    }
    if (this.word('treat')) {
      const below = this.num() ?? 1
      this.word('or'); this.word('below'); this.word('as')
      const as = this.num() ?? below + 1
      this.word('on')
      const inner = this.pool(); this.expect(']')
      const out = inner.dice.map((d) => (d <= below ? as : d))
      // Reliable Talent's 10 is the d20's own roll
      if (inner.sides === 20 && out.length === 1 && this.natural.length) { this.natural.pop(); this.natural.push(out[0]) }
      return { dice: out, from: inner.from, sides: inner.sides, shown: `[treat ≤${below} as ${as} on ${inner.shown} → ${out.join(', ')}]` }
    }
    throw new Error(`Unknown function "[${this.s.slice(this.i, this.i + 10)}"`)
  }
  pool(): Pool {
    const p = this.tryPool()
    if (!p) throw new Error('Expected dice, e.g. 2d20')
    return p
  }
}

/** Parse and roll an AnyDice-style expression. Throws on a syntax error. */
export function rollStrict(expr: string, label = ''): RollResult {
  const typed = splitTyped(expr)
  if (typed) {
    if (typed.some((p) => !p.expr)) throw new Error('A damage type needs dice before it')
    const rs = typed.map((p) => rollStrict(p.expr))
    const split = mergeSplit(rs.map((r, i) => ({ type: typed[i].type ?? 'other', total: r.total })))
    return { id: nextId++, label, expr: expr.trim(), total: rs.reduce((a, r) => a + r.total, 0), detail: rs.map((r, i) => `${r.detail}${typed[i].type ? ` ${typed[i].type}` : ''}`).join(' + '), split, dice: rs.flatMap((r) => r.dice ?? []), time: Date.now() }
  }
  const before = karmaHelps()
  const p = new DiceParser(expr.trim())
  const r = p.expr()
  p.ws()
  if (p.i < expr.trim().length) throw new Error(`Unexpected "${expr.trim().slice(p.i, p.i + 8)}"`)
  return { id: nextId++, label, expr: expr.trim(), total: r.v, detail: karmaHelps() > before ? `${r.d} · karmic dice` : r.d, natural: p.natural.length === 1 ? p.natural[0] : undefined, dice: p.rolled, time: Date.now() }
}

/** Roll, never throwing: a bad expression gives total 0 and the error as its detail. */
export function roll(expr: string, label = ''): RollResult {
  try { return rollStrict(expr, label) } catch (e) {
    return { id: nextId++, label, expr, total: 0, detail: `Can't read "${expr}": ${(e as Error).message}`, time: Date.now() }
  }
}

export type RollMode = 'normal' | 'advantage' | 'disadvantage'

/** A D20 Test in AnyDice notation: "d20 + 5", "[highest 1 of 2d20] + 5", "[lowest 1 of 2d20] - 1" */
/** `min`: the d20 counts as at least this. `reroll`: a d20 at or below it is rolled again once. */
export function d20(mod: number, mode: RollMode, o: { min?: number; reroll?: number } = {}) {
  const n = mode === 'normal' ? '1d20' : '2d20', pool = o.reroll ? `[reroll ${o.reroll} or below on ${n}]` : n
  let die = mode === 'advantage' ? `[highest 1 of ${pool}]` : mode === 'disadvantage' ? `[lowest 1 of ${pool}]` : o.reroll ? pool : 'd20'
  if (o.min && o.min > 1) die = `[treat ${o.min - 1} or below as ${o.min} on ${die}]`
  return mod === 0 ? die : `${die} ${mod > 0 ? '+' : '-'} ${Math.abs(mod)}`
}

export const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`)

export type CritRule = 'normal' | 'floor' | 'crunchy' | 'crunchyAvg'

/** From the rule options: critRule (normal | crunchy) + critFloorOn / critFloor / critCrunchy. Old saves may hold 'floor' or 'crunchyAvg'. */
export function critRuleOf(opts: Record<string, unknown>): { rule: CritRule; floor: number | null } {
  const floor = typeof opts.critFloor === 'number' ? opts.critFloor : null
  const r = opts.critRule
  if (r === 'floor' || (r === 'normal' && opts.critFloorOn)) return { rule: 'floor', floor }
  if (r === 'crunchyAvg' || (r === 'crunchy' && opts.critCrunchy === 'average')) return { rule: 'crunchyAvg', floor }
  if (r === 'crunchy') return { rule: 'crunchy', floor }
  return { rule: 'normal', floor }
}

/**
 * Critical hit damage under the chosen rule (Build → Rules → Combat):
 *  normal: roll the damage dice twice · floor: as normal, but the extra dice add at least `floorPerDie` each
 *  (default the die's average) · crunchy: roll once and add the dice's maximum · crunchyAvg: roll once and add their average.
 * Averages round down.
 */
export function critRoll(expr: string, label: string, rule: CritRule = 'normal', floorPerDie: number | null = null): RollResult {
  const typed = splitTyped(expr)
  if (typed) {
    const rs = typed.map((p) => critRoll(p.expr, '', rule, floorPerDie))
    const split = mergeSplit(rs.map((r, i) => ({ type: typed[i].type ?? 'other', total: r.total })))
    return { id: nextId++, label, expr: `${expr.trim()} (crit)`, total: rs.reduce((a, r) => a + r.total, 0), detail: rs.map((r, i) => `${r.detail}${typed[i].type ? ` ${typed[i].type}` : ''}`).join(' + '), split, dice: rs.flatMap((r) => r.dice ?? []), time: Date.now() }
  }
  if (rule === 'normal') return roll(critDice(expr), label)
  const base = roll(expr, label)
  let extra = 0
  const more: RolledDie[] = []
  const notes: string[] = []
  for (const m of expr.replace(/\s+/g, '').matchAll(/([+-]?)(\d*)d(\d+)/g)) {
    const sign = m[1] === '-' ? -1 : 1
    const n = parseInt(m[2] || '1', 10), sides = parseInt(m[3], 10)
    const avg = Math.floor((n * (sides + 1)) / 2)
    if (rule === 'crunchy') { extra += sign * n * sides; notes.push(`${n}d${sides} max ${n * sides}`) }
    else if (rule === 'crunchyAvg') { extra += sign * avg; notes.push(`${n}d${sides} avg ${avg}`) }
    else {
      const dice = Array.from({ length: Math.min(n, 100) }, () => rnd(sides))
      more.push(...dice.map((value) => ({ sides, value })))
      const rolled = dice.reduce((a, b) => a + b, 0)
      const floor = floorPerDie == null ? avg : Math.floor(n * floorPerDie)
      const used = Math.max(rolled, floor)
      extra += sign * used
      notes.push(`${n}d${sides}[${dice.join(', ')}]${used > rolled ? ` → floor ${floor}` : ''}`)
    }
  }
  return { ...base, dice: [...(base.dice ?? []), ...more], expr: `${base.expr} (crit)`, total: base.total + extra, detail: `${base.detail} + crit ${notes.join(' + ')}` }
}

/** Double the dice on a crit: "1d8+3" -> "2d8+3" */
export function critDice(expr: string) {
  // dice taken off aren't the attack's damage
  return expr.replace(/(?<!-\s*\d*)(\d*)d(\d+)/g, (_, n, s) => `${(parseInt(n || '1', 10)) * 2}d${s}`)
}

/**
 * A crit as a formula the roll panel can show: normal doubles the dice ("2d6 + 3" -> "4d6 + 3"), crunchy adds the
 * dice's maximum, crunchy (average) their average. The floor rule can't be written as a formula: null (use critRoll).
 */
export function critExpr(expr: string, rule: CritRule): string | null {
  if (rule === 'normal') return critDice(expr)
  if (rule === 'floor') return null
  const typed = splitTyped(expr)
  if (typed) return joinTyped(typed.map((p) => ({ ...p, expr: critExpr(p.expr, rule) ?? p.expr })))
  let extra = 0
  for (const m of expr.replace(/\s+/g, '').matchAll(/([+-]?)(\d*)d(\d+)/g)) {
    if (m[1] === '-') continue
    const n = parseInt(m[2] || '1', 10), sides = parseInt(m[3], 10)
    extra += (rule === 'crunchy' ? n * sides : Math.floor((n * (sides + 1)) / 2))
  }
  return extra ? `${expr} + ${extra}` : expr
}

/**
 * A readable name for a formula, used when a roll has no label:
 *   [highest 1 of 2d20] + 5  -> "d20 with Advantage + 5"
 *   [highest 3 of 4d6]       -> "4d6, keep highest 3"
 *   [reroll 2 or below on 2d6 up to 1 times] -> "2d6 (reroll 2 or lower once)"
 */
export function describeExpr(expr: string): string {
  let s = expr.trim().replace(/\s+/g, ' ')
  const times = (t?: string) => (!t || t === '1' ? ' once' : t === '0' ? ' every time' : t === '1' ? ' once' : ` up to ${t} times`)
  const rules: [RegExp, (...m: string[]) => string][] = [
    [/\[highest 1 of 2(d[^\][\s]+)( \([^)]*\))?\]/, (_, d, x) => `${d} with Advantage${x ?? ''}`],
    [/\[lowest 1 of 2(d[^\][\s]+)( \([^)]*\))?\]/, (_, d, x) => `${d} with Disadvantage${x ?? ''}`],
    [/\[highest (\d+) of ([^\][]+)\]/, (_, k, p) => `${p}, keep highest ${k}`],
    [/\[lowest (\d+) of ([^\][]+)\]/, (_, k, p) => `${p}, keep lowest ${k}`],
    [/\[middle (\d+) of ([^\][]+)\]/, (_, k, p) => `${p}, keep middle ${k}`],
    [/\[explode ([^\][]+)\]/, (_, p) => `${p}, exploding`],
    [/\[reroll (\d+) or below on ([^\][]+?)(?: up to (\d+) times)?\]/, (_, x, p, t) => `${p} (reroll ${x === '1' ? '1s' : `${x} or lower`}${times(t)})`],
    [/\[treat (\d+) or below as (\d+) on ([^\][]+)\]/, (_, x, y, p) => `${p} (${x === '1' ? '1s' : `${x} or lower`} count as ${y})`],
  ]
  // innermost brackets first, until none are left
  for (let guard = 0; guard < 20 && /\[/.test(s); guard++) {
    let changed = false
    for (const [re, f] of rules) {
      const m = s.match(re)
      if (m) { s = s.replace(re, f(...m)); changed = true; break }
    }
    if (!changed) break
  }
  return s.replace(/\bd%/g, 'd100').replace(/(^|[^\d])1d(\d)/g, '$1d$2')
}

/**
 * Reroll a D20 Test's d20 and keep the new result. With Advantage or Disadvantage that's one die of the two: the
 * lower, which is never the worse choice.
 */
export function rerollD20(r: RollResult): RollResult | null {
  const label = r.label.endsWith('(reroll)') ? r.label : `${r.label} (reroll)`
  const pair = r.detail.match(/\[(highest|lowest) 1 of 2d20\[(\d+), (\d+)\] → (\d+)\]/)
  if (!pair) {
    const i = diceOf(r).findIndex((d) => d.sides === 20), out = i < 0 ? null : rerollDie(r, i)
    return out && { ...out, label, natural: out.total - r.total + diceOf(r)[i].value }
  }
  const a = +pair[2], b = +pair[3], low = Math.min(a, b), high = Math.max(a, b), rolled = rollStrict('1d20'), nv = rolled.total
  const kept = pair[1] === 'highest' ? Math.max(high, nv) : Math.min(high, nv)
  const dice = a <= b ? [nv, b] : [a, nv]
  return { ...r, id: nextId++, time: Date.now(), label, natural: kept, dice: rolled.dice, total: r.total + kept - +pair[4],
    detail: `${r.detail.replace(pair[0], () => `[${pair[1]} 1 of 2d20[${dice.join(', ')}] → ${kept}]`)} · rerolled a d20: ${low} → ${nv}` }
}

/** A D20 Test with its d20 turned into another number, without rolling. */
export function setD20(r: RollResult, n: number, by: string): RollResult | null {
  if (r.natural === undefined) return null
  const label = `${r.label} (${by})`, pair = r.detail.match(/\[(highest|lowest) 1 of 2d20\[(\d+), (\d+)\] → (\d+)\]/)
  if (!pair && !diceOf(r).some((d) => d.sides === 20)) return null
  return { ...r, id: nextId++, time: Date.now(), label, natural: n, dice: undefined, total: r.total + n - r.natural, detail: `${r.detail} · the d20 becomes ${n}` }
}

/** The single dice in a roll's detail (not kept/dropped groups like 2d20kh1), in order: for rerolling one die. */
export function diceOf(r: RollResult): { sides: number; value: number; type?: string }[] {
  const out: { sides: number; value: number; type?: string }[] = []
  const re = /(\d*)d(\d+)\[([^\]]*)\]/g
  const groups = [...r.detail.matchAll(re)]
  groups.forEach((m) => {
    if (m[3].includes('→')) return
    // a type covers every die before it, back to the previous type
    const type = r.detail.slice(m.index! + m[0].length).match(new RegExp(TYPE_RE.source, 'i'))?.[1].toLowerCase()
    for (const v of m[3].split(',')) { const n = parseInt(v, 10); if (!isNaN(n)) out.push({ sides: +m[2], value: n, type }) }
  })
  return out
}

// ---------- a hit's damage ----------

const PENALTY = /\s*(?:\+\s*-|-)\s*(\d*d\d+)/g
/** What a hit deals after dice are taken off it, 1 at the least. What the first type doesn't have comes off the next. */
function lessen(body: RollResult, less: RollResult, expr: string): RollResult {
  let due = less.total
  const split = body.split?.map((s) => { const off = Math.min(Math.max(0, s.total), due); due -= off; return { ...s, total: s.total - off } }), left = body.total - less.total, total = Math.max(1, left)
  if (split && left < 1) split[0].total = 1
  return { ...body, expr: `${body.expr} - ${less.expr}`, total, split, natural: undefined, detail: `${body.detail} - ${less.detail}${left < 1 ? ' · at least 1' : ''}`, dice: [...(body.dice ?? []), ...(less.dice ?? [])], hit: { expr, body, less } }
}
/** Damage of a hit: more on a critical one by the rule for those, and never less than 1 when dice are taken off it (Reduce). */
export function rollHit(expr: string, label: string, crit?: { rule: CritRule; floor: number | null } | false): RollResult {
  const off = [...expr.matchAll(PENALTY)].map((m) => m[1]), rest = off.length ? expr.replace(PENALTY, '').trim() : expr, whole = off.length && rest ? rest : expr
  const ex = crit ? critExpr(whole, crit.rule) : whole, body = ex === null ? critRoll(whole, `${label} (Crit)`, crit ? crit.rule : 'normal', crit ? crit.floor : null) : roll(ex, crit ? `${label} (Crit)` : label)
  return whole === expr ? { ...body, hit: { expr } } : lessen(body, roll(off.join(' + ')), expr)
}

/** What a roll's name ends with when a save halves it. Kept in the name so that everyone it's sent to sees the half too. */
export const FOR_HALF = 'for half'
/** The damage on a successful save, for a roll whose name says a save halves it. */
export const halfOf = (label: string, total: number) => (/save for half\b|half damage on a success/.test(label) ? Math.floor(total / 2) : undefined)

/** Reroll die number `n` (see diceOf) and keep the new result. */
export function rerollDie(r: RollResult, n: number): RollResult | null {
  if (r.hit?.body && r.hit.less) {
    const { body, less, expr } = r.hit, k = diceOf(body).length, a = n < k ? rerollDie(body, n) : body, b = n < k ? less : rerollDie(less, n - k)
    if (!a || !b) return null
    const out = lessen(a, b, expr)
    return { ...out, id: Date.now() + n, time: Date.now(), dice: (n < k ? a : b).dice, label: r.label.endsWith('(reroll)') ? r.label : `${r.label} (reroll)` }
  }
  const dice = diceOf(r), d = dice[n]
  if (!d) return null
  const rolled = rollStrict(`1d${d.sides}`), nv = rolled.total
  // rewrite that die's value in the detail
  let k = -1, done = false
  const detail = r.detail.replace(/(\d*d\d+)\[([^\]]*)\]/g, (all, g, vals: string) => {
    if (done || vals.includes('→')) return all
    const parts = vals.split(',').map((x) => x.trim())
    for (let i = 0; i < parts.length; i++) if (++k === n) { parts[i] = String(nv); done = true }
    return `${g}[${parts.join(', ')}]`
  })
  const diff = nv - d.value
  const split = r.split?.map((s) => (s.type === (d.type ?? 'other') ? { ...s, total: s.total + diff } : s))
  return { ...r, id: Date.now() + n, time: Date.now(), total: r.total + diff, detail: `${detail} · rerolled a d${d.sides}: ${d.value} → ${nv}`, split, dice: rolled.dice, natural: undefined, label: r.label.endsWith('(reroll)') ? r.label : `${r.label} (reroll)` }
}

/** What's typed to add to a roll ("+1d4", "2", "1d4 - 1"): its flat part, and its dice as more of a formula (" + 1d4"). */
export function bonusOf(text: string): { flat: number; dice: string } {
  let flat = 0, dice = ''
  for (const m of text.replace(/\s+/g, '').matchAll(/([+-]?)(\d*d\d+|\d+)/gi)) {
    const minus = m[1] === '-', t = m[2].toLowerCase()
    if (t.includes('d')) dice += ` ${minus ? '-' : '+'} ${t.startsWith('d') ? `1${t}` : t}`
    else flat += (minus ? -1 : 1) * +t
  }
  return { flat, dice }
}
/** Only what can be added to a roll: numbers, dice, + and −. */
export const bonusInput = (s: string) => s.replace(/[^-+\ddD ]/g, '')
