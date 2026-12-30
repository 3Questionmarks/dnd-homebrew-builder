// "Only while" for a modifier: a button that says when it applies, opening the parts it's made of, all of them needed.
import { useEffect, useRef, useState } from 'react'
import { whenFormula, whenPartText, whenParts, type WhenPart } from '../../engine/brew/when'
import type { Registry } from '../../engine/types'
import { AddMenu, type MenuItem } from './AddMenu'
import { effectOptions } from '../../engine/effectList'

const grouped = <T extends { group: string }>(l: T[]) => [...new Set(l.map((x) => x.group))].map((g): [string, T[]] => [g, l.filter((x) => x.group === g)])
const fresh = (k: string, reg: Registry): WhenPart => {
  switch (k) {
    case 'armored': return { k: 'armored' }
    case 'noArmor': return { k: 'armored', not: true }
    case 'heavy': return { k: 'armor', t: 'heavy' }
    case 'shield': return { k: 'shield' }
    case 'noShield': return { k: 'shield', not: true }
    case 'twoWeapons': return { k: 'twoWeapons' }
    case 'level': return { k: 'level', n: 5 }
    case 'classLevel': return { k: 'classLevel', n: 5 }
    case 'formula': return { k: 'formula', f: '' }
  }
  const kind = k.split(':', 1)[0], id = k.slice(kind.length + 1)
  return kind === 'condition' ? { k: 'condition', id } : { k: 'effect', id: id || (reg.rules.effects?.[0]?.id ?? '') }
}

/** the add menu: the common ones first, then every effect and condition */
const items = (reg: Registry): MenuItem[] => [
  { id: 'armored', name: 'Wearing armor', group: 'Gear' }, { id: 'noArmor', name: 'Wearing no armor', group: 'Gear' },
  { id: 'heavy', name: 'Wearing heavy armor (or light, medium)', group: 'Gear' },
  { id: 'shield', name: 'Holding a shield', group: 'Gear' }, { id: 'noShield', name: 'Without a shield', group: 'Gear' },
  { id: 'twoWeapons', name: 'Holding a weapon in each hand', group: 'Gear' },
  ...['raging', 'concentrating', 'bloodied'].filter((id) => reg.rules.effects?.some((e) => e.id === id)).map((id) => ({ id: `common:${id}`, name: reg.rules.effects!.find((e) => e.id === id)!.name, group: 'Common' })),
  { id: 'level', name: 'At least a character level', group: 'Common' }, { id: 'classLevel', name: 'At least a level in this class', group: 'Common' },
  ...effectOptions(reg).map((e) => ({ id: `effect:${e.id}`, name: e.name, group: `Effects · ${e.group}` })),
  ...Object.values(reg.glossary).filter((g) => g.category === 'condition' && g.id).sort((a, b) => a.name.localeCompare(b.name)).map((g) => ({ id: `condition:${g.id}`, name: g.name, group: 'Conditions' })),
  { id: 'formula', name: 'Your own formula', group: 'Your own', hint: 'e.g. hp.current * 2 <= hp' },
]

export function WhenPicker({ value, onChange, reg }: { value: string | undefined; onChange: (f: string | undefined) => void; reg: Registry }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null)
  const [parts, setParts] = useState<WhenPart[]>(() => whenParts(value))
  useEffect(() => { if (!open) setParts(whenParts(value)) }, [value, open])
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { const t = e.target as HTMLElement; if (!box.current?.contains(t) && !t.closest('.add-menu-pop')) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  const put = (p: WhenPart[]) => { setParts(p); onChange(whenFormula(p)) }
  const row = (j: number, v: Partial<WhenPart>) => put(parts.map((x, y) => (y === j ? { ...x, ...v } as WhenPart : x)))
  const shown = whenParts(value), words = shown.length ? shown.map((p) => whenPartText(p, reg)).join(', ') : 'Always'
  return <div className="when" ref={box}>
    <button type="button" className={`when-btn ${shown.length ? 'set' : ''}`} aria-label="Only while" aria-expanded={open} title={value ? `Only while: ${words}` : 'Always: click to limit when it applies'} onClick={() => setOpen(!open)}>{words}</button>
    {open && <div className="when-pop" role="dialog" aria-label="Only while">
      <strong>Only while</strong>
      {!parts.length && <small className="muted">Always. Add what has to be true.</small>}
      {parts.map((p, j) => <div key={j} className="when-row">
        {j > 0 && <span className="when-and">and</span>}
        {p.k === 'level' || p.k === 'classLevel'
          ? <label className="brew-inline">{p.k === 'level' ? 'Character level' : 'Level in this class'} <select value={p.not ? '<' : '>='} onChange={(e) => row(j, { not: e.target.value === '<' || undefined })}><option value=">=">at least</option><option value="<">below</option></select>
            <input type="number" min={1} max={20} value={p.n} onChange={(e) => row(j, { n: Math.min(20, Math.max(1, +e.target.value || 1)) })} /></label>
          : p.k === 'formula' ? <input className="when-formula" value={p.f} placeholder="A formula, e.g. hp.current * 2 <= hp" onChange={(e) => row(j, { f: e.target.value })} />
          : <>
            <select aria-label="Is it" value={p.not ? 'not' : 'is'} onChange={(e) => row(j, { not: e.target.value === 'not' || undefined })}>
              <option value="is">{p.k === 'armored' || p.k === 'armor' ? 'Wearing' : p.k === 'shield' || p.k === 'twoWeapons' ? 'Holding' : 'Is'}</option>
              <option value="not">{p.k === 'armored' || p.k === 'armor' ? 'Not wearing' : p.k === 'shield' || p.k === 'twoWeapons' ? 'Not holding' : 'Is not'}</option></select>
            {p.k === 'armored' && <span>armor</span>}
            {p.k === 'shield' && <span>a shield</span>}
            {p.k === 'twoWeapons' && <span>a weapon in each hand</span>}
            {p.k === 'armor' && <select aria-label="Armor" value={p.t} onChange={(e) => row(j, { t: e.target.value as 'heavy' })}><option value="light">light armor</option><option value="medium">medium armor</option><option value="heavy">heavy armor</option></select>}
            {p.k === 'effect' && <select aria-label="Effect" value={p.id} onChange={(e) => row(j, { id: e.target.value })}>{grouped(effectOptions(reg)).map(([g, l]) => <optgroup key={g} label={g}>{l.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</optgroup>)}</select>}
            {p.k === 'condition' && <select aria-label="Condition" value={p.id} onChange={(e) => row(j, { id: e.target.value })}>{Object.values(reg.glossary).filter((g) => g.category === 'condition' && g.id).sort((a, b) => a.name.localeCompare(b.name)).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>}
          </>}
        <button type="button" className="linkish danger" aria-label="Remove" onClick={() => put(parts.filter((_, y) => y !== j))}>✕</button>
      </div>)}
      <div className="brew-row"><AddMenu label={parts.length ? '+ And' : '+ Only while…'} items={items(reg)} onPick={(k) => put([...parts, fresh(k, reg)])} />
        <span className="spacer" />{parts.length > 0 && <button type="button" className="linkish" onClick={() => put([])}>Always</button>}
        <button type="button" onClick={() => setOpen(false)}>Done</button></div>
    </div>}
  </div>
}
