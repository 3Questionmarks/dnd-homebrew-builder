import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent, type PointerEvent, type ReactNode } from 'react'
import { inBody } from './InBody'

// A tooltip with rules text in it, which works as it does on the sheet: the pointer can go onto it to hover keywords
// and click rolls. Plain ones are floatTips.ts.

const WAIT = 220, LINGER = 300

/** `tip(key)` goes on what has the tooltip, and `layer` has to be shown. `body` says what's in it. */
export function useRichTip(body: (key: string) => ReactNode) {
  const [at, setAt] = useState<{ key: string; el: HTMLElement } | null>(null), timer = useRef(0)
  const go = (next: typeof at, wait: number) => { clearTimeout(timer.current); timer.current = window.setTimeout(() => setAt(next?.el.isConnected ? next : null), wait) }
  const stay = () => clearTimeout(timer.current)
  const shut = useCallback(() => { clearTimeout(timer.current); setAt(null) }, [])
  useEffect(() => stay, [])
  const tip = (key: string) => ({
    onPointerEnter: (e: PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'touch' || e.buttons) return
      // one that's open stays long enough to cross something else on the way to it
      if (at?.el === e.currentTarget) stay(); else go({ key, el: e.currentTarget }, at ? LINGER : WAIT)
    },
    onPointerLeave: () => go(null, at ? LINGER : 0),
    onFocus: (e: FocusEvent<HTMLElement>) => { if (e.currentTarget.matches(':focus-visible')) go({ key, el: e.currentTarget }, WAIT) },
    onBlur: () => go(null, LINGER),
  })
  const inside = at && body(at.key)
  return { tip, shut, layer: at && inside ? inBody(<Tip key={at.key} el={at.el} stay={stay} leave={() => go(null, LINGER)} shut={shut}>{inside}</Tip>) : null }
}

function Tip({ el, stay, leave, shut, children }: { el: HTMLElement; stay: () => void; leave: () => void; shut: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  // beside what it's about, on whichever side has room
  useLayoutEffect(() => {
    const b = box.current!, win = el.ownerDocument.defaultView!
    if (!el.isConnected) { shut(); return }
    const r = el.getBoundingClientRect(), above = r.top - 16, under = win.innerHeight - r.bottom - 16
    b.style.maxHeight = ''
    const below = b.offsetHeight <= under || under >= above, room = Math.max(below ? under : above, 80)
    b.style.maxHeight = `${room}px`
    b.style.left = `${Math.max(8, Math.min(r.left + r.width / 2 - b.offsetWidth / 2, win.innerWidth - b.offsetWidth - 8))}px`
    b.style.top = `${Math.max(4, below ? Math.min(r.bottom + 8, win.innerHeight - b.offsetHeight - 4) : r.top - 8 - b.offsetHeight)}px`
    b.dataset.side = below ? 'below' : 'above'
  })
  useEffect(() => {
    const doc = el.ownerDocument, win = doc.defaultView!
    const off = (e: Event) => { if (!box.current?.contains(e.target as Node)) shut() }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') shut() }
    doc.addEventListener('pointerdown', off, true); doc.addEventListener('scroll', off, true); doc.addEventListener('keydown', key); win.addEventListener('blur', shut)
    return () => { doc.removeEventListener('pointerdown', off, true); doc.removeEventListener('scroll', off, true); doc.removeEventListener('keydown', key); win.removeEventListener('blur', shut) }
  }, [el, shut])
  return <div ref={box} className="ttip rich-tip" role="tooltip" onPointerEnter={stay} onPointerLeave={leave}>{children}</div>
}

/** How one is laid out: what it is, then lines about it now, its text, and where it's from. */
export function TipCard({ name, sub, lines, text, from, note }: { name: ReactNode; sub?: string; lines?: ReactNode[]; text?: ReactNode; from?: ReactNode; /** greyed at the bottom */ note?: string | false }) {
  return <>
    <div className="ttip-head"><strong>{name}</strong>{sub && <span className="ttip-sub">{sub}</span>}</div>
    {lines?.filter(Boolean).map((l, i) => <div key={i} className="ttip-body">{l}</div>)}
    {text && <div className="ttip-body rich-tip-text">{text}</div>}
    {(from || note) && <div className="ttip-src ttip-foot">{from && <span>{from}</span>}{note && <span>{note}</span>}</div>}
  </>
}
