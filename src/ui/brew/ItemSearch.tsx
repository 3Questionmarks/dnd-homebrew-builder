// Items to give, found by typing: each with how many, as the content files write them ("2 Dagger").
import { useMemo, useState } from 'react'
import type { Registry } from '../../engine/types'

/** "20 Arrows" → [20, "Arrows"] */
const split = (s: string): [number, string] => { const m = s.match(/^(\d+)\s+(.+)$/); return m ? [+m[1], m[2]] : [1, s] }
const join = (n: number, name: string) => (n > 1 ? `${n} ${name}` : name)

export function ItemSearch({ items, onChange, reg, label }: { items: string[]; onChange: (items: string[]) => void; reg: Registry; label: string }) {
  const [q, setQ] = useState('')
  const all = useMemo(() => [...new Map(Object.values(reg.items).filter((i) => !i.switchedOff).map((i) => [i.name, i])).values()].sort((a, b) => a.name.localeCompare(b.name)), [reg])
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const found = words.length ? all.filter((i) => words.every((w) => `${i.name} ${i.type} ${i.category ?? ''}`.toLowerCase().includes(w))).slice(0, 12) : []
  const add = (name: string) => {
    const at = items.findIndex((x) => split(x)[1] === name)
    onChange(at >= 0 ? items.map((x, i) => (i === at ? join(split(x)[0] + 1, name) : x)) : [...items, name]); setQ('')
  }
  return <div className="item-search">
    {items.map((x, i) => { const [n, name] = split(x); return <div key={i} className="brew-row item-row">
      <input type="number" min={1} aria-label={`How many ${name}`} value={n} onChange={(e) => onChange(items.map((y, j) => (j === i ? join(Math.max(1, Math.floor(+e.target.value || 1)), name) : y)))} />
      <span>{name}</span>
      <button type="button" className="linkish danger" aria-label={`Remove ${name}`} title="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))}>✕</button></div> })}
    <input type="search" aria-label={label} placeholder="Search items to add…" value={q} onChange={(e) => setQ(e.target.value)}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (found[0]) add(found[0].name); else if (q.trim()) add(q.trim()) } }} />
    {found.length > 0 && <ul className="item-found">{found.map((i) => <li key={i.name}><button type="button" onClick={() => add(i.name)}>{i.name} <small className="muted">{[i.category, i.type].filter(Boolean).join(' · ')}</small></button></li>)}</ul>}
    {words.length > 0 && !found.length && <small className="muted">No item called that: Enter adds it as written.</small>}
  </div>
}
