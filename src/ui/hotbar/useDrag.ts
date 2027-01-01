import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { Cell, Spot } from '../../engine/hotbar'

export interface Drag { cell: Cell; from?: Spot; x: number; y: number; over?: Spot; /** held there long enough to make a folder */ join: boolean }
const HOLD = 600, FAR = 5
const readSpot = (el?: Element | null): Spot | undefined => {
  const t = el?.closest<HTMLElement>('[data-spot]')?.dataset.spot
  if (!t) return undefined
  const [part, r, c, at] = t.split(',').map(Number)
  return { part, r, c, ...(at === undefined ? {} : { at }) }
}
const same = (a?: Spot, b?: Spot) => a?.part === b?.part && a?.r === b?.r && a?.c === b?.c && a?.at === b?.at

/** Carrying something to a square (an element with data-spot), with a mouse, pen or finger. `done` gets what was carried and where it was let go; `out` says it was off the bar (data-hotbar). */
export function useDrag(done: (d: Drag, out: boolean) => void) {
  const [drag, setDrag] = useState<Drag | null>(null), moved = useRef(false)
  const start = (cell: Cell, from?: Spot) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button) return
    // not a text selection, or the browser's own drag or scroll
    if (e.pointerType === 'mouse') e.preventDefault()
    const doc = e.currentTarget.ownerDocument, view = doc.defaultView!, x0 = e.clientX, y0 = e.clientY
    let now: Drag | null = null, timer = 0
    moved.current = false
    const move = (m: PointerEvent) => {
      if (!now && Math.hypot(m.clientX - x0, m.clientY - y0) < FAR) return
      moved.current = true
      const over = readSpot(doc.elementFromPoint(m.clientX, m.clientY)), stays = same(over, now?.over)
      now = { cell, from, x: m.clientX, y: m.clientY, over, join: stays && !!now?.join }
      if (!stays) { view.clearTimeout(timer); if (over && !same(over, from)) timer = view.setTimeout(() => { if (now) { now = { ...now, join: true }; setDrag(now) } }, HOLD) }
      setDrag(now)
    }
    const end = (m: PointerEvent) => {
      view.clearTimeout(timer)
      view.removeEventListener('pointermove', move); view.removeEventListener('pointerup', end); view.removeEventListener('pointercancel', end)
      setDrag(null)
      if (now && m.type === 'pointerup') done(now, !doc.elementFromPoint(m.clientX, m.clientY)?.closest('[data-hotbar]'))
      // the click that follows letting go is part of the drag
      view.setTimeout(() => { moved.current = false }, 0)
    }
    view.addEventListener('pointermove', move); view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end)
  }
  return { drag, start, /** whether a click is only the end of a drag */ dragged: () => moved.current }
}

/** Follow the pointer until it's let go: how far it went, then once more with `last`. */
export const pull = (go: (dx: number, dy: number, last: boolean) => void) => (e: ReactPointerEvent<HTMLElement>) => {
  if (e.button) return
  const view = e.currentTarget.ownerDocument.defaultView!, x = e.clientX, y = e.clientY
  e.preventDefault()
  const move = (m: PointerEvent) => go(m.clientX - x, m.clientY - y, false)
  const end = (m: PointerEvent) => { view.removeEventListener('pointermove', move); view.removeEventListener('pointerup', end); view.removeEventListener('pointercancel', end); go(m.clientX - x, m.clientY - y, true) }
  view.addEventListener('pointermove', move); view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end)
}
