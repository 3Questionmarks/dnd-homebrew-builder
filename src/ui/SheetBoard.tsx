import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type React from 'react'
import { ABILITY_W, COLS, GAP, LAYOUT_MIN, LIST_H, evenCols, pack, place, sectionInfo, setHidden, step, type SectionPlace, type SheetLayout } from '../engine/sheetLayout'

const query = () => window.matchMedia(`(min-width: ${LAYOUT_MIN}px)`)
/** Is the window wide enough for a layout of its own? Narrower ones stack the sections. */
export const useWide = () => useSyncExternalStore((f) => { const q = query(); q.addEventListener('change', f); return () => q.removeEventListener('change', f) }, () => query().matches)

type Edge = 'move' | 'left' | 'right' | 'bottom' | 'corner'
interface Drag { id: string; edge: Edge; /** pointer and scroll when it started */ px: number; py: number; start: SectionPlace; top: number; tall: number; from: SheetLayout; /** where the section is held, for a move */ at?: { left: number; top: number } }

/** The combat boxes keep the styles they have in the usual layout. */
const COMBAT = new Set(['initiative', 'ac', 'defenses', 'conditions'])
const HEIGHT_STEP = 8

/**
 * The sheet's sections placed by a layout: across by columns, down by how tall each one turns out to be.
 * With onChange, sections can be dragged by their middle to move and by their edges to resize.
 */
export function SheetBoard({ sections, abilities, layout, onChange }: { /** how many ability scores there are */ abilities: number; sections: Record<string, React.ReactNode>; layout: SheetLayout; onChange?: (l: SheetLayout) => void }) {
  const board = useRef<HTMLDivElement>(null), boxes = useRef(new Map<string, HTMLDivElement>())
  const [width, setWidth] = useState(0), [heights, setHeights] = useState<Record<string, number>>({})
  // what's shown while dragging; it's only saved on letting go
  const [draft, setDraft] = useState<SheetLayout | null>(null), [drag, setDrag] = useState<Drag | null>(null)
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
      if (d.edge === 'bottom' || (d.edge === 'corner' && Math.abs(dy) >= HEIGHT_STEP)) next.h = Math.max(limits.minH, Math.round((d.tall + dy) / HEIGHT_STEP) * HEIGHT_STEP)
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
    setDrag({ id: p.id, edge, px: e.clientX, py: y, start: p, top: top[p.id], tall: height(p.id), from: layout })
  }
  const keys = (p: SectionPlace) => (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || !e.key.startsWith('Arrow')) return
    e.preventDefault()
    const across = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0, down = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    const put = (n: SectionPlace) => onChange?.(place(layout, n, top[p.id], height))
    if (e.shiftKey) put(across ? { ...p, w: Math.min(COLS - p.x, p.w + across) } : { ...p, h: (p.h ?? height(p.id)) + down * HEIGHT_STEP * 2 })
    else if (across) put({ ...p, x: across < 0 ? Math.ceil(p.x) - 1 : Math.floor(p.x) + 1 })
    else onChange?.(step(layout, p.id, down as -1 | 1))
  }

  // dragging must not reorder the page's elements, so the editor keeps them in one order
  const order = onChange ? [...shown].sort((a, b) => a.id.localeCompare(b.id)) : shown
  return (
    <div ref={board} className={`sheet-board ${onChange ? 'arranging' : ''} ${drag ? 'dragging' : ''}`} style={{ height: total }}>
      {drag?.at && (() => {
        const p = live.items.find((i) => i.id === drag.id)!
        return <div className="sb-ghost" style={{ left: p.x * col, top: top[p.id], width: p.w * col - GAP, height: height(p.id) }} />
      })()}
      {order.map((p) => {
        const s = sectionInfo(p.id), held = drag?.id === p.id, w = p.w * col - GAP
        const tall = s.kind === 'list' ? { height: p.h ?? LIST_H } : p.h === undefined ? {} : s.kind === 'box' ? { minHeight: p.h } : { height: p.h }
        return (
          <div key={p.id} ref={(el) => { if (el) boxes.current.set(p.id, el); else boxes.current.delete(p.id) }}
            className={`sb-item sb-${p.id} sb-${s.kind} ${p.h !== undefined ? 'sb-set' : ''} ${p.id === 'hp' && w < 250 ? 'sb-slim' : ''} ${held ? 'held' : ''}`}
            style={{ left: p.x * col, top: top[p.id], width: w, ...tall, ...(held && drag.at) }}>
            <div className={`sb-in ${COMBAT.has(p.id) ? 's2-combat' : s.kind === 'box' && p.id !== 'head' ? 's2-top' : ''}`} inert={!!onChange || undefined}
              style={p.id === 'abilities' ? { gridTemplateColumns: `repeat(${evenCols(abilities, w, ABILITY_W, 7)}, minmax(0, 1fr))` } : undefined}>{sections[p.id]}</div>
            {onChange && (
              <div className="sb-edit" tabIndex={0} role="group" aria-label={`${s.name}. Arrow keys move it, Shift and arrow keys resize it.`} onPointerDown={grab(p, 'move')} onKeyDown={keys(p)}>
                <span className="sb-bar">
                  <span className="sb-name" title={s.name}>{s.name}</span>
                  {p.h !== undefined && <button title="As tall as what's in it" aria-label={`Fit the height of ${s.name} to its content`} onPointerDown={(e) => e.stopPropagation()} onClick={() => { const { h: _h, ...auto } = p; void _h; onChange(place(layout, auto, top[p.id], height)) }}>↕ Fit</button>}
                  <button title="Hide this section" aria-label={`Hide ${s.name}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => onChange(setHidden(layout, p.id, true))}>✕</button>
                </span>
                {(['left', 'right', 'bottom', 'corner'] as const).map((edge) => <span key={edge} className={`sb-edge ${edge}`} onPointerDown={grab(p, edge)} />)}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
