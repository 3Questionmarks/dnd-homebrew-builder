import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Roller } from '../App'
import { compute } from '../engine/compute'
import { settingsOf, viewFor } from '../engine/settings'
import { COLS, SHEET_SECTIONS, TEMPLATES, cleanLayout, pack, roughHeight, sectionInfo, setHidden, switchTo, templateOf, type Arrangement, type SheetLayout } from '../engine/sheetLayout'
import type { Character, CharacterSettings, Registry } from '../engine/types'
import { AccessCtx } from './access'
import { RichCtx } from './RichText'
import { SheetTab } from './SheetTab'
import { useWide } from './SheetBoard'
import { paintSheet } from './uiColours'

export interface LayoutSample { char: Character; reg: Registry }
type Set = (l: SheetLayout | undefined) => void

/** Settings: a small picture of the sheet's layout, and the editor for it. */
export function LayoutCard({ value, onChange, sample, settings }: { value: SheetLayout | undefined; onChange: Set; /** whose sheet to show while arranging */ sample: LayoutSample; settings: CharacterSettings }) {
  const [open, setOpen] = useState(false), wide = useWide()
  const hidden = value ? cleanLayout(value).hidden : []
  return (
    <section className="card">
      <div className="reset-head">
        <h2>Sheet layout</h2>
        <button type="button" className="reset" disabled={!value} aria-label="Reset sheet layout" title={value ? 'Put every section back where it started' : 'This is the usual layout'} onClick={() => onChange(undefined)}>↺ Reset</button>
      </div>
      <div className="lay-card">
        <LayoutPicture layout={cleanLayout(value)} />
        <div>
          <p className="muted small">Move each section of the sheet where you want it, make it wider, narrower, taller or shorter, or hide it. You can start from a template. On small screens the sections are stacked instead.</p>
          {hidden.length > 0 && <p className="small">Hidden: {hidden.map((id) => sectionInfo(id).name).join(', ')}.</p>}
          <button className="on" disabled={!wide} onClick={() => setOpen(true)}>Edit layout</button>
          {!wide && <p className="muted small">Open this in a wider window to edit the layout.</p>}
        </div>
      </div>
      {open && wide && <LayoutEditor value={value} onChange={onChange} sample={sample} settings={settings} onClose={() => setOpen(false)} />}
    </section>
  )
}

function LayoutPicture({ layout }: { layout: Arrangement }) {
  const height = (id: string) => roughHeight(layout.items.find((i) => i.id === id)!, layout)
  const { top, total } = pack(layout, height), col = 1260 / COLS
  return (
    <svg className="lay-pic" preserveAspectRatio="xMinYMin" viewBox={`-4 -4 1256 ${Math.max(200, total) + 8}`} aria-hidden="true">
      {layout.items.filter((i) => !layout.hidden.includes(i.id)).map((p) => (
        <g key={p.id}><title>{sectionInfo(p.id).name}</title><rect x={p.x * col} y={top[p.id]} width={p.w * col - 12} height={height(p.id)} rx="14" /></g>
      ))}
    </svg>
  )
}

const noRolls: Roller = { mode: 'normal', roll: () => {}, rollNow: () => {}, prepare: () => {}, push: () => {} }
const LOOKING = { readOnly: true, hidden: [] }

/** The whole sheet, filled in, with every section ready to drag. Changes are kept as they're made, like the other display settings. */
function LayoutEditor({ value, onChange, sample, settings, onClose }: { value: SheetLayout | undefined; onChange: Set; sample: LayoutSample; settings: CharacterSettings; onClose: () => void }) {
  const box = useRef<HTMLDialogElement>(null)
  const [past, setPast] = useState<(SheetLayout | undefined)[]>([])
  const { char, reg } = sample
  const view = useMemo(() => viewFor(reg, settingsOf(char, reg)), [char, reg])
  const comp = useMemo(() => paintSheet(compute(char, view), settings), [char, view, settings])
  const layout = cleanLayout(value)
  const [templates, setTemplates] = useState(false), using = templateOf(layout)
  const change: Set = (l) => { setPast((p) => [...p, value]); onChange(l) }
  useLayoutEffect(() => {
    const d = box.current!, root = document.documentElement, was = root.style.overflow
    d.showModal(); root.style.overflow = 'hidden'
    return () => { root.style.overflow = was; d.close() }
  }, [])
  return (
    <dialog ref={box} className="lay-edit" aria-label="Edit the sheet layout" onCancel={(e) => { e.preventDefault(); onClose() }}>
      <header>
        <div>
          <h2>Sheet layout</h2>
          <p className="muted small">Drag a section to move it, or its edges to resize it. Click one for more choices. Sections slide up to fill the space above them.</p>
        </div>
        <div className="row wrap">
          <button aria-expanded={templates} onClick={() => setTemplates(!templates)}>Templates {templates ? '▴' : '▾'}</button>
          <button disabled={!past.length} onClick={() => { onChange(past.at(-1)); setPast((p) => p.slice(0, -1)) }}>↶ Undo</button>
          <button disabled={!value} onClick={() => change(undefined)}>↺ Reset</button>
          <button className="on" onClick={onClose}>Done</button>
        </div>
        {templates && (
          <div className="lay-templates" role="group" aria-label="Templates">
            {TEMPLATES.map((t) => (
              <button key={t.id} className={`lay-template ${using === t ? 'on' : ''}`} aria-pressed={using === t} onClick={() => { if (using !== t) change(switchTo(layout, t.layout)) }}>
                <LayoutPicture layout={t.layout} /><span><strong>{t.name}</strong><small>{t.about}</small></span>
              </button>
            ))}
            {layout.mine?.map((l, i) => (
              <button key={`mine-${i}`} className="lay-template" onClick={() => change(switchTo(layout, l))}>
                <LayoutPicture layout={l} /><span><strong>{i ? `Your layout ${i + 1}` : 'Your layout'}</strong><small>{i ? 'An earlier one of yours.' : 'The last one you made yourself.'}</small></span>
              </button>
            ))}
          </div>
        )}
        {layout.hidden.length > 0 && (
          <div className="lay-hidden"><span className="muted small">Hidden sections:</span>
            {SHEET_SECTIONS.filter((s) => layout.hidden.includes(s.id)).map((s) => <button key={s.id} className="small" onClick={() => change(setHidden(layout, s.id, false))}>+ {s.name}</button>)}
          </div>
        )}
      </header>
      <div className="lay-scroll">
        <div className="lay-page">
          <AccessCtx.Provider value={LOOKING}>
            <RichCtx.Provider value={{ reg: view, comp, bookText: !settings.liveValues }}>
              <SheetTab char={char} update={() => {}} reg={view} comp={comp} roller={noRolls} arrange={{ layout, onChange: change }} />
            </RichCtx.Provider>
          </AccessCtx.Provider>
        </div>
      </div>
    </dialog>
  )
}
