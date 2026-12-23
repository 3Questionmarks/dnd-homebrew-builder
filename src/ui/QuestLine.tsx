import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Quest } from '../engine/types'
import { linksOf, loopLinks } from '../engine/questLinks'

const W = 180, H = 70, GX = 70, GY = 22

/** The quests joined to this one (led from / led to / part of), or every quest. */
function lineOf(qs: Quest[], focus?: string): Quest[] {
  if (!focus) return qs
  const byId = new Map(qs.map((q) => [q.id, q]))
  const seen = new Set<string>([focus]), todo = [focus]
  while (todo.length) {
    const id = todo.pop()!, q = byId.get(id)
    const near = [...(q ? linksOf(q).map((l) => l.id) : []), ...qs.filter((x) => linksOf(x).some((l) => l.id === id)).map((x) => x.id)]
    for (const n of near) if (byId.has(n) && !seen.has(n)) { seen.add(n); todo.push(n) }
  }
  return qs.filter((q) => seen.has(q.id))
}

const STATUS: Record<Quest['status'], string> = { active: 'Active', done: 'Completed', failed: 'Failed', abandoned: 'Abandoned' }

/** A diagram of a questline: earlier quests on the left, what they led to on the right; part quests before their main quest (dashed). */
export function QuestLine({ quests, focus, tagColor, onOpen, onClose, setLinks, canLink }: {
  quests: Quest[]; focus?: string; tagColor: (t: string) => string; onOpen: (id: string) => void; onClose: () => void
  /** editing links on the map */
  setLinks?: (id: string, links: { id: string; required?: boolean }[]) => void
  /** can `id` link to `to` without making a loop? */
  canLink?: (id: string, to: string) => boolean
}) {
  const [zoom, setZoom] = useState(1)
  const [edit, setEdit] = useState(false)
  const [from, setFrom] = useState<string>()
  const [picked, setPicked] = useState<{ owner: string; to: string; x: number; y: number }>()
  const [msg, setMsg] = useState('')
  const byId = new Map(quests.map((q) => [q.id, q]))
  const nm = (id: string) => byId.get(id)?.name || 'Untitled quest'
  const clickBox = (id: string) => {
    if (edit && from) {
      if (from === id) { setFrom(undefined); return }
      const q = byId.get(id)!
      if (linksOf(q).some((l) => l.id === from)) setMsg(`${nm(id)} is already linked to ${nm(from)}.`)
      else if (canLink && !canLink(id, from)) setMsg(`That would make a loop: ${nm(from)} already comes after ${nm(id)}.`)
      else { setLinks?.(id, [...linksOf(q), { id: from }]); setMsg(`${nm(from)} → ${nm(id)}: linked. Click the line to make it "needed to complete".`) }
      setFrom(undefined); return
    }
    onOpen(id); onClose()
  }
  // while editing, every quest is on the map, so a new link can reach one that isn't in this line yet
  const qs = lineOf(quests, edit ? undefined : focus)
  const ids = new Set(qs.map((q) => q.id))
  // edges in story order: earlier → later
  const loops = loopLinks(quests)
  const edges: { a: string; b: string; part: boolean; owner: string; to: string; loop: boolean }[] = []
  for (const q of qs) {
    for (const l of linksOf(q)) if (ids.has(l.id)) { const loop = loops.has(`${q.id}>${l.id}`); edges.push(l.required ? { a: q.id, b: l.id, part: true, owner: q.id, to: l.id, loop } : { a: l.id, b: q.id, part: false, owner: q.id, to: l.id, loop }) }
  }
  // column = longest path from a start (capped, in case links ever loop)
  const col = new Map(qs.map((q) => [q.id, 0]))
  // links that close a loop don't count for the layout (they're drawn in red, to be removed)
  for (let i = 0; i < qs.length; i++) for (const e of edges) if (!e.loop) col.set(e.b, Math.max(col.get(e.b)!, Math.min(qs.length, col.get(e.a)! + 1)))
  const cols: Quest[][] = []
  for (const q of qs) (cols[col.get(q.id)!] ??= []).push(q)
  const pos = new Map<string, { x: number; y: number }>()
  cols.forEach((c, i) => c?.forEach((q, j) => pos.set(q.id, { x: 60 + i * (W + GX), y: 34 + j * (H + GY) })))
  const width = 100 + cols.length * (W + GX) - GX, height = 54 + Math.max(1, ...cols.map((c) => c?.length ?? 0)) * (H + GY)
  return createPortal(
    <div className="sd-backdrop" onClick={onClose}>
      <div className="paint qline-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Questline">
        <div className="row" style={{ alignItems: 'center' }}>
          <h3 style={{ margin: 0, flex: 1 }}>{focus ? 'Questline' : 'All quests'}</h3>
          <span className="muted small">— led on to · - - needed for</span>
          {setLinks && <button className={edit ? 'on' : ''} onClick={() => { setEdit(!edit); setFrom(undefined); setPicked(undefined); setMsg('') }}>✎ Edit links</button>}
          <button onClick={() => setZoom((z) => Math.max(0.4, z - 0.2))} aria-label="Zoom out">−</button>
          <span className="small">{Math.round(zoom * 100)}%</span>
          <button onClick={() => setZoom((z) => Math.min(2, z + 0.2))} aria-label="Zoom in">+</button>
          <button className="linkish" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {edit && <p className="small muted">{from ? `Now click the quest that ${nm(from)} led on to (or ${nm(from)} again to cancel).` : 'Click ⊕ on a quest, then the quest it led on to, to link them. Click a line to change or remove it. Click a box to open it.'}</p>}
        {msg && <p className="small">{msg}</p>}
        {edges.some((e) => e.loop) && <p className="small bad-text">⚠ Red links make a loop (following them comes back round). {setLinks ? 'Press ✎ Edit links, click one and remove it.' : ''}</p>}
        {qs.length === 0 ? <p className="muted">No quests yet.</p> : (
          <div className="qline-scroll">
            <div className="qline" style={{ width: width * zoom, height: height * zoom }}>
              <div style={{ width, height, transform: `scale(${zoom})`, transformOrigin: '0 0', position: 'relative' }}>
                <svg width={width} height={height} className={`qline-svg ${edit ? 'editing' : ''}`}>
                  <defs><marker id="qarrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="var(--muted)" /></marker></defs>
                  {edges.map((e, i) => {
                    const a = pos.get(e.a)!, b = pos.get(e.b)!
                    const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2
                    // a loop link can point backwards: loop round above the boxes
                    if (x2 <= x1) { const yt = Math.min(a.y, b.y) - GY / 2 + 6; const dd = `M${x1},${y1} C${x1 + 40},${y1} ${x1 + 40},${yt} ${x1},${yt} L${x2},${yt} C${x2 - 40},${yt} ${x2 - 40},${y2} ${x2 - 2},${y2}`
                      return <g key={i}><path d={dd} fill="none" stroke="var(--bad)" strokeWidth={2} strokeDasharray={e.part ? '6 5' : undefined} markerEnd="url(#qarrow)" />
                        {edit && <path d={dd} fill="none" stroke="transparent" strokeWidth={14} className="qline-hit" onClick={(ev) => { ev.stopPropagation(); const r = (ev.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(); setPicked({ owner: e.owner, to: e.to, x: (ev.clientX - r.left) / zoom, y: (ev.clientY - r.top) / zoom }) }} />}</g> }
                    const mx = (x1 + x2) / 2
                    // a link that skips columns runs along the gap under the boxes, so it never passes behind one
                    const yg = Math.max(a.y, b.y) + H + GY / 2, k = GX / 2
                    const d = x2 - x1 > GX + 1
                      ? `M${x1},${y1} C${x1 + k},${y1} ${x1 + k},${yg} ${x1 + GX},${yg} L${x2 - GX},${yg} C${x2 - k},${yg} ${x2 - k},${y2} ${x2 - 2},${y2}`
                      : `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2 - 2},${y2}`
                    const sel = picked?.owner === e.owner && picked.to === e.to
                    return <g key={i}>
                      <path d={d} fill="none" stroke={sel ? 'var(--accent2)' : e.loop ? 'var(--bad)' : 'var(--muted)'} strokeWidth={sel ? 3 : 2} strokeDasharray={e.part ? '6 5' : undefined} markerEnd="url(#qarrow)" />
                      {edit && <path d={d} fill="none" stroke="transparent" strokeWidth={14} className="qline-hit" onClick={(ev) => { ev.stopPropagation(); const r = (ev.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(); setPicked({ owner: e.owner, to: e.to, x: (ev.clientX - r.left) / zoom, y: (ev.clientY - r.top) / zoom }) }} />}
                    </g>
                  })}
                </svg>
                {qs.map((q) => { const p = pos.get(q.id)!; return (
                  <div key={q.id} className={`qline-box ${q.status} ${q.id === focus ? 'focus' : ''} ${from === q.id ? 'from' : ''}`} role="button" tabIndex={0} style={{ left: p.x, top: p.y, width: W, height: H }} onClick={() => clickBox(q.id)}>
                    {edit && <button className="qline-plus" title="Link from this quest" onClick={(ev) => { ev.stopPropagation(); setFrom(q.id); setPicked(undefined); setMsg('') }}>⊕</button>}
                    <b>{q.name || 'Untitled quest'}</b>
                    <span className="small">{STATUS[q.status]}</span>
                    {!!q.tags?.length && <span className="q-tags">{q.tags.map((t) => <span key={t} className="q-tag" style={{ '--tag': tagColor(t) } as React.CSSProperties}>{t}</span>)}</span>}
                  </div>
                ) })}
                {picked && (() => { const o = byId.get(picked.owner); const l = o && linksOf(o).find((x) => x.id === picked.to); if (!o || !l) return null; return (
                  <div className="qline-pop" style={{ left: picked.x, top: picked.y }} onClick={(e) => e.stopPropagation()}>
                    <b className="small">{l.required ? `${nm(o.id)} → needed for ${nm(l.id)}` : `${nm(l.id)} → led on to ${nm(o.id)}`}</b>
                    <label className="q-req"><input type="checkbox" checked={!!l.required} onChange={(e) => setLinks?.(o.id, linksOf(o).map((x) => (x.id === l.id ? { id: x.id, required: e.target.checked || undefined } : x)))} />{nm(o.id)} is needed to complete {nm(l.id)}</label>
                    <div className="row"><button className="danger small" onClick={() => { setLinks?.(o.id, linksOf(o).filter((x) => x.id !== l.id)); setPicked(undefined) }}>Remove link</button><button className="small" onClick={() => setPicked(undefined)}>Done</button></div>
                  </div>) })()}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>, document.body)
}
