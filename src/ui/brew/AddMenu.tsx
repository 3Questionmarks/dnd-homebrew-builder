import { useEffect, useMemo, useRef, useState } from 'react'

export interface MenuItem { id: string; name: string; group: string; hint?: string }

/**
 * A button that opens everything that can be added, in groups: the groups down the side, what's in the one picked
 * beside them, and a search over all of it. Arrow keys move, Enter adds, Escape closes.
 */
export function AddMenu({ label, items, onPick, className, disabled, title, footer }: { label: string; items: MenuItem[]; onPick: (id: string) => void; className?: string; disabled?: boolean; title?: string; footer?: React.ReactNode }) {
  const [open, setOpen] = useState(false), [find, setFind] = useState(''), [at, setAt] = useState(0)
  const groups = useMemo(() => [...new Set(items.map((x) => x.group))], [items])
  const [picked, setGroup] = useState(groups[0] ?? ''), group = groups.includes(picked) ? picked : groups[0] ?? ''
  const box = useRef<HTMLDivElement>(null)
  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = words.length ? items.filter((x) => words.every((w) => `${x.name} ${x.group} ${x.hint ?? ''}`.toLowerCase().includes(w))) : items.filter((x) => x.group === group)
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])
  useEffect(() => { box.current?.querySelector('.add-menu-item.at')?.scrollIntoView({ block: 'nearest' }) }, [at, open])
  const pick = (id: string) => { onPick(id); setOpen(false); setFind('') }
  const key = (e: React.KeyboardEvent) => {
    const g = groups.indexOf(group)
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false) }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAt((at + 1) % Math.max(1, shown.length)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt((at - 1 + shown.length) % Math.max(1, shown.length)) }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[at]) pick(shown[at].id) }
    else if (!words.length && (e.key === 'ArrowRight' || e.key === 'ArrowLeft') && groups.length > 1) {
      e.preventDefault(); setGroup(groups[(g + (e.key === 'ArrowRight' ? 1 : -1) + groups.length) % groups.length]); setAt(0)
    }
  }
  return <div className={`add-menu ${className ?? ''}`} ref={box}>
    <button type="button" aria-haspopup="dialog" aria-expanded={open} disabled={disabled} title={title} onClick={() => { setOpen(!open); setAt(0) }}>{label}</button>
    {open && <div className="add-menu-pop" role="dialog" aria-label={label} onKeyDown={key}>
      <input autoFocus type="search" placeholder="Search" aria-label="Search" value={find} onChange={(e) => { setFind(e.target.value); setAt(0) }} />
      <div className={`add-menu-body ${words.length || groups.length < 2 ? 'flat' : ''}`}>
        {!words.length && groups.length > 1 && <div className="add-menu-groups" role="tablist">
          {groups.map((g) => <button type="button" role="tab" key={g} aria-selected={g === group} className={g === group ? 'on' : ''}
            onClick={() => { setGroup(g); setAt(0) }} onPointerEnter={() => { setGroup(g); setAt(0) }}>{g}</button>)}</div>}
        <div className="add-menu-items" role="listbox" aria-label={words.length ? 'Found' : group}>
          {shown.map((x, i) => <button type="button" role="option" aria-selected={i === at} key={x.id} className={`add-menu-item ${i === at ? 'at' : ''}`}
            onPointerMove={() => setAt(i)} onClick={() => pick(x.id)}>
            <span>{x.name}{words.length > 0 && groups.length > 1 && <small className="muted"> · {x.group}</small>}</span>
            {x.hint && <small className="muted">{x.hint}</small>}</button>)}
          {!shown.length && <p className="muted">Nothing found</p>}
        </div>
      </div>
      {footer && <div className="add-menu-foot">{footer}</div>}
    </div>}
  </div>
}
