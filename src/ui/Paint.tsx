import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const COLORS = ['#000000', '#ffffff', '#9a8f80', '#d9534f', '#e0b440', '#5fae5f', '#4a90d9', '#a66bd6', '#8b5a2b']

/** A simple paint tool: brush, eraser, colours, sizes, fill, undo. Opens on a picture to edit it, or a blank page. */
export function Paint({ start, marking, onSave, onClose }: { start?: string; /** drawing on a screenshot: in red, with nothing that would paint it over */ marking?: boolean; onSave: (dataUrl: string) => void; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [color, setColor] = useState(marking ? '#d9534f' : '#000000')
  const [size, setSize] = useState(marking ? 10 : 6)
  const [tool, setTool] = useState<'brush' | 'eraser'>('brush')
  const undo = useRef<ImageData[]>([])
  const drawing = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const c = ref.current!, g = c.getContext('2d')!
    if (start) {
      const img = new Image()
      img.onload = () => { c.width = img.width; c.height = img.height; g.drawImage(img, 0, 0) }
      img.src = start
    } else { c.width = 800; c.height = 500; g.fillStyle = '#ffffff'; g.fillRect(0, 0, c.width, c.height) }
  }, [start])

  const pos = (e: React.PointerEvent) => { const c = ref.current!, r = c.getBoundingClientRect(); return { x: ((e.clientX - r.left) * c.width) / r.width, y: ((e.clientY - r.top) * c.height) / r.height } }
  const line = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const g = ref.current!.getContext('2d')!
    g.strokeStyle = tool === 'eraser' ? '#ffffff' : color; g.lineWidth = size; g.lineCap = 'round'; g.lineJoin = 'round'
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke()
  }
  const snapshot = () => { const c = ref.current!; undo.current = [...undo.current.slice(-19), c.getContext('2d')!.getImageData(0, 0, c.width, c.height)] }
  const down = (e: React.PointerEvent) => { (e.target as Element).setPointerCapture(e.pointerId); snapshot(); const p = pos(e); drawing.current = p; line(p, p) }
  const move = (e: React.PointerEvent) => { if (!drawing.current) return; const p = pos(e); line(drawing.current, p); drawing.current = p }
  const up = () => { drawing.current = null }
  const back = () => { const d = undo.current.pop(); if (d) ref.current!.getContext('2d')!.putImageData(d, 0, 0) }
  const fill = (c: string) => { snapshot(); const cv = ref.current!, g = cv.getContext('2d')!; g.fillStyle = c; g.fillRect(0, 0, cv.width, cv.height) }

  return createPortal(
    <div className="sd-backdrop paint-backdrop" onClick={onClose}>
      <div className="paint" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Draw">
        <div className="paint-tools">
          {!marking && <span className="seg">
            <button className={tool === 'brush' ? 'on' : ''} onClick={() => setTool('brush')}>Brush</button>
            <button className={tool === 'eraser' ? 'on' : ''} onClick={() => setTool('eraser')}>Eraser</button>
          </span>}
          {COLORS.map((c) => <button key={c} className={`jr-color ${color === c && tool === 'brush' ? 'sel' : ''}`} style={{ background: c }} title={c} onClick={() => { setColor(c); setTool('brush') }} />)}
          <label className="jr-color jr-pick" title="Any colour"><input type="color" value={color} onChange={(e) => { setColor(e.target.value); setTool('brush') }} />+</label>
          <label className="small row tight">Size <input type="range" min={1} max={60} value={size} onChange={(e) => setSize(+e.target.value)} /> {size}</label>
          <button onClick={back} title="Undo">↶ Undo</button>
          {!marking && <><button onClick={() => fill(color)} title="Fill the page with the colour">Fill</button>
            <button onClick={() => fill('#ffffff')}>Clear</button></>}
        </div>
        <canvas ref={ref} className="paint-canvas" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
        <div className="row mt">
          <button className="primary" onClick={() => onSave(ref.current!.toDataURL('image/png'))}>Save drawing</button>
          <button onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>, document.body)
}
