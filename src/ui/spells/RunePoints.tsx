import { useRef, useState } from 'react'
import { RUNE_N, runePoints, type RuneStyle } from '../../engine/runes'
import type { SpellDef } from '../../engine/types'
import { SpellRune } from './SpellMark'

const FIREBALL = { id: 'fireball', name: 'Fireball', level: 3, school: 'evocation', range: '150 feet', area: '20-foot Sphere', types: ['fire'] } as unknown as SpellDef
const STARTS: [Exclude<RuneStyle['base'], 'custom'>, string][] = [['circle', 'Circle'], ['semicircle', 'Half circle'], ['quarter', 'Quarter circle'], ['chalice', 'Curve'], ['spiral', 'Spiral']]
const snap = (v: number, on: boolean) => (on ? Math.round(v * 10) / 10 : Math.round(v * 1000) / 1000)

/** A custom layout: drag each point where it goes. Saved when it's let go; numbered so the order shows. */
export function PointEditor({ style, onChange }: { style: RuneStyle; onChange: (points: [number, number][]) => void }) {
  const saved = style.points?.length === RUNE_N ? style.points : runePoints('circle')
  const [moving, setMoving] = useState<{ i: number; pts: [number, number][] } | null>(null)
  const [grid, setGrid] = useState(false)
  const svg = useRef<SVGSVGElement>(null)
  const pts = moving?.pts ?? saved
  const at = (e: React.PointerEvent): [number, number] | null => {
    const m = svg.current?.getScreenCTM()
    if (!m) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return [Math.max(-1, Math.min(1, snap(p.x, grid))), Math.max(-1, Math.min(1, snap(p.y, grid)))]
  }
  const move = (e: React.PointerEvent) => {
    if (!moving) return
    const p = at(e)
    if (p) setMoving({ i: moving.i, pts: moving.pts.map((q, j) => (j === moving.i ? p : q)) })
  }
  const drop = () => { if (moving) onChange(moving.pts); setMoving(null) }
  return <div className="rune-points">
    <div className="rune-points-pad">
      <SpellRune def={FIREBALL} style={{ ...style, points: pts }} className="rune-points-back" />
      <svg ref={svg} viewBox="-1.18 -1.18 2.36 2.36" className="rune-points-handles" onPointerMove={move} onPointerUp={drop} onPointerCancel={drop} role="group" aria-label="Points: drag to move">
        {grid && <g className="rune-grid">{Array.from({ length: 21 }, (_, k) => { const v = -1 + k / 10; return <g key={k}><line x1={v} x2={v} y1={-1} y2={1} /><line y1={v} y2={v} x1={-1} x2={1} /></g> })}</g>}
        {pts.map(([x, y], i) => <g key={i} className={`rune-handle ${moving?.i === i ? 'on' : ''}`} onPointerDown={(e) => { e.preventDefault(); (e.currentTarget.ownerSVGElement ?? e.currentTarget).setPointerCapture?.(e.pointerId); setMoving({ i, pts }) }}>
          <circle cx={x} cy={y} r={0.1} /><text x={x} y={y + 0.035}>{i + 1}</text>
        </g>)}
      </svg>
    </div>
    <div className="rune-points-side">
      <span className="muted small">Start from</span>
      <div className="seg vertical">{STARTS.map(([b, name]) => <button key={b} onClick={() => onChange(runePoints(b))}>{name}</button>)}</div>
      <label className="row tight small"><input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Snap to grid</label>
    </div>
  </div>
}
