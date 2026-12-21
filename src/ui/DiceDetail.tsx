import type { ReactNode } from 'react'

/**
 * A roll's dice detail with the highest and lowest possible results picked out, e.g. 4d6[6, 1, 3, 5]:
 * the 6 shows as a maximum, the 1 as a minimum.
 */
export function DiceDetail({ text }: { text: string }) {
  const out: ReactNode[] = []
  const re = /(\d*d(\d+|%|\{[^}]*\})(?:k[hl]\d+)?)\[([^\]]*)\]/gi
  let last = 0
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index))
    let lo = 1, hi: number
    if (m[2] === '%') hi = 100
    else if (m[2].startsWith('{')) { const f = m[2].slice(1, -1).split(',').map(Number); lo = Math.min(...f); hi = Math.max(...f) }
    else hi = parseInt(m[2], 10)
    const parts = m[3].split(/(\d+)/)
    out.push(
      <span key={m.index}>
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
  if (last < text.length) out.push(text.slice(last))
  return <>{out}</>
}
