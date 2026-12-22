import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Quest } from '../engine/types'

const W = 180, H = 70, GX = 70, GY = 22

/** The quests joined to this one (led from / led to / part of), or every quest. */
function lineOf(qs: Quest[], focus?: string): Quest[] {
  if (!focus) return qs
  const byId = new Map(qs.map((q) => [q.id, q]))
  const seen = new Set<string>([focus]), todo = [focus]
  while (todo.length) {
    const id = todo.pop()!, q = byId.get(id)
    const near = [...(q?.ledFrom ?? []), ...(q?.parent ? [q.parent] : []), ...qs.filter((x) => x.parent === id || x.ledFrom?.includes(id)).map((x) => x.id)]
    for (const n of near) if (byId.has(n) && !seen.has(n)) { seen.add(n); todo.push(n) }
  }
  return qs.filter((q) => seen.has(q.id))
}

const STATUS: Record<Quest['status'], string> = { active: 'Active', done: 'Completed', failed: 'Failed', abandoned: 'Abandoned' }

/** A diagram of a questline: earlier quests on the left, what they led to on the right; part quests before their main quest (dashed). */
export function QuestLine({ quests, focus, tagColor, onOpen, onClose }: {
  quests: Quest[]; focus?: string; tagColor: (t: string) => string; onOpen: (id: string) => void; onClose: () => void
}) {
  const [zoom, setZoom] = useState(1)
  const qs = lineOf(quests, focus)
  const ids = new Set(qs.map((q) => q.id))
  // edges in story order: earlier → later
  const edges: { a: string; b: string; part: boolean }[] = []
  for (const q of qs) {
    for (const f of q.ledFrom ?? []) if (ids.has(f)) edges.push({ a: f, b: q.id, part: false })
    if (q.parent && ids.has(q.parent)) edges.push({ a: q.id, b: q.parent, part: true })
  }
  // column = longest path from a start (capped, in case links ever loop)
  const col = new Map(qs.map((q) => [q.id, 0]))
  for (let i = 0; i < qs.length; i++) for (const e of edges) col.set(e.b, Math.max(col.get(e.b)!, Math.min(qs.length, col.get(e.a)! + 1)))
  const cols: Quest[][] = []
  for (const q of qs) (cols[col.get(q.id)!] ??= []).push(q)
  const pos = new Map<string, { x: number; y: number }>()
  cols.forEach((c, i) => c?.forEach((q, j) => pos.set(q.id, { x: 20 + i * (W + GX), y: 20 + j * (H + GY) })))
  const width = 40 + cols.length * (W + GX) - GX, height = 40 + Math.max(1, ...cols.map((c) => c?.length ?? 0)) * (H + GY)
  return createPortal(
    <div className="sd-backdrop" onClick={onClose}>
      <div className="paint qline-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Questline">
        <div className="row" style={{ alignItems: 'center' }}>
          <h3 style={{ margin: 0, flex: 1 }}>{focus ? 'Questline' : 'All quests'}</h3>
          <span className="muted small">— led to · - - part of</span>
          <button onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))} aria-label="Zoom out">−</button>
          <span className="small">{Math.round(zoom * 100)}%</span>
          <button onClick={() => setZoom((z) => Math.min(2, z + 0.2))} aria-label="Zoom in">+</button>
          <button className="linkish" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {qs.length === 0 ? <p className="muted">No quests yet.</p> : (
          <div className="qline-scroll">
            <div className="qline" style={{ width: width * zoom, height: height * zoom }}>
              <div style={{ width, height, transform: `scale(${zoom})`, transformOrigin: '0 0', position: 'relative' }}>
                <svg width={width} height={height} className="qline-svg">
                  <defs><marker id="qarrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="var(--muted)" /></marker></defs>
                  {edges.map((e, i) => {
                    const a = pos.get(e.a)!, b = pos.get(e.b)!
                    const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2, mx = (x1 + x2) / 2
                    // a link that skips columns runs along the gap under the boxes, so it never passes behind one
                    const yg = Math.max(a.y, b.y) + H + GY / 2, k = GX / 2
                    const d = x2 - x1 > GX + 1
                      ? `M${x1},${y1} C${x1 + k},${y1} ${x1 + k},${yg} ${x1 + GX},${yg} L${x2 - GX},${yg} C${x2 - k},${yg} ${x2 - k},${y2} ${x2 - 2},${y2}`
                      : `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}`
                    return <path key={i} d={d} fill="none" stroke="var(--muted)" strokeWidth={2} strokeDasharray={e.part ? '6 5' : undefined} markerEnd="url(#qarrow)" />
                  })}
                </svg>
                {qs.map((q) => { const p = pos.get(q.id)!; return (
                  <button key={q.id} className={`qline-box ${q.status} ${q.id === focus ? 'focus' : ''}`} style={{ left: p.x, top: p.y, width: W, height: H }} onClick={() => { onOpen(q.id); onClose() }}>
                    <b>{q.name || 'Untitled quest'}</b>
                    <span className="small">{STATUS[q.status]}</span>
                    {!!q.tags?.length && <span className="q-tags">{q.tags.map((t) => <span key={t} className="q-tag" style={{ '--tag': tagColor(t) } as React.CSSProperties}>{t}</span>)}</span>}
                  </button>
                ) })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>, document.body)
}
