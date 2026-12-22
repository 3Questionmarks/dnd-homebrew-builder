import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

export type CropBox = { x: number; y: number; w: number; h: number } // shares of the original, 0–1

/** Crop a picture. Always shows the original, so a crop can be changed or taken off later. */
export function Crop({ src, start, onApply, onReset, onClose, within }: {
  src: string; start?: CropBox; onApply: (b: CropBox) => void; onReset?: () => void; onClose: () => void
  /** the popup it's opened from, if any: anything outside an open popup is behind it */
  within?: Element | null
}) {
  const [b, setB] = useState<CropBox>(start ?? { x: 0.1, y: 0.1, w: 0.8, h: 0.8 })
  const area = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    if (!within) return
    // Escape closes the crop, not the popup under it
    const esc = (e: Event) => { e.preventDefault(); e.stopPropagation(); close.current() }
    window.addEventListener('cancel', esc, true)
    return () => window.removeEventListener('cancel', esc, true)
  }, [within])
  const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v))
  const at = (e: { clientX: number; clientY: number }) => {
    const r = area.current!.getBoundingClientRect()
    return { x: clamp((e.clientX - r.left) / r.width), y: clamp((e.clientY - r.top) / r.height) }
  }
  /** mode: move the box, a corner, or draw a new box */
  const drag = (e: React.PointerEvent, mode: 'move' | 'nw' | 'ne' | 'sw' | 'se' | 'new') => {
    e.preventDefault(); e.stopPropagation()
    const p0 = at(e), b0 = { ...b }
    const mv = (ev: PointerEvent) => {
      const p = at(ev), dx = p.x - p0.x, dy = p.y - p0.y, MIN = 0.03
      if (mode === 'move') setB({ ...b0, x: clamp(b0.x + dx, 0, 1 - b0.w), y: clamp(b0.y + dy, 0, 1 - b0.h) })
      else if (mode === 'new') setB({ x: Math.min(p0.x, p.x), y: Math.min(p0.y, p.y), w: Math.max(MIN, Math.abs(dx)), h: Math.max(MIN, Math.abs(dy)) })
      else {
        let { x, y, w, h } = b0
        const r = x + w, bt = y + h
        if (mode.includes('w')) { x = clamp(b0.x + dx, 0, r - MIN); w = r - x }
        if (mode.includes('e')) w = clamp(b0.w + dx, MIN, 1 - x)
        if (mode.includes('n')) { y = clamp(b0.y + dy, 0, bt - MIN); h = bt - y }
        if (mode.includes('s')) h = clamp(b0.h + dy, MIN, 1 - y)
        setB({ x, y, w, h })
      }
    }
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }
  const pct = (v: number) => `${v * 100}%`
  return createPortal(
    <div className="sd-backdrop paint-backdrop" onClick={onClose}>
      <div className="paint crop" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Crop picture">
        <p className="muted small">Drag the box or its corners, or drag across the picture to start a new box.</p>
        <div className="crop-area" ref={area} onPointerDown={(e) => drag(e, 'new')}>
          <img src={src} alt="" draggable={false} />
          <div className="crop-box" style={{ left: pct(b.x), top: pct(b.y), width: pct(b.w), height: pct(b.h) }} onPointerDown={(e) => drag(e, 'move')}>
            {(['nw', 'ne', 'sw', 'se'] as const).map((c) => <span key={c} className={`img-handle ${c}`} onPointerDown={(e) => drag(e, c)} />)}
          </div>
        </div>
        <div className="paint-tools">
          {onReset && <button onClick={onReset}>Take the crop off</button>}
          <span style={{ flex: 1 }} />
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={() => onApply(b)}>Crop</button>
        </div>
      </div>
    </div>, within ?? document.body)
}

/** Cut a box out of a picture. */
export function cropImage(src: string, b: CropBox): Promise<string> {
  return new Promise((res, rej) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = Math.max(1, Math.round(img.width * b.w)); c.height = Math.max(1, Math.round(img.height * b.h))
      c.getContext('2d')!.drawImage(img, img.width * b.x, img.height * b.y, c.width, c.height, 0, 0, c.width, c.height)
      res(src.startsWith('data:image/jpeg') ? c.toDataURL('image/jpeg', 0.9) : c.toDataURL('image/png'))
    }
    img.onerror = rej
    img.src = src
  })
}
