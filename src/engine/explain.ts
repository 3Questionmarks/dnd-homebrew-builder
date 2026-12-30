import { parsed, run, type Node, type Vars } from './formula'

// Where a worked-out number comes from, as named amounts that add up to it. Formulas are taken apart as they're written,
// so a homebrew formula explains itself the same way the rules' own do.

/** One named amount. `dice` stands in for the number when it's rolled, with its damage `type`. */
export interface Part { amount: number; label: string; sub?: string; dice?: string; type?: string; /** shown even at 0 */ keep?: boolean }

export interface Names {
  vars: Vars
  /** what to call a variable */
  name: (v: string) => string
  /** the parts a variable is itself made of, when it's better shown as those */
  expand?: (v: string) => Part[] | undefined
  /** what plain numbers in the formula are called: the first, then any after it */
  base?: string
  more?: string
  /** variables shown even when they add 0 (ability modifiers) */
  keep?: (v: string) => boolean
}

const isNum = (n: Node): boolean => n.k === 'num' || (n.k === 'un' && n.op !== '!' && isNum(n.a))
const varsIn = (n: Node, out = new Set<string>()): Set<string> => {
  if (n.k === 'var') out.add(n.v)
  else if (n.k === 'un') varsIn(n.a, out)
  else if (n.k === 'bin') { varsIn(n.a, out); varsIn(n.b, out) }
  else if (n.k === 'tern') { varsIn(n.c, out); varsIn(n.a, out); varsIn(n.b, out) }
  else if (n.k === 'call') n.args.forEach((a) => varsIn(a, out))
  return out
}
export const round = (n: number) => Math.round(n * 100) / 100
const LEVEL = new Set(['level', 'level.total'])
const PREC: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2 }
const SIGN: Record<string, string> = { '*': '×', '-': '−', '/': '÷' }

/** A formula in words: "Dexterity (up to 2)", "(Level 5 − 1) ÷ 4, rounded down". */
function words(n: Node, x: Names, prec = 0): string {
  const name = (v: string) => (LEVEL.has(v) ? `${x.name(v)} ${x.vars(v) ?? 0}` : x.name(v))
  if (n.k === 'num') return String(n.v)
  if (n.k === 'var') return name(n.v)
  if (n.k === 'un') return `${n.op === '-' ? '−' : n.op}${words(n.a, x, 3)}`
  if (n.k === 'tern') return words(run(n.c, x.vars) ? n.a : n.b, x, prec)
  if (n.k === 'bin') {
    const p = PREC[n.op] ?? 0, s = `${words(n.a, x, p)} ${SIGN[n.op] ?? n.op} ${words(n.b, x, p + 1)}`
    return p < prec ? `(${s})` : s
  }
  if ((n.f === 'min' || n.f === 'max') && n.args.length === 2) {
    const [a, b] = isNum(n.args[0]) ? [n.args[1], n.args[0]] : n.args
    return `${words(a, x, 3)} (${n.f === 'min' ? 'up to' : 'at least'} ${words(b, x)})`
  }
  const args = n.args.map((a) => words(a, x)).join(', ')
  const s = n.f === 'floor' ? `${args}, rounded down` : n.f === 'ceil' ? `${args}, rounded up` : n.f === 'round' ? `${args}, rounded` : `${n.f}(${args})`
  return prec ? `(${s})` : s
}

