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
 * Critical hit damage under the chosen rule (Build → Rules → Optional rules):
 *  normal: roll the damage dice twice · floor: as normal, but the extra dice add at least `floorPerDie` each
 *  (default the die's average) · crunchy: roll once and add the dice's maximum · crunchyAvg: roll once and add their average.
 * Averages round down.
 */
export function critRoll(expr: string, label: string, rule: CritRule = 'normal', floorPerDie: number | null = null): RollResult {
  if (rule === 'normal') return roll(critDice(expr), label)
  const base = roll(expr, label)
  let extra = 0
  const notes: string[] = []
  for (const m of expr.replace(/\s+/g, '').matchAll(/([+-]?)(\d*)d(\d+)/g)) {
    const sign = m[1] === '-' ? -1 : 1
    const n = parseInt(m[2] || '1', 10), sides = parseInt(m[3], 10)
    const avg = Math.floor((n * (sides + 1)) / 2)
    if (rule === 'crunchy') { extra += sign * n * sides; notes.push(`${n}d${sides} max ${n * sides}`) }
    else if (rule === 'crunchyAvg') { extra += sign * avg; notes.push(`${n}d${sides} avg ${avg}`) }
    else {
      const dice = Array.from({ length: Math.min(n, 100) }, () => rnd(sides))
      const rolled = dice.reduce((a, b) => a + b, 0)
      const floor = floorPerDie == null ? avg : Math.floor(n * floorPerDie)
      const used = Math.max(rolled, floor)
      extra += sign * used
      notes.push(`${n}d${sides}[${dice.join(', ')}]${used > rolled ? ` → floor ${floor}` : ''}`)
    }
  }
  return { ...base, expr: `${base.expr} (crit)`, total: base.total + extra, detail: `${base.detail} + crit ${notes.join(' + ')}` }
}

/** Double the dice on a crit: "1d8+3" -> "2d8+3" */
export function critDice(expr: string) {
  return expr.replace(/(\d*)d(\d+)/g, (_, n, s) => `${(parseInt(n || '1', 10)) * 2}d${s}`)
}
