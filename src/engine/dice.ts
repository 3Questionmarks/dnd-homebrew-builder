// Dice expressions: "1d20+5", "2d6 + 1d4 + 3", "2d20kh1+4" (keep highest), "2d20kl1" (keep lowest)

export interface RollResult {
  id: number
  label: string
  expr: string
  total: number
  detail: string
  /** natural d20 result when the roll was a single kept d20 */
  natural?: number
  time: number
}

let nextId = 1
const rnd = (sides: number) => 1 + Math.floor(Math.random() * sides)

export function roll(expr: string, label = ''): RollResult {
  const clean = expr.replace(/\s+/g, '')
  const terms = clean.match(/[+-]?[^+-]+/g) ?? []
  let total = 0
  const parts: string[] = []
  let natural: number | undefined
  let d20Count = 0
  for (const term of terms) {
    const sign = term.startsWith('-') ? -1 : 1
    const body = term.replace(/^[+-]/, '')
    const m = body.match(/^(\d*)d(\d+)(?:(kh|kl)(\d+))?$/i)
    if (m) {
      const n = parseInt(m[1] || '1', 10)
      const sides = parseInt(m[2], 10)
      const rolls = Array.from({ length: Math.min(n, 100) }, () => rnd(sides))
      let kept = rolls
      if (m[3]) {
        const k = parseInt(m[4], 10)
        const sorted = [...rolls].sort((a, b) => (m[3].toLowerCase() === 'kh' ? b - a : a - b))
        kept = sorted.slice(0, k)
      }
      const sum = kept.reduce((a, b) => a + b, 0)
      total += sign * sum
      if (sides === 20 && kept.length === 1) { natural = kept[0]; d20Count++ }
      const shown = m[3] ? `[${rolls.join(', ')}→${kept.join(', ')}]` : `[${rolls.join(', ')}]`
      parts.push(`${sign < 0 ? '- ' : parts.length ? '+ ' : ''}${body}${shown}`)
    } else {
      const v = parseFloat(body)
      if (!isNaN(v)) {
        total += sign * v
        parts.push(`${sign < 0 ? '- ' : parts.length ? '+ ' : ''}${v}`)
      }
    }
  }
  return {
    id: nextId++, label, expr: clean, total, detail: parts.join(' '),
    natural: d20Count === 1 ? natural : undefined, time: Date.now(),
  }
}

export type RollMode = 'normal' | 'advantage' | 'disadvantage'

export function d20(mod: number, mode: RollMode) {
  const die = mode === 'advantage' ? '2d20kh1' : mode === 'disadvantage' ? '2d20kl1' : '1d20'
  return `${die}${mod >= 0 ? '+' : ''}${mod}`
}

export const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`)

/** Double the dice on a crit: "1d8+3" -> "2d8+3" */
export function critDice(expr: string) {
  return expr.replace(/(\d*)d(\d+)/g, (_, n, s) => `${(parseInt(n || '1', 10)) * 2}d${s}`)
}
