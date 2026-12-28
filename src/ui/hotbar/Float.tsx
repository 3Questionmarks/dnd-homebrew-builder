import { useRef, useState, type ReactNode } from 'react'
import { hotbarPrefs, setHotbarPrefs, useHotbarPrefs, type PanelAt } from './prefs'
import { pull } from './useDrag'

const LEAST = { w: 220, h: 120 }, KEEP = 48

/** A panel the hotbar opens, which can be moved by its title and made another size from its corner. Where it goes and its size are kept in this browser. Nothing shows while there's nothing in it. */
export function Float({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const saved = useHotbarPrefs().panels?.[id], [now, setNow] = useState<PanelAt | null>(null), ref = useRef<HTMLDivElement>(null)
  const at = now ?? saved ?? {}
  const save = (p: PanelAt | undefined) => { const all = { ...hotbarPrefs().panels }; if (p) all[id] = p; else delete all[id]; setHotbarPrefs({ panels: all }) }
  const view = () => ref.current?.ownerDocument.defaultView ?? window
  // it stays in the window, all of it when it fits
  const inside = (x: number, y: number, w = at.w ?? ref.current?.offsetWidth ?? KEEP, h = at.h ?? ref.current?.offsetHeight ?? KEEP) => {
    const v = view()
    return { x: Math.max(0, Math.min(x, v.innerWidth - Math.min(w, v.innerWidth))), y: Math.max(0, Math.min(y, v.innerHeight - Math.min(h, v.innerHeight))) }
  }
  const move = (e: Parameters<ReturnType<typeof pull>>[0]) => {
    const r = ref.current!.getBoundingClientRect()
    pull((dx, dy, last) => { const p = { ...at, ...inside(r.left + dx, r.top + dy) }; setNow(last ? null : p); if (last) save(p) })(e)
  }
  const size = (e: Parameters<ReturnType<typeof pull>>[0]) => {
    const r = ref.current!.getBoundingClientRect()
    e.stopPropagation()
    pull((dx, dy, last) => { const p = { ...at, w: Math.round(Math.max(LEAST.w, r.width + dx)), h: Math.round(Math.max(LEAST.h, r.height + dy)) }; setNow(last ? null : p); if (last) save(p) })(e)
  }
  const placed = at.x !== undefined && at.y !== undefined, spot = placed ? inside(at.x!, at.y!) : undefined
  return <div ref={ref} className={`hot-side float ${placed ? 'placed' : ''} ${at.w ? 'sized' : ''}`} role="group" aria-label={title}
    style={{ ...(spot ? { left: spot.x, top: spot.y } : {}), ...(at.w ? { width: at.w, height: at.h } : {}) }}>
    <div className="float-bar" onPointerDown={move} title="Drag to move">
      <span>{title}</span>
      {(placed || at.w) && <button type="button" className="linkish" title="Put it back" aria-label={`Put ${title} back`} onPointerDown={(e) => e.stopPropagation()} onClick={() => save(undefined)}>⟲</button>}
    </div>
    <div className="float-body">{children}</div>
    <span className="float-size" onPointerDown={size} title="Drag to change its size" aria-hidden="true" />
  </div>
}
