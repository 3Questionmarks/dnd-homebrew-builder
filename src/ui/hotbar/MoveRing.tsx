import { useEffect, useRef } from 'react'
import { SPEED_NAMES, type Computed } from '../../engine/compute'
import { timesOn } from '../../engine/effects'
import type { Character } from '../../engine/types'
import { moveOf } from '../Economy'

const MOST = 4
/** This turn's movement as a ring that empties, with one more inside it for each Dash. */
export function MoveRing({ char, comp, update }: { char: Character; comp: Computed; update: (fn: (c: Character) => Character) => void }) {
  const { kinds, kind, speed, moved, perFt, unit, left, move } = moveOf(char, comp, update), on = !!char.turnBased
  const rings = Math.min(MOST, 1 + timesOn(char.activeEffects ?? [], 'dashing').length), each = speed / rings, ft = Math.max(0, speed - moved)
  const box = useRef<HTMLDivElement>(null), by = useRef(move)
  useEffect(() => { by.current = (n) => move(moved + n) })
  useEffect(() => {
    const el = box.current!, wheel = (e: WheelEvent) => { e.preventDefault(); by.current(e.deltaY > 0 ? 5 : -5) }
    if (!on) return
    el.addEventListener('wheel', wheel, { passive: false }) // React's own can't stop the page scrolling
    return () => el.removeEventListener('wheel', wheel)
  }, [on])
  return (
    <div className={`hot-move ${on ? '' : 'off'}`}>
      <div className="hot-ring" ref={box} title={on ? `Movement · ${comp.units.distance(speed)}\nScroll to use it or get it back` : `Movement · ${comp.units.distance(speed)}\nIt's counted in turn-based mode`}>
        <svg viewBox="0 0 100 100" aria-hidden="true">{Array.from({ length: rings }, (_, i) => {
          // the innermost ring is the last Dash, and is used first
          const r = 45 - i * 8, round = 2 * Math.PI * r, full = each ? Math.max(0, Math.min(1, (ft - i * each) / each)) : 0
          return <g key={i}><circle cx="50" cy="50" r={r} className="hot-ring-bg" />{full > 0 && <circle cx="50" cy="50" r={r} className="hot-ring-on" strokeDasharray={`${round * full} ${round}`} />}</g>
        })}</svg>
        <label><input type="number" min={0} step={perFt === 1 ? 5 : perFt * 5} disabled={!on} value={left} aria-label="Movement left" onChange={(e) => { if (e.target.value !== '') move(speed - Math.round(+e.target.value / perFt)) }} /><small>{unit}</small></label>
      </div>
      <div className="hot-move-by">
        <button disabled={!on || moved >= speed} aria-label="Use 5 ft of movement" title="Use 5 ft" onClick={() => move(moved + 5)}>−</button>
        {kinds.length > 1 ? <select value={kind} aria-label="Movement type" onChange={(e) => update((c) => ({ ...c, moveKind: e.target.value }))}>{kinds.map((k) => <option key={k.k} value={k.k}>{SPEED_NAMES[k.k]} {comp.units.distance(k.v)}</option>)}</select> : <small>{SPEED_NAMES[kind]}</small>}
        <button disabled={!on || moved <= 0} aria-label="Get 5 ft of movement back" title="Get 5 ft back" onClick={() => move(moved - 5)}>+</button>
      </div>
    </div>
  )
}
