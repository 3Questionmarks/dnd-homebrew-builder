// Items to give, with how many, as the content files write them ("2 Dagger"): found in the app's item list, with its filters, or typed.
import { useState } from 'react'
import type { Registry } from '../../engine/types'
import { Cost } from '../Coin'
import { ItemCatalog } from '../EquipmentTab'

/** "20 Arrows" → [20, "Arrows"] */
const split = (s: string): [number, string] => { const m = s.match(/^(\d+)\s+(.+)$/); return m ? [+m[1], m[2]] : [1, s] }
const join = (n: number, name: string) => (n > 1 ? `${n} ${name}` : name)

export function ItemSearch({ items, onChange, reg, label }: { items: string[]; onChange: (items: string[]) => void; reg: Registry; label: string }) {
  const [open, setOpen] = useState(false), [typed, setTyped] = useState('')
  const count = (name: string) => items.reduce((n, x) => n + (split(x)[1] === name ? split(x)[0] : 0), 0)
  const add = (name: string) => {
    const at = items.findIndex((x) => split(x)[1] === name)
    onChange(at >= 0 ? items.map((x, i) => (i === at ? join(split(x)[0] + 1, name) : x)) : [...items, name])
  }
  return <div className="item-search">
    {items.map((x, i) => { const [n, name] = split(x); return <div key={i} className="brew-row item-row">
      <input type="number" min={1} aria-label={`How many ${name}`} value={n} onChange={(e) => onChange(items.map((y, j) => (j === i ? join(Math.max(1, Math.floor(+e.target.value || 1)), name) : y)))} />
      <span>{name}</span>
      <button type="button" className="linkish danger" aria-label={`Remove ${name}`} title="Remove" onClick={() => onChange(items.filter((_, j) => j !== i))}>✕</button></div> })}
    <div className="brew-row">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Close the item list' : `+ ${label}`}</button>
      <input aria-label="An item not in the list" placeholder="Or type one not in the list (Enter)" value={typed} onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && typed.trim()) { e.preventDefault(); add(typed.trim()); setTyped('') } }} />
    </div>
    {open && <div className="item-browse">
      <ItemCatalog reg={reg} actions={(it, pv, { blocked, choose }) => {
        const name = blocked ? it.name : pv.name, n = count(name)
        return <span className="buy-actions">{pv.cost && <Cost cost={pv.cost} />}{blocked ? <button type="button" onClick={choose}>Choose a version</button>
          : <button type="button" className="good" onClick={() => add(name)}>+ Add{n ? ` (${n})` : ''}</button>}</span>
      }} />
    </div>}
  </div>
}
