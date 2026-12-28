import { colorDamage } from './DmgText'
import { DAMAGE_TYPES, halfOf } from '../engine/dice'
import type { ReactNode } from 'react'
import { exprDist } from '../engine/diceDist'

/**
 * A roll's dice detail with the highest and lowest possible results picked out, e.g. 4d6[6, 1, 3, 5]:
 * the 6 shows as a maximum, the 1 as a minimum.
 */
const TYPE_RE = new RegExp(`\\b(${DAMAGE_TYPES.join('|')})\\b`, 'i')

export function DiceDetail({ text }: { text: string }) {
  const out: ReactNode[] = []
  const re = /(\d*d(\d+|%|\{[^}]*\})(?:k[hl]\d+)?)\[([^\]]*)\]/gi
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(<span key={`t${m.index}`}>{colorDamage(text.slice(last, m.index))}</span>)
    let lo = 1, hi: number
    if (m[2] === '%') hi = 100
    else if (m[2].startsWith('{')) { const f = m[2].slice(1, -1).split(',').map(Number); lo = Math.min(...f); hi = Math.max(...f) }
    else hi = parseInt(m[2], 10)
    const parts = m[3].split(/(\d+)/)
    // the dice take the colour of the damage type they roll for (the next type word on the line)
    const typ = text.slice(m.index! + m[0].length).split('\n')[0].match(TYPE_RE)?.[1]?.toLowerCase()
    out.push(
      <span key={m.index} className={typ ? `dmg-${typ}` : undefined}>
        {m[1]}[
        {parts.map((p, i) => {
          if (!/^\d+$/.test(p)) return p
          const v = parseInt(p, 10)
          return v === hi && hi !== lo ? <b key={i} className="die-max">{p}</b> : v === lo && hi !== lo ? <b key={i} className="die-min">{p}</b> : p
        })}
        ]
      </span>,
    )
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push(<span key="tail">{colorDamage(text.slice(last))}</span>)
  return <>{out}</>
}

const ranges = new Map<string, { min: number; max: number } | null>()
/** The lowest and highest total a formula can give (cached). */
function rangeOf(expr: string) {
  if (!ranges.has(expr)) { const d = exprDist(expr); ranges.set(expr, d && !d.sampled ? { min: d.min, max: d.max } : null) }
  return ranges.get(expr)!
}

/** A roll's total, green when it's the highest the formula can give and red when it's the lowest. */
export function RollTotal({ expr, total, className = '', label }: { expr: string; total: number; className?: string; /** what it was for, to show what a save makes of it */ label?: string }) {
  const r = rangeOf(expr)
  const cls = r && r.max !== r.min ? (total === r.max ? 'die-max' : total === r.min ? 'die-min' : '') : ''
  const heals = label && /\bhealing\b/i.test(label) && !/\b(damage|attack|to hit|check|save)\b/i.test(label) ? 'dmg-heal' : ''
  const num = <b className={[className, cls || heals].filter(Boolean).join(' ')}>{total}</b>
  return label && halfOf(label, total) !== undefined ? <span className="roll-both">{num}<RollHalf label={label} total={total} /></span> : num
}
/** Beside the damage: what's left of it on a successful save. */
export function RollHalf({ label, total }: { label: string; total: number }) {
  const half = halfOf(label, total)
  return half === undefined ? null : <span className="roll-half" title="On a successful save">/ {half}</span>
}

/** A damage roll's total for each damage type: "9 slashing · 4 fire". */
export function SplitTotals({ split }: { split?: { type: string; total: number }[] }) {
  if (!split || split.length < 2) return null
  return (
    <span className="split-totals">
      {split.map((s, i) => <span key={i} className={`dmg-t dmg-${s.type}`}><b>{s.total}</b> {s.type}</span>)}
    </span>
  )
}
