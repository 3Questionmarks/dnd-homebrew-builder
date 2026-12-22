import type { ReactNode } from 'react'
import { DAMAGE_TYPES, splitTyped } from '../engine/dice'

/** Default colours per damage type (Settings → Damage type colours overrides them). */
export const DAMAGE_COLORS: Record<string, string> = {
  acid: '#8bc34a', bludgeoning: '#b0a597', cold: '#4fc3f7', fire: '#ff7043', force: '#ba68c8', lightning: '#42a5f5',
  necrotic: '#8d9e7a', piercing: '#c2b8a8', poison: '#66bb6a', psychic: '#f06292', radiant: '#ffca28', slashing: '#cfc5b4', thunder: '#9575cd',
}

/** Sets the --dmg-<type> colour variables the damage text uses. */
export function applyDamageColors(over: Record<string, string> = {}) {
  const root = document.documentElement.style
  for (const t of DAMAGE_TYPES) root.setProperty(`--dmg-${t}`, over[t] ?? DAMAGE_COLORS[t])
}

const ANY = new RegExp(`\\b(${DAMAGE_TYPES.join('|')})\\b`, 'gi')
// in running text only "fire damage", "1d6 fire", "Resistance to Fire"-style uses count, so "fire a bow" stays plain
const IN_PROSE = new RegExp(`(\\d+d\\d+\\s+|\\d+\\s+)?\\b(${DAMAGE_TYPES.join('|')})\\b(?=\\s+damage)|(?<=\\d+d\\d+(?:\\s*[+-]\\s*\\d+)?\\s+)\\b(${DAMAGE_TYPES.join('|')})\\b`, 'gi')

/** Text with every damage type word coloured. `prose`: only colour words used as damage types in sentences. */
export function colorDamage(text: string, prose = false): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0, k = 0
  const re = prose ? IN_PROSE : ANY
  for (const m of text.matchAll(re)) {
    const word = prose ? (m[2] ?? m[3]) : m[1]
    const start = m.index! + (prose && m[1] ? m[1].length : 0)
    if (start > last) out.push(text.slice(last, start))
    out.push(<span key={k++} className={`dmg-t dmg-${word.toLowerCase()}`}>{word}</span>)
    last = start + word.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function DmgText({ text }: { text?: string }) {
  return <>{text ? colorDamage(text) : null}</>
}

/** A damage formula with each part, dice included, in its damage type's colour: "1d8 + 3 slashing + 1d6 fire". */
export function DmgFormula({ expr, type }: { expr: string; type?: string }) {
  const parts = splitTyped(expr) ?? [{ expr, type: type && DAMAGE_TYPES.includes(type.toLowerCase()) ? type.toLowerCase() : undefined }]
  const plainType = !splitTyped(expr) && type && !DAMAGE_TYPES.includes(type.toLowerCase()) ? type : undefined
  return (
    <>
      {parts.map((p, i) => (
        <span key={i}>{i > 0 && ' + '}<span className={p.type ? `dmg-t dmg-${p.type}` : undefined}>{p.expr}{p.type ? ` ${p.type}` : ''}</span></span>
      ))}
      {plainType && <span className="muted"> {plainType}</span>}
    </>
  )
}
