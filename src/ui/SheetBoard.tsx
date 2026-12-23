import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type React from 'react'
import { ABILITY_W, COLS, GAP, LAYOUT_MIN, around, evenCols, fullOf, givenHeight, heightFrom, matchWidth, pack, place, sectionInfo, setHidden, step, type SectionPlace, type SheetLayout } from '../engine/sheetLayout'

const query = () => window.matchMedia(`(min-width: ${LAYOUT_MIN}px)`)
/** Is the window wide enough for a layout of its own? Narrower ones stack the sections. */
export const useWide = () => useSyncExternalStore((f) => { const q = query(); q.addEventListener('change', f); return () => q.removeEventListener('change', f) }, () => query().matches)

type Edge = 'move' | 'left' | 'right' | 'bottom' | 'corner'
interface Drag { id: string; edge: Edge; /** pointer and scroll when it started */ px: number; py: number; start: SectionPlace; top: number; tall: number; /** how tall its content is */ content: number; from: SheetLayout; /** where the section is held, for a move */ at?: { left: number; top: number } }

/** The combat boxes keep the styles they have in the usual layout. */
const COMBAT = new Set(['initiative', 'ac', 'defenses', 'conditions'])
const HEIGHT_STEP = 8

/** How tall a section would be with no height set: its content, all of it. */
function contentHeight(el: HTMLElement): number {
  const { height, minHeight } = el.style, was = el.className
  el.style.height = el.style.minHeight = ''; el.className = was.replace('sb-set', '')
  const h = (el.firstElementChild as HTMLElement).scrollHeight
  el.style.height = height; el.style.minHeight = minHeight; el.className = was
  return h
}
/** Give a section a height. A growing one made shorter than its content can only do that by scrolling. */
const tallAs = ({ hAs: _was, ...p }: SectionPlace, h: number, content: number): SectionPlace => {
  void _was
  return { ...p, h, ...(sectionInfo(p.id).kind !== 'box' ? { full: fullOf({ ...p, hAs: _was }) === 'grow' && h >= content ? 'grow' as const : 'scroll' as const } : {}) }
}

/**
 * The sheet's sections placed by a layout: across by columns, down by how tall each one turns out to be.
 * With onChange, sections can be dragged by their middle to move and by their edges to resize.
 */
