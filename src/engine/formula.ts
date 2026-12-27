// Tiny safe expression language used by every content file.
// Supports: numbers, identifiers (dots allowed, e.g. score.str, skill.perception),
// + - * / %, comparisons (== != < <= > >=), && || !, ternary (a ? b : c),
// and functions: floor ceil round min max abs.

/** The parts of {formula}, {formula|book words} or {formula|book words|how it reads with the number, # = the value}. */
export function splitFormula(inner: string) {
  const [f, label, tpl] = inner.split(/(?<!\|)\|(?!\|)/)
  return { f: f.trim(), label: label?.trim(), tpl: tpl?.trim() }
}
/** The number in its words: "# times" is "3 times", or "once". */
export const worded = (v: number, tpl?: string) => (tpl ? (v === 1 ? tpl.replace(/# times\b/g, 'once') : tpl).replace(/#/g, String(v)) : String(v))

export type Vars = (name: string) => number | undefined

type Tok = { t: 'num'; v: number } | { t: 'id'; v: string } | { t: 'op'; v: string }

const OPS = ['&&', '||', '==', '!=', '<=', '>=', '+', '-', '*', '/', '%', '<', '>', '!', '(', ')', ',', '?', ':']

function tokenize(src: string): Tok[] {
  const out: Tok[] = []
  let i = 0
  while (i < src.length) {
    const c = src[i]
    if (/\s/.test(c)) { i++; continue }
    if (/[0-9.]/.test(c)) {
      let j = i
      while (j < src.length && /[0-9.]/.test(src[j])) j++
      out.push({ t: 'num', v: parseFloat(src.slice(i, j)) })
      i = j
      continue
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i
      while (j < src.length && /[A-Za-z0-9_.]/.test(src[j])) j++
      out.push({ t: 'id', v: src.slice(i, j) })
      i = j
      continue
    }
    const op = OPS.find((o) => src.startsWith(o, i))
    if (!op) throw new Error(`Unexpected character '${c}' in "${src}"`)
    out.push({ t: 'op', v: op })
    i += op.length
  }
  return out
}

const FUNCS: Record<string, (...a: number[]) => number> = {
  floor: Math.floor, ceil: Math.ceil, round: Math.round, abs: Math.abs,
  min: (...a) => Math.min(...a), max: (...a) => Math.max(...a),
}

const BIN: Record<string, [number, (a: number, b: number) => number]> = {
  '||': [1, (a, b) => (a || b ? 1 : 0)],
  '&&': [2, (a, b) => (a && b ? 1 : 0)],
  '==': [3, (a, b) => (a === b ? 1 : 0)], '!=': [3, (a, b) => (a !== b ? 1 : 0)],
  '<': [4, (a, b) => (a < b ? 1 : 0)], '<=': [4, (a, b) => (a <= b ? 1 : 0)],
  '>': [4, (a, b) => (a > b ? 1 : 0)], '>=': [4, (a, b) => (a >= b ? 1 : 0)],
  '+': [5, (a, b) => a + b], '-': [5, (a, b) => a - b],
  '*': [6, (a, b) => a * b], '/': [6, (a, b) => a / b], '%': [6, (a, b) => a % b],
}

export type Node =
  | { k: 'num'; v: number }
  | { k: 'var'; v: string }
  | { k: 'un'; op: string; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'tern'; c: Node; a: Node; b: Node }
  | { k: 'call'; f: string; args: Node[] }

function parse(src: string): Node {
  const toks = tokenize(src)
  let p = 0
  const peek = () => toks[p]
  const isOp = (v: string) => peek()?.t === 'op' && peek().v === v
  const expect = (v: string) => {
    if (!isOp(v)) throw new Error(`Expected '${v}' in "${src}"`)
    p++
  }
  function primary(): Node {
    const t = toks[p++]
    if (!t) throw new Error(`Unexpected end of "${src}"`)
    if (t.t === 'num') return { k: 'num', v: t.v }
    if (t.t === 'id') {
      if (isOp('(')) {
        p++
        const args: Node[] = []
        if (!isOp(')')) {
          do { args.push(expr()) } while (isOp(',') && ++p)
        }
        expect(')')
        if (!FUNCS[t.v]) throw new Error(`Unknown function '${t.v}'`)
        return { k: 'call', f: t.v, args }
      }
      return { k: 'var', v: t.v }
    }
    if (t.v === '(') { const e = expr(); expect(')'); return e }
    if (t.v === '-' || t.v === '!' || t.v === '+') return { k: 'un', op: t.v, a: primary() }
    throw new Error(`Unexpected '${t.v}' in "${src}"`)
  }
  function binary(minPrec: number): Node {
    let left = primary()
    for (;;) {
      const t = peek()
      if (!t || t.t !== 'op' || !BIN[t.v] || BIN[t.v][0] < minPrec) return left
      p++
      const right = binary(BIN[t.v][0] + 1)
      left = { k: 'bin', op: t.v, a: left, b: right }
    }
  }
  function expr(): Node {
    const c = binary(1)
    if (isOp('?')) {
      p++
      const a = expr()
      expect(':')
      const b = expr()
      return { k: 'tern', c, a, b }
    }
    return c
  }
  const n = expr()
  if (p < toks.length) throw new Error(`Unexpected trailing input in "${src}"`)
  return n
}

export function run(n: Node, vars: Vars): number {
  switch (n.k) {
    case 'num': return n.v
    case 'var': return vars(n.v) ?? 0
    case 'un': {
      const a = run(n.a, vars)
      return n.op === '-' ? -a : n.op === '!' ? (a ? 0 : 1) : a
    }
    case 'bin': return BIN[n.op][1](run(n.a, vars), run(n.b, vars))
    case 'tern': return run(n.c, vars) ? run(n.a, vars) : run(n.b, vars)
    case 'call': return FUNCS[n.f](...n.args.map((a) => run(a, vars)))
  }
}

const cache = new Map<string, Node>()

/** A formula's parts, or null for one that's empty or can't be read. */
export function parsed(f: string | number | undefined): Node | null {
  if (f === undefined || f === null || f === '') return null
  if (typeof f === 'number') return { k: 'num', v: f }
  try {
    let node = cache.get(f)
    if (!node) { node = parse(f); cache.set(f, node) }
    return node
  } catch { return null }
}

/** Evaluate a formula. Numbers pass straight through. Errors evaluate to 0 and are reported via onError. */
export function evaluate(f: string | number | undefined, vars: Vars, onError?: (e: string) => void): number {
  if (f === undefined || f === null || f === '') return 0
  if (typeof f === 'number') return f
  try {
    let node = cache.get(f)
    if (!node) { node = parse(f); cache.set(f, node) }
    return run(node, vars)
  } catch (e) {
    onError?.((e as Error).message)
    return 0
  }
}

/** Parse-check a formula without evaluating it. Returns an error message or null. */
export function checkFormula(f: string | number): string | null {
  if (typeof f === 'number') return null
  try { parse(f); return null } catch (e) { return (e as Error).message }
}
