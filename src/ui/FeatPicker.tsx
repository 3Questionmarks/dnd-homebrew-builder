import { OffTag } from './OffTag'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChoiceOption, FeatDef, Registry } from '../engine/types'
import type { Computed } from '../engine/compute'
import { describeFeature } from '../engine/describe'
import { RichDoc, SourceSuffix } from './RichText'

const CATEGORY_NAMES: Record<string, string> = {
  origin: 'Origin', general: 'General', fighting_style: 'Fighting Style', epic_boon: 'Epic Boon',
}
const titleCase = (s: string) => s.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
export const categoryName = (c: string) => CATEGORY_NAMES[c] ?? titleCase(c)

export function featMet(ft: FeatDef | undefined, comp: Computed) {
  if (!ft?.prerequisiteCheck) return true
  try { return !!comp.evalF(ft.prerequisiteCheck) } catch { return true }
}

export function FeatTags({ ft }: { ft: FeatDef }) {
  return (
    <span className="feat-tags">
      {ft.category && <span className={`tag cat-${ft.category}`}>{categoryName(ft.category)}</span>}
      {(ft.tags ?? []).map((t) => <span key={t} className="tag subtle">{titleCase(t)}</span>)}
      {ft.repeatable && <span className="tag subtle">Repeatable</span>}
    </span>
  )
}

export function FeatDetail({ ft, reg, comp, met }: { ft: FeatDef; reg: Registry; comp: Computed; met: boolean }) {
  const grants = ft.features.flatMap((f) => describeFeature(f, reg, comp.evalF)).map(comp.interp)
  return (
    <div className="feat-detail">
      <div className="feat-detail-head">
        <strong>{ft.name}{ft.switchedOff && <OffTag />}</strong>
        <SourceSuffix book={ft.book} page={ft.page} link={ft.link} />
      </div>
      <FeatTags ft={ft} />
      <div className={`feat-prereq ${met ? '' : 'unmet'}`}>
        <span className="muted">Prerequisite:</span> {ft.prerequisite ?? 'None'}{!met && ' (not met)'}
      </div>
      {ft.description && <div className="entry-desc"><RichDoc text={ft.description} /></div>}
      {grants.length > 0 && <div className="opt-grants">{grants.map((g, i) => <span key={i} className="pill">{g}</span>)}</div>}
    </div>
  )
}

/** Dropdown list of feats with a hover preview of what each does. */
export function FeatPicker({ options, selected, max, onToggle, reg, comp }: {
  options: ChoiceOption[]; selected: string[]; max: number
  onToggle: (id: string) => void; reg: Registry; comp: Computed
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState<string>('all')
  const [hover, setHover] = useState<string | null>(null)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  const rows = useMemo(() => options
    .map((o) => ({ o, ft: reg.feats[o.feat ?? o.id!] }))
    .filter((r) => r.ft)
    .sort((a, b) => a.ft.name.localeCompare(b.ft.name)), [options, reg])
  const cats = [...new Set(rows.map((r) => r.ft.category).filter(Boolean) as string[])]
  const q = query.trim().toLowerCase()
  const shown = rows.filter((r) => (cat === 'all' || r.ft.category === cat)
    && (!q || r.ft.name.toLowerCase().includes(q) || (r.ft.description ?? '').toLowerCase().includes(q)))
  const previewId = hover ?? selected[selected.length - 1] ?? shown[0]?.o.id
  const preview = rows.find((r) => r.o.id === previewId)
  const chosen = selected.map((id) => rows.find((r) => r.o.id === id)).filter(Boolean) as typeof rows

  const pick = (id: string) => {
    onToggle(id)
    if (max === 1) setOpen(false)
  }

  return (
    <div className="feat-picker" ref={ref}>
      <button className={`feat-trigger ${selected.length ? 'has' : ''}`} onClick={() => setOpen(!open)} aria-expanded={open}>
        <span>{chosen.length ? chosen.map((r) => r.ft.name).join(', ') : `Choose a feat… (${rows.length} available)`}</span>
        <span className="caret">{open ? '▴' : '▾'}</span>
      </button>

      {open && (
        <div className="feat-pop" onMouseLeave={() => setHover(null)}>
          <div className="feat-pop-bar">
            <input autoFocus placeholder="Search feats" value={query} onChange={(e) => setQuery(e.target.value)} />
            {cats.length > 1 && (
              <div className="opt-chips">
                {['all', ...cats].map((c) => (
                  <button key={c} className={`opt-chip ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>
                    {c === 'all' ? 'All' : categoryName(c)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="feat-pop-body">
            <ul className="feat-list" role="listbox">
              {shown.length === 0 && <li className="muted small pad">No feats match.</li>}
              {shown.map(({ o, ft }) => {
                const on = selected.includes(o.id!)
                const met = featMet(ft, comp)
                const full = !on && selected.length >= max && max > 1
                return (
                  <li key={o.id} role="option" aria-selected={on}
                    className={`feat-row ${on ? 'on' : ''} ${met ? '' : 'unmet'} ${hover === o.id ? 'hover' : ''}`}
                    onMouseEnter={() => setHover(o.id!)}>
                    <button disabled={(!met || full) && !on} onClick={() => pick(o.id!)} onFocus={() => setHover(o.id!)}>
                      <span className="feat-row-name">{ft.name}</span>
                      <FeatTags ft={ft} />
                      {ft.prerequisite && <span className="feat-row-pre">{met ? '' : 'Needs '}{ft.prerequisite}</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
            <div className="feat-preview">
              {preview ? <FeatDetail ft={preview.ft} reg={reg} comp={comp} met={featMet(preview.ft, comp)} />
                : <span className="muted small">Hover a feat to see what it does.</span>}
            </div>
          </div>
        </div>
      )}

      {!open && chosen.map(({ o, ft }) => (
        <div key={o.id} className="feat-chosen">
          <FeatDetail ft={ft} reg={reg} comp={comp} met={featMet(ft, comp)} />
          <button className="link" onClick={() => onToggle(o.id!)}>Remove</button>
        </div>
      ))}
    </div>
  )
}