export function SheetBoard({ sections, abilities, layout, onChange }: { /** how many ability scores there are */ abilities: number; sections: Record<string, React.ReactNode>; layout: SheetLayout; onChange?: (l: SheetLayout) => void }) {
  const board = useRef<HTMLDivElement>(null), boxes = useRef(new Map<string, HTMLDivElement>())
  const [width, setWidth] = useState(0), [heights, setHeights] = useState<Record<string, number>>({})
  // what's shown while dragging; it's only saved on letting go
  const [draft, setDraft] = useState<SheetLayout | null>(null), [drag, setDrag] = useState<Drag | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const live = draft ?? layout
  const col = (width + GAP) / COLS
  const height = (id: string) => heights[id] ?? sectionInfo(id).about
  const { top, total } = pack(live, height)

  const measure = useCallback(() => {
    if (board.current) setWidth(board.current.clientWidth)
    setHeights((old) => {
      const now = Object.fromEntries([...boxes.current].map(([id, el]) => [id, el.offsetHeight]))
      return Object.keys(now).length === Object.keys(old).length && Object.entries(now).every(([k, v]) => old[k] === v) ? old : now
    })
  }, [])
  useLayoutEffect(measure)
  const shown = live.items.filter((i) => !live.hidden.includes(i.id)), ids = shown.map((i) => i.id).sort().join()
  useEffect(() => {
    const ro = new ResizeObserver(measure)
    if (board.current) ro.observe(board.current)
    for (const el of boxes.current.values()) ro.observe(el)
    return () => ro.disconnect()
  }, [ids, measure])

  // the drag follows the pointer anywhere on the page, so its handlers read the latest values from here
  const now = useRef({ drag, draft, col, height, onChange })
  now.current = { drag, draft, col, height, onChange }
  const dragging = !!drag
  useEffect(() => {
    if (!dragging) return
    const scroller = board.current?.closest('.lay-scroll')
    const last = { x: 0, y: 0, moved: false }
    const scrolled = () => scroller?.scrollTop ?? 0
    const follow = () => {
      const { drag: d, col: c, height: h } = now.current
      if (!d || !last.moved) return
      const dx = last.x - d.px, dy = last.y + scrolled() - d.py, s = d.start, cols = Math.round(dx / c)
      const limits = sectionInfo(s.id)
      const at = d.edge === 'move' ? { left: s.x * c + dx, top: d.top + dy } : undefined
      const next: SectionPlace = { ...s }
      if (d.edge === 'move') next.x = Math.round(s.x + cols)
      if (d.edge === 'right' || d.edge === 'corner') next.w = Math.min(COLS, Math.round(s.x + s.w + cols)) - s.x
      if (d.edge === 'left') { next.x = Math.max(0, Math.min(s.x + s.w - limits.minW, Math.round(s.x + cols))); next.w = s.x + s.w - next.x }
      if (d.edge === 'bottom' || (d.edge === 'corner' && Math.abs(dy) >= HEIGHT_STEP)) Object.assign(next, { hAs: undefined }, tallAs(next, Math.max(limits.minH, Math.round((d.tall + dy) / HEIGHT_STEP) * HEIGHT_STEP), d.content))
      setDraft(place(d.from, next, at ? at.top : d.top, h))
      if (at) setDrag((o) => o && { ...o, at })
    }
    const move = (e: PointerEvent) => {
      const d = now.current.drag
      last.x = e.clientX; last.y = e.clientY
      last.moved ||= !!d && Math.hypot(e.clientX - d.px, e.clientY + scrolled() - d.py) > 4
      follow()
    }
    const stop = () => { setDrag(null); setDraft(null) }
    const drop = () => { const { draft: d, onChange: save } = now.current; if (d) save?.(d); stop() }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); stop() } }
    // near the top or bottom, the page scrolls along
    const timer = setInterval(() => {
      if (!scroller || !last.moved) return
      const r = scroller.getBoundingClientRect(), by = last.y < r.top + 50 ? -14 : last.y > r.bottom - 50 ? 14 : 0
      if (!by) return
      const was = scroller.scrollTop
      scroller.scrollTop += by
      if (scroller.scrollTop !== was) follow()
    }, 16)
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', drop); window.addEventListener('pointercancel', stop); window.addEventListener('keydown', esc, true)
    return () => { clearInterval(timer); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', drop); window.removeEventListener('pointercancel', stop); window.removeEventListener('keydown', esc, true) }
  }, [dragging])

  const grab = (p: SectionPlace, edge: Edge) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const y = e.clientY + (board.current?.closest('.lay-scroll')?.scrollTop ?? 0)
    setDrag({ id: p.id, edge, px: e.clientX, py: y, start: p, top: top[p.id], tall: height(p.id), content: contentHeight(boxes.current.get(p.id)!), from: layout })
  }
  const keys = (p: SectionPlace) => (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || !e.key.startsWith('Arrow')) return
    e.preventDefault()
    const across = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, down = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    const put = (n: SectionPlace) => onChange?.(place(layout, n, top[p.id], height))
    if (e.shiftKey) put(across ? { ...p, w: Math.min(COLS - p.x, p.w + across) } : tallAs(p, height(p.id) + down * HEIGHT_STEP * 2, contentHeight(boxes.current.get(p.id)!)))
    else if (across) put({ ...p, x: across < 0 ? Math.ceil(p.x) - 1 : Math.floor(p.x) + 1 })
    else onChange?.(step(layout, p.id, down as -1 | 1))
  }

  // dragging must not reorder the page's elements, so the editor keeps them in one order
  const order = onChange ? [...shown].sort((a, b) => a.id.localeCompare(b.id)) : shown
  const chosen = onChange && shown.find((i) => i.id === picked)
  return (
    <>
    <div ref={board} className={`sheet-board ${onChange ? 'arranging' : ''} ${drag ? 'dragging' : ''}`} style={{ height: total }}>
      {drag?.at && (() => {
        const p = live.items.find((i) => i.id === drag.id)!
        return <div className="sb-ghost" style={{ left: p.x * col, top: top[p.id], width: p.w * col - GAP, height: height(p.id) }} />
      })()}
      {order.map((p) => {
        const s = sectionInfo(p.id), held = drag?.id === p.id, w = p.w * col - GAP
        const given = givenHeight(live, p, height), full = fullOf(p), from = heightFrom(live, p)
        const tall = given === undefined ? {} : full === 'grow' ? { minHeight: given, '--h': `${given}px` } : { height: given }
        return (
          <div key={p.id} ref={(el) => { if (el) boxes.current.set(p.id, el); else boxes.current.delete(p.id) }}
            className={`sb-item sb-${p.id} sb-${s.kind} ${given === undefined ? '' : full === 'grow' ? 'sb-min' : 'sb-set'} ${picked === p.id && onChange ? 'picked' : ''} ${p.id === 'hp' && w < 250 ? 'sb-slim' : ''} ${held ? 'held' : ''}`}
            style={{ left: p.x * col, top: top[p.id], width: w, ...tall, ...(held && drag.at) }}>
            <div className={`sb-in ${COMBAT.has(p.id) ? 's2-combat' : s.kind === 'box' && p.id !== 'head' ? 's2-top' : ''}`} inert={!!onChange || undefined}
              style={p.id === 'abilities' ? { gridTemplateColumns: `repeat(${evenCols(abilities, w, ABILITY_W, 7)}, minmax(0, 1fr))` } : undefined}>{sections[p.id]}</div>
            {onChange && (
              <div className="sb-edit" tabIndex={0} role="group" aria-label={`${s.name}. Arrow keys move it, Shift and arrow keys resize it.`} onFocus={() => setPicked(p.id)} onPointerDown={grab(p, 'move')} onKeyDown={keys(p)}>
                <span className="sb-bar">
                  <span className="sb-name" title={s.name}>{s.name}</span>
                  <button title="Hide this section" aria-label={`Hide ${s.name}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => onChange(setHidden(layout, p.id, true))}>✕</button>
                </span>
                {(s.kind !== 'box' || from) && <span className="sb-how">{[from && `As tall as ${sectionInfo(from).name}`, s.kind !== 'box' && (full === 'grow' ? '↧ Grows' : '⇅ Scrolls')].filter(Boolean).join(' · ')}</span>}
                {(['left', 'right', 'bottom', 'corner'] as const).map((edge) => <span key={edge} className={`sb-edge ${edge}`} onPointerDown={grab(p, edge)} />)}
              </div>
            )}
          </div>
        )
      })}
    </div>
    {onChange && <SectionChoices key={chosen?.id} place={chosen} layout={layout} height={height} change={(p) => onChange(place(layout, p, top[p.id], height))} />}
    </>
  )
}

const SIDES = { above: 'Above', below: 'Below', left: 'To the left', right: 'To the right', other: 'Everything else' } as const

/** The bar at the bottom of the editor: what the picked section does when it's full, and matching its size to another one. */
function SectionChoices({ place: p, layout, height, change }: { place?: SectionPlace; layout: SheetLayout; height: (id: string) => number; change: (p: SectionPlace) => void }) {
  if (!p) return <div className="sb-choices"><span className="muted">Click a section to choose what happens when it's full, or to match its size to another one.</span></div>
  const s = sectionInfo(p.id), full = fullOf(p), from = heightFrom(layout, p), others = around(layout, p.id, height)
  const { h: _h, hAs: _hAs, full: _full, ...auto } = p
  void _h; void _hAs; void _full
  const options = (off: (id: string) => string | undefined) => (Object.keys(SIDES) as (keyof typeof SIDES)[]).map((side) => {
    const list = others.filter((o) => o.side === side)
    return list.length > 0 && <optgroup key={side} label={SIDES[side]}>{list.map((o) => { const why = off(o.id); return <option key={o.id} value={o.id} disabled={!!why}>{sectionInfo(o.id).name}{why && ` (${why})`}</option> })}</optgroup>
  })
  return (
    <div className="sb-choices" role="group" aria-label={`Choices for ${s.name}`}>
      <strong>{s.name}</strong>
      {s.kind === 'box' ? <span className="muted small">Always shows everything in it</span> : (
        <div className="sb-choice"><span>When it's full</span>
          <span className="seg">
            <button className={full === 'grow' ? 'on' : ''} aria-pressed={full === 'grow'} title="It gets taller to show everything, and pushes down what's under it. Any height you set is its shortest." onClick={() => change({ ...p, full: 'grow' })}>Grow</button>
            <button className={full === 'scroll' ? 'on' : ''} aria-pressed={full === 'scroll'} title="It stays the height you set, with a scroll bar for the rest." onClick={() => change({ ...p, h: p.h ?? height(p.id), full: 'scroll' })}>Scroll</button>
          </span>
        </div>
      )}
      <label className="sb-choice"><span>Same width as</span>
        <select value="" onChange={(e) => change(matchWidth(layout, p.id, e.target.value))}>
          <option value="">Choose a section…</option>
          {options((id) => (layout.items.find((i) => i.id === id)!.w < s.minW ? 'too narrow' : undefined))}
        </select>
      </label>
      <label className="sb-choice"><span>Keep as tall as</span>
        <select value={from ?? ''} onChange={(e) => change(e.target.value ? { ...p, h: height(e.target.value), hAs: e.target.value } : { ...p, h: height(p.id), hAs: undefined })}>
          <option value="">Its own height</option>
          {options((id) => (heightFrom(layout, { ...p, hAs: id }) ? undefined : 'follows this one'))}
        </select>
      </label>
      <button disabled={p.h === undefined && !p.hAs && !p.full} title="Forget the height you set and go back to as tall as its content" onClick={() => change(auto)}>↺ Reset height</button>
    </div>
  )
}
