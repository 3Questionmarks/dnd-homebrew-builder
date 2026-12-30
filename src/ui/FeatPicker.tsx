import { OffTag } from './OffTag'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChoiceOption, FeatDef, OptionDef, Registry } from '../engine/types'
import { takerName } from '../engine/optionLists'
import type { Computed } from '../engine/compute'
import { describeFeature } from '../engine/describe'
import { RichDoc, SourceSuffix } from './RichText'
import { ask } from './Ask'

const CATEGORY_NAMES: Record<string, string> = {
  origin: 'Origin', general: 'General', fighting_style: 'Fighting Style', epic_boon: 'Epic Boon', racial: 'Racial',
}
const titleCase = (s: string) => s.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
export const categoryName = (c: string) => CATEGORY_NAMES[c] ?? titleCase(c)

export function featMet(ft: FeatDef | undefined, comp: Computed) {
  if (!ft?.prerequisiteCheck) return true
  try { return !!comp.evalF(ft.prerequisiteCheck) } catch { return true }
}

/** Only the DM's permission is missing. */
export function dmOnly(ft: FeatDef | undefined, comp: Computed) {
  if (!ft?.prerequisiteDm || featMet(ft, comp)) return false
  try { return !!comp.evalF(ft.prerequisiteDm) } catch { return false }
}

/** What kind of feat it is, as a book writes it under the prerequisite: "Origin Feat", "Dwarf Racial Feat". None for a general feat or one of an unnamed other kind. For an option, its list. */
export function featType(ft: FeatDef, reg: Registry): string | undefined {
  const od = ft as unknown as OptionDef
  if (od.list) return od.listName
  const c = ft.category
  if (!c || c === 'general' || c === 'homebrew') return undefined
  if (c === 'epic_boon') return 'Epic Boon'
  if (c !== 'racial') return `${categoryName(c)} Feat`
  // a racial feat says whose: the species its prerequisite names, or its tags do
  const ids = [...new Set([...(ft.requires ?? []).flatMap((n) => n.species ?? []), ...(ft.tags ?? []).filter((t) => reg.species[t])])]
  return `${[ids.map((id) => reg.species[id]?.name ?? titleCase(id)).join(' or '), 'Racial Feat'].filter(Boolean).join(' ')}`
}

export function FeatTags({ ft, kind = true }: { ft: FeatDef; /** with its category or list, as a tag */ kind?: boolean }) {
  return (
    <span className="feat-tags">
      {kind && ft.category && <span className={`tag cat-${ft.category}`}>{categoryName(ft.category)}</span>}
      {kind && (ft as unknown as OptionDef).listName && <span className="tag">{(ft as unknown as OptionDef).listName}</span>}
      {(ft.tags ?? []).map((t) => <span key={t} className="tag subtle">{titleCase(t)}</span>)}
      {ft.repeatable && <span className="tag subtle">Repeatable</span>}
    </span>
  )
}

export function FeatDetail({ ft, reg, comp, met }: { ft: FeatDef; reg: Registry; comp: Computed; met: boolean }) {
  const grants = ft.features.flatMap((f) => describeFeature(f, reg, comp.evalF)).map(comp.interp), od = ft as unknown as OptionDef
  const pool: Record<string, { name: string }> = od.list ? reg.options : reg.feats, type = featType(ft, reg)
  return (
    <div className="feat-detail">
      <div className="feat-detail-head">
        <strong>{ft.name}{ft.switchedOff && <OffTag by={ft.replacedBy?.map((id) => pool[id]?.name ?? id)} />}</strong>
        <SourceSuffix book={ft.book} page={ft.page} link={ft.link} />
      </div>
      {/* as a book has it: the prerequisite, what kind of feat it is, then its text */}
      {ft.prerequisite && <div className={`feat-prereq lined ${met ? '' : 'unmet'}`}><strong>Prerequisite:</strong> {ft.prerequisite}{!met && ' (not met)'}</div>}
      {od.for?.length ? <div className="feat-prereq lined"><strong>Only for:</strong> {od.for.map((k) => takerName(reg, k)).join(', ')}</div> : null}
      {type && <div className="feat-type">{type}</div>}
      <FeatTags ft={ft} kind={false} />
      {ft.description && <div className="entry-desc"><RichDoc text={ft.description} /></div>}
      {grants.length > 0 && <div className="opt-grants">{grants.map((g, i) => <span key={i} className="pill">{g}</span>)}</div>}
    </div>
  )
}