/** The formula's named amounts; they add up to what it comes to. */
export function explainFormula(f: string | number | undefined, x: Names): Part[] {
  const node = parsed(f)
  if (!node) return []
  const out: Part[] = [], times = new Map<string, number>()
  let numbers = 0
  const number = (v: number, why?: Node) => {
    const cond = why && [...varsIn(why)].filter((n) => LEVEL.has(n) || n.startsWith('class.'))
    // "level >= 9 ? 3 : 2" is a number because of the level
    if (cond?.length) out.push({ amount: v, label: [...new Set(cond.map((c) => `${x.name(c)} ${x.vars(c) ?? 0}`))].join(', ') })
    else if (numbers++ && x.more) out.push({ amount: v, label: x.more })
    else {
      const at = out.find((p) => p.label === (x.base ?? 'Base') && !p.dice)
      if (at) at.amount += v
      else out.push({ amount: v, label: x.base ?? 'Base' })
    }
  }
  const variable = (v: string, k: number) => {
    const inner = x.expand?.(v)
    if (inner && (k === 1 || inner.length === 1)) { out.push(...inner.map((p) => ({ ...p, amount: p.amount * k }))); return }
    if (!times.has(v)) out.push({ amount: 0, label: v, sub: ' ' }) // named below, once every use of it is counted
    times.set(v, (times.get(v) ?? 0) + k)
  }
  const walk = (n: Node, sign: number, why?: Node): void => {
    const val = () => sign * run(n, x.vars)
    if (n.k === 'num') { if (n.v) number(val(), why); return }
    if (n.k === 'var') { variable(n.v, sign); return }
    if (n.k === 'tern') { walk(run(n.c, x.vars) ? n.a : n.b, sign, n.c); return }
    if (n.k === 'un' && n.op !== '!') { walk(n.a, n.op === '-' ? -sign : sign, why); return }
    if (n.k === 'bin' && (n.op === '+' || n.op === '-')) { walk(n.a, sign, why); walk(n.b, n.op === '-' ? -sign : sign, why); return }
    if (n.k === 'bin' && n.op === '*') {
      // so many times one thing: "Constitution × 5"
      for (const [one, by] of [[n.a, n.b], [n.b, n.a]]) if (one.k === 'var' && !LEVEL.has(one.v) && [...varsIn(by)].every((v) => LEVEL.has(v) || v.startsWith('class.'))) { variable(one.v, sign * run(by, x.vars)); return }
    }
    if (n.k === 'call' && (n.f === 'max' || n.f === 'min')) {
      const open = n.args.filter((a) => !isNum(a))
      if (n.args.length !== 2 || open.length !== 1 || open[0].k !== 'var') {
        // the one that counts
        const best = n.args.find((a) => run(a, x.vars) === run(n, x.vars))
        // two named numbers, one the limit of the other (Dexterity up to the armor's most): say both
        const [subject, limit] = n.args
        if (n.args.length === 2 && open.length === 2 && subject.k === 'var' && limit.k === 'var' && !LEVEL.has(subject.v)) {
          const amount = sign * run(n, x.vars)
          if (amount || x.keep?.(subject.v)) out.push({ amount, label: `${words(subject, x)} (${n.f === 'min' ? 'up to' : 'at least'} ${run(limit, x.vars)})`, keep: true })
          return
        }
        if (best) { walk(best, sign, why); return }
      }
    }
    const v = val()
    if (v || [...varsIn(n)].some((q) => x.keep?.(q))) out.push({ amount: v, label: words(n, x).replace(/^\((.*)\)$/, (all, s: string) => (/[()]/.test(s) ? all : s)), keep: true })
  }
  walk(node, 1)
  return out.flatMap((p) => {
    if (p.sub !== ' ') return [p]
    const v = p.label, k = times.get(v)!, one = x.vars(v) ?? 0
    return [{ amount: one * k, label: `${LEVEL.has(v) ? `${x.name(v)} ${one}` : x.name(v)}${k !== 1 && k !== -1 ? ` × ${round(k)}` : ''}`, keep: x.keep?.(v) }]
  }).filter((p) => p.amount || p.keep)
}

/** The only thing a formula depends on, when there's just one: a level or a score. */
export function onlyVar(f: string | number | undefined): string | undefined {
  const node = parsed(f), all = node && [...varsIn(node)]
  return all?.length === 1 ? all[0] : undefined
}

/** Parts that add up to `total`: whatever they don't account for gets a line of its own. */
export function addsUp(parts: Part[], total: number): Part[] {
  const list = parts.filter((p) => round(p.amount) || p.keep || p.dice), rest = round(total - list.reduce((n, p) => n + p.amount, 0))
  return rest ? [...list, { amount: rest, label: 'Other' }] : list
}
