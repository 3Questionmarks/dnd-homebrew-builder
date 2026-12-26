import { useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { moved } from '../music/order'

const EDGE = 36
/** Things put in order by dragging them, with a mouse or a finger, or with the arrow keys. `ids`: them in the order to show. Give each one `item(id)`
 * and a `grip(id, name)`, inside an element with `data-sorts`. `put` saves the new order. */
export function useSort(ids: string[], put: (ids: string[]) => Promise<unknown>) {
  const [drag, setDrag] = useState<{ id: string; ids: string[] } | null>(null), [sent, setSent] = useState<string[] | null>(null)
  // until it's saved it's shown as it will be, without what has gone meanwhile
  const shown = drag?.ids ?? (sent ? [...sent.filter((x) => ids.includes(x)), ...ids.filter((x) => !sent.includes(x))] : ids)
  const drop = (to: string[]) => {
    if (to.join() === ids.join()) return
    setSent(to); void put(to).finally(() => setSent(null))
  }
  const down = (id: string) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button || sent) return
    const box = e.currentTarget.closest<HTMLElement>('[data-sorts]')!, view = box.ownerDocument.defaultView!
    let now = shown, x = e.clientX, y = e.clientY
    e.preventDefault(); setDrag({ id, ids: now })
    const at = () => {
      const over = box.ownerDocument.elementFromPoint(x, y)?.closest<HTMLElement>('[data-sort]')
      if (!over || !box.contains(over) || over.dataset.sort === id) return
      const to = now.indexOf(over.dataset.sort!), r = over.getBoundingClientRect(), after = to > now.indexOf(id)
      if (to < 0 || (after ? y < r.top + r.height / 2 : y > r.top + r.height / 2)) return // only once it's past its middle, or two of different heights would swap for ever
      now = moved(now, id, to); setDrag({ id, ids: now })
    }
    // held near the edge of what scrolls, it scrolls on
    let scrolls: HTMLElement | null = box
    while (scrolls && !(scrolls.scrollHeight > scrolls.clientHeight + 1 && /auto|scroll/.test(view.getComputedStyle(scrolls).overflowY))) scrolls = scrolls.parentElement
    const timer = setInterval(() => {
      const r = scrolls?.getBoundingClientRect(), top = Math.max(0, r?.top ?? 0), bottom = Math.min(view.innerHeight, r?.bottom ?? view.innerHeight), by = y < top + EDGE ? -8 : y > bottom - EDGE ? 8 : 0
      if (by) { (scrolls ?? view).scrollBy(0, by); at() }
    }, 16)
    const move = (m: PointerEvent) => { x = m.clientX; y = m.clientY; at() }
    const end = (m: Event) => {
      clearInterval(timer); view.removeEventListener('pointermove', move); view.removeEventListener('pointerup', end); view.removeEventListener('pointercancel', end)
      setDrag(null); if (m.type === 'pointerup') drop(now)
    }
    view.addEventListener('pointermove', move); view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end)
  }
  const key = (id: string) => (e: KeyboardEvent<HTMLElement>) => {
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0, el = e.currentTarget
    if (!by || sent) return
    e.preventDefault(); drop(moved(shown, id, shown.indexOf(id) + by)); requestAnimationFrame(() => el.focus())
  }
  return {
    ids: shown,
    item: (id: string) => ({ 'data-sort': id, 'data-dragging': drag?.id === id || undefined }),
    grip: (id: string, name: string) => <button type="button" className="sort-grip" aria-label={`Move ${name}, with the arrow keys or by dragging`} title="Drag to reorder" onPointerDown={down(id)} onKeyDown={key(id)}>⠿</button>,
  }
}