/** Dropdown list of feats with a hover preview of what each does. */
export function FeatPicker({ options, selected, max, onToggle, reg, comp, skipsDm, allowDm }: {
  options: ChoiceOption[]; selected: string[]; max: number
  onToggle: (id: string) => void; reg: Registry; comp: Computed
  /** the feature giving the choice lets its feats be taken without the DM's permission (an Epic Boon at level 19) */
  skipsDm?: boolean
  /** outside a campaign, the player can say their DM allows a feat */
  allowDm?: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [cat, setCat] = useState<string>('all'), [tag, setTag] = useState('')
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
  const tags = [...new Set(rows.flatMap((r) => r.ft.tags ?? []))].sort()
  const shown = rows.filter((r) => (cat === 'all' || r.ft.category === cat) && (!tag || r.ft.tags?.includes(tag))
    && (!q || r.ft.name.toLowerCase().includes(q) || (r.ft.description ?? '').toLowerCase().includes(q)))
  const previewId = hover ?? selected[selected.length - 1] ?? shown[0]?.o.id
  const preview = rows.find((r) => r.o.id === previewId)
  const chosen = selected.map((id) => rows.find((r) => r.o.id === id)).filter(Boolean) as typeof rows

  /** met, as far as this choice goes */
  const meets = (ft: FeatDef) => featMet(ft, comp) || (!!skipsDm && dmOnly(ft, comp))
  const locked = (ft: FeatDef) => dmOnly(ft, comp) && !meets(ft)
  const pick = async (id: string) => {
    const ft = rows.find((r) => r.o.id === id)?.ft
    if (ft && !selected.includes(id) && !meets(ft) && !await ask({ title: `Take ${ft.name} anyway?`, yes: 'Take it', body: <p>Its prerequisite isn't met: {ft.prerequisite}.</p> })) return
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
            {tags.length > 0 && <select className="feat-tag-filter" aria-label="Tag" value={tag} onChange={(e) => setTag(e.target.value)}>
              <option value="">Any tag</option>{tags.map((t) => <option key={t} value={t}>{titleCase(t)}</option>)}</select>}
          </div>
          <div className="feat-pop-body">
            <ul className="feat-list" role="listbox">
              {shown.length === 0 && <li className="muted small pad">No feats match.</li>}
              {shown.map(({ o, ft }) => {
                const on = selected.includes(o.id!)
                const met = meets(ft), lock = locked(ft)
                const full = !on && selected.length >= max && max > 1
                return (
                  <li key={o.id} role="option" aria-selected={on}
                    className={`feat-row ${on ? 'on' : ''} ${met ? '' : 'unmet'} ${hover === o.id ? 'hover' : ''}`}
                    onMouseEnter={() => setHover(o.id!)}>
                    <button disabled={(lock || full) && !on} title={lock ? "Needs your DM's permission" : undefined} onClick={() => void pick(o.id!)} onFocus={() => setHover(o.id!)}>
                      <span className="feat-row-name">{ft.name}</span>
                      <FeatTags ft={ft} />
                      {ft.prerequisite && <span className="feat-row-pre">{met ? '' : 'Needs '}{ft.prerequisite}</span>}
                    </button>
                  </li>
                )
              })}
            </ul>
            <div className="feat-preview">
              {preview ? <><FeatDetail ft={preview.ft} reg={reg} comp={comp} met={meets(preview.ft)} />
                {locked(preview.ft) && allowDm && <button type="button" className="feat-dm" onClick={() => allowDm(preview.ft.id)}>My DM allows it</button>}</>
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
