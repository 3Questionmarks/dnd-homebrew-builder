import { useEffect, useRef, useState } from 'react'
import { fileToDataUrl, getImage, newImageId, putImage, shrinkImage } from '../engine/images'
import { Paint } from './Paint'
import { Crop, cropImage, type CropBox } from './Crop'

const FONTS: [string, string][] = [
  ['Default', 'inherit'], ['Serif', 'Georgia, "Times New Roman", serif'], ['Sans', 'Inter, Arial, sans-serif'],
  ['Handwritten', '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive'], ['Typewriter', '"Courier New", monospace'],
]
// execCommand's font sizes 1–7
const SIZES: [string, string][] = [['Small', '2'], ['Normal', '3'], ['Large', '4'], ['Larger', '5'], ['Huge', '6']]
const COLORS = ['#e8e6e3', '#e0b440', '#d9534f', '#5fae5f', '#4a90d9', '#a66bd6', '#9a8f80']

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
/** Text written before the editor existed is plain: keep its line breaks. */
/** Saved text is html once the editor has touched it (tags or entities such as &nbsp;); older plain text is escaped. */
const isHtml = (v: string) => /<\/?[a-z][^>]*>|&(#\d+|#x[\da-f]+|[a-z]+);/i.test(v)
/** Text saved by an earlier version could have its entities escaped again and again (&amp;amp;nbsp;): undo that. */
const unpile = (v: string) => v.replace(/&(?:amp;)+(nbsp|amp|lt|gt|quot|#\d+|#x[\da-f]+);/gi, '&$1;')
export const asHtml = (v: string) => (!v ? '' : isHtml(v) ? unpile(v) : esc(v).replace(/\n/g, '<br>'))
/** Add a line at the end (the suggestion tables). */
export const appendLine = (v: string, line: string) => `${asHtml(v)}${v.trim() ? '<br>' : ''}${esc(line)}`
/** Plain text of some saved html, e.g. to check for words. */
export const plainText = (v: string) => { const d = document.createElement('div'); d.innerHTML = asHtml(v); return d.textContent ?? '' }

/** Keep the formatting, drop anything that could run, and leave pictures as references (they're kept elsewhere). */
function clean(root: HTMLElement) {
  const d = root.cloneNode(true) as HTMLElement
  d.querySelectorAll('script, style, iframe, object, embed').forEach((n) => n.remove())
  d.querySelectorAll('*').forEach((n) => {
    for (const a of [...n.attributes]) if (/^on/i.test(a.name) || /javascript:/i.test(a.value)) n.removeAttribute(a.name)
  })
  d.querySelectorAll('img[data-img]').forEach((n) => { n.removeAttribute('src'); n.classList.remove('sel') })
  return d.innerHTML
}

/** Show the pictures a piece of text refers to. */
function hydrate(root: HTMLElement, done?: () => void) {
  root.querySelectorAll<HTMLImageElement>('img[data-img]').forEach(async (img) => {
    const src = await getImage(img.dataset.img!)
    if (src) { img.onload = () => done?.(); img.src = src } else img.alt = 'Picture not found in this browser'
  })
}

/**
 * The text editor for notes, backstory and the journal: fonts, sizes, colours, bold/italic/underline, lists,
 * pictures (resizable) and drawings (reopen to edit). `extra` adds buttons (the journal's date).
 */
export function RichEditor({ value, onChange, placeholder, minRows = 4, extra, id, alwaysTools }: {
  value: string; onChange: (html: string) => void; placeholder?: string; minRows?: number; alwaysTools?: boolean
  extra?: (insert: (text: string) => void) => React.ReactNode; id?: string
}) {
  const ed = useRef<HTMLDivElement>(null)
  const last = useRef<string | null>(null)
  const [sel, setSel] = useState<HTMLImageElement | null>(null)
  const [paint, setPaint] = useState<{ img?: HTMLImageElement; start?: string } | null>(null)
  // cropping keeps the original under data-orig, and the box under data-crop, so it can be changed or taken off
  const [crop, setCrop] = useState<{ img: HTMLImageElement; src: string; whole: boolean; start?: CropBox } | null>(null)
  const openCrop = async (img: HTMLImageElement) => {
    // the uncropped original stays on the computer it was added on: without it, crop what there is
    const full = img.dataset.orig ? await getImage(img.dataset.orig) : undefined, orig = full ?? img.src
    if (!orig) return
    const c = full ? img.dataset.crop?.split(',').map(Number) : undefined
    setCrop({ img, src: orig, whole: !!full, start: c && c.length === 4 ? { x: c[0], y: c[1], w: c[2], h: c[3] } : undefined })
  }
  const applyCrop = async (b: CropBox) => {
    if (!crop) return
    const { img, src, whole } = crop
    if (!whole) { const o = newImageId(); await putImage(o, src); img.dataset.orig = o }
    const url = await cropImage(src, b)
    await putImage(img.dataset.img!, url); img.src = url
    img.dataset.crop = [b.x, b.y, b.w, b.h].map((v) => v.toFixed(4)).join(',')
    setCrop(null); save(); requestAnimationFrame(place)
  }
  const resetCrop = async () => {
    if (!crop) return
    const { img, src } = crop
    await putImage(img.dataset.img!, src); img.src = src
    delete img.dataset.orig; delete img.dataset.crop
    setCrop(null); save(); requestAnimationFrame(place)
  }
  const [tools, setTools] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  // the selected picture's box, for its corner handles (relative to the editor's wrapper)
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null)
  const place = () => {
    if (!sel || !wrap.current || !sel.isConnected) { setBox(null); return }
    const r = sel.getBoundingClientRect(), o = wrap.current.getBoundingClientRect()
    setBox({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height })
  }
  useEffect(() => {
    place()
    if (!sel) return
    const on = () => place()
    window.addEventListener('resize', on); window.addEventListener('scroll', on, true)
    const ro = new ResizeObserver(on); if (ed.current) ro.observe(ed.current)
    return () => { window.removeEventListener('resize', on); window.removeEventListener('scroll', on, true); ro.disconnect() }
  }, [sel]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Drag a corner: resize, keeping the proportions (width as a share of the box). */
  const startResize = (e: React.PointerEvent, corner: 'nw' | 'ne' | 'sw' | 'se') => {
    if (!sel || !ed.current) return
    e.preventDefault(); e.stopPropagation()
    const x0 = e.clientX, w0 = sel.getBoundingClientRect().width, full = ed.current.clientWidth - 24
    const dir = corner === 'ne' || corner === 'se' ? 1 : -1
    const mv = (ev: PointerEvent) => { const w = Math.max(30, Math.min(full, w0 + dir * (ev.clientX - x0))); sel.style.width = `${Math.round((w / full) * 100)}%`; place() }
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); save() }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }
  /** Drag the picture: it moves to where you let go in the text. */
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null)
  const startMove = (e: React.PointerEvent) => {
    if (!sel || !wrap.current) return
    e.preventDefault()
    if (sel.dataset.layer && ed.current) {
      // behind / in front of the text: place it anywhere in the box
      const x0 = e.clientX, y0 = e.clientY, l0 = sel.offsetLeft, t0 = sel.offsetTop, W = ed.current.clientWidth
      const mv = (ev: PointerEvent) => {
        const l = Math.max(0, Math.min(W - sel.offsetWidth, l0 + ev.clientX - x0)), t = Math.max(0, t0 + ev.clientY - y0)
        sel.style.left = `${((l / W) * 100).toFixed(2)}%`; sel.style.top = `${Math.round(t)}px`; fit(); place()
      }
      const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); save() }
      window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
      return
    }
    const o = wrap.current.getBoundingClientRect()
    const mv = (ev: PointerEvent) => setGhost({ x: ev.clientX - o.left, y: ev.clientY - o.top })
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up)
      setGhost(null)
      const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }
      let range: Range | null = null
      if (doc.caretRangeFromPoint) range = doc.caretRangeFromPoint(ev.clientX, ev.clientY)
      else if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(ev.clientX, ev.clientY); if (p) { range = document.createRange(); range.setStart(p.offsetNode, p.offset) } }
      if (!range || !ed.current?.contains(range.startContainer) || sel.contains(range.startContainer)) return
      range.insertNode(sel)
      save(); requestAnimationFrame(place)
    }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up)
  }

  // load the text into the editor when it changes from outside (not on our own keystrokes, or the caret jumps)
  useEffect(() => {
    const html = asHtml(value)
    if (ed.current && value !== last.current && html !== last.current) { ed.current.innerHTML = html; last.current = html; hydrate(ed.current, fit); fit(); setSel(null) }
  }, [value, id])

  // a picture redrawn on another computer keeps its id, so the text alone doesn't say it changed
  useEffect(() => {
    const on = (e: Event) => { if (ed.current?.querySelector(`img[data-img="${CSS.escape((e as CustomEvent<string>).detail)}"]`)) hydrate(ed.current) }
    window.addEventListener('dnd-image', on)
    return () => window.removeEventListener('dnd-image', on)
  }, [])

  const save = () => { if (!ed.current) return; const html = clean(ed.current); last.current = html; onChange(html) }
  const cmd = (name: string, v?: string) => { ed.current?.focus(); document.execCommand('styleWithCSS', false, 'true'); document.execCommand(name, false, v); save() }
  const insertText = (t: string) => { ed.current?.focus(); document.execCommand('insertText', false, t); save() }
  const insertImage = async (dataUrl: string, drawing = false) => {
    const id = newImageId()
    await putImage(id, dataUrl)
    ed.current?.focus()
    document.execCommand('insertHTML', false, `<img data-img="${id}"${drawing ? ' data-drawing="1"' : ''} src="${dataUrl}" style="width: 50%;">`)
    save()
  }
  const addFile = async (f: File) => { if (!f.type.startsWith('image/')) return; insertImage(await shrinkImage(await fileToDataUrl(f))) }
  const [, bump] = useState(0)
  /** A picture behind the text at this point, when the click isn't on a letter. */
  const behindAt = (x: number, y: number): HTMLImageElement | null => {
    const img = document.elementsFromPoint(x, y).find((n): n is HTMLImageElement => n instanceof HTMLImageElement && n.dataset.layer === 'behind' && !!ed.current?.contains(n))
    if (!img) return null
    const r = document.caretRangeFromPoint?.(x, y)
    if (r && r.startContainer.nodeType === 3) {
      const rr = document.createRange(), len = r.startContainer.textContent?.length ?? 0
      rr.setStart(r.startContainer, Math.max(0, Math.min(r.startOffset, len - 1))); rr.setEnd(r.startContainer, Math.min(len, Math.max(r.startOffset, 1)))
      const b = rr.getBoundingClientRect()
      if (x >= b.left - 4 && x <= b.right + 4 && y >= b.top && y <= b.bottom) return null
    }
    return img
  }
  const setWidth = (pct: number, keep = true) => { if (!sel) return; sel.style.width = `${Math.max(5, Math.min(100, pct))}%`; fit(); place(); bump((n) => n + 1); if (keep) save() }
  const unlayer = (img: HTMLImageElement) => { delete img.dataset.layer; for (const k of ['position', 'left', 'top', 'zIndex'] as const) img.style[k] = '' }
  const float = (side: 'left' | 'right' | 'none') => { if (!sel) return; unlayer(sel); sel.style.float = side === 'none' ? '' : side; sel.style.margin = side === 'none' ? '' : side === 'left' ? '0 .6rem .3rem 0' : '0 0 .3rem .6rem'; fit(); save(); requestAnimationFrame(place) }
  /** Behind or in front of the text: the text doesn't wrap, and the picture stays where it was put. */
  const layer = (where: 'behind' | 'front') => {
    if (!sel || !ed.current) return
    const r = sel.getBoundingClientRect(), o = ed.current.getBoundingClientRect(), W = ed.current.clientWidth
    const left = r.left - o.left - ed.current.clientLeft, top = r.top - o.top - ed.current.clientTop
    if (!sel.dataset.layer) { ed.current.appendChild(sel) }
    sel.dataset.layer = where; sel.style.float = ''; sel.style.margin = ''
    sel.style.position = 'absolute'; sel.style.left = `${((Math.max(0, left) / W) * 100).toFixed(2)}%`; sel.style.top = `${Math.round(Math.max(0, top))}px`
    sel.style.zIndex = where === 'behind' ? '-1' : '2'
    fit(); save(); requestAnimationFrame(place)
  }
  /** Grow the box so a placed picture is never cut off. */
  const fit = () => {
    const e = ed.current; if (!e) return
    let bottom = 0
    e.querySelectorAll<HTMLImageElement>('img[data-layer]').forEach((i) => { bottom = Math.max(bottom, i.offsetTop + i.offsetHeight) })
    e.style.minHeight = bottom ? `max(${minRows * 1.5 + 1.4}rem, ${bottom + 12}px)` : `${minRows * 1.5 + 1.4}rem`
  }
  const mode = sel?.dataset.layer ?? (sel?.style.float || 'none')
  const pct = sel ? parseInt(sel.style.width) || 50 : 50

  const empty = !asHtml(value)
  return (
    <div ref={wrap} className={`rich ${tools || alwaysTools || paint ? 'tools-on' : ''}`} onFocus={() => setTools(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        // wait a moment: hiding the toolbar moves what's below, which would make a click there miss
        const w = e.currentTarget; setTimeout(() => { if (w.contains(document.activeElement)) return; setTools(false); ed.current?.querySelectorAll('img.sel').forEach((n) => n.classList.remove('sel')); setSel(null) }, 250)
      } }}>
      <div className="jr-tools" onMouseDown={(e) => { const t = (e.target as HTMLElement).tagName; if (t === 'BUTTON' || t === 'B' || t === 'I' || t === 'U' || t === 'S') e.preventDefault() }}>
        <button title="Bold (Ctrl+B)" onClick={() => cmd('bold')}><b>B</b></button>
        <button title="Italic (Ctrl+I)" onClick={() => cmd('italic')}><i>I</i></button>
        <button title="Underline (Ctrl+U)" onClick={() => cmd('underline')}><u>U</u></button>
        <button title="Strikethrough" onClick={() => cmd('strikeThrough')}><s>S</s></button>
        <select title="Font" value="" onChange={(e) => { if (e.target.value) cmd('fontName', e.target.value) }}>
          <option value="">Font</option>{FONTS.map(([l, f]) => <option key={l} value={f}>{l}</option>)}
        </select>
        <select title="Size" value="" onChange={(e) => { if (e.target.value) cmd('fontSize', e.target.value) }}>
          <option value="">Size</option>{SIZES.map(([l, v]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <span className="jr-colors">{COLORS.map((c) => <button key={c} className="jr-color" style={{ background: c }} title="Text colour" onClick={() => cmd('foreColor', c)} />)}
          <label className="jr-color jr-pick" title="Any colour"><input type="color" onChange={(e) => cmd('foreColor', e.target.value)} />+</label></span>
        <button title="Bulleted list" onClick={() => cmd('insertUnorderedList')}>• List</button>
        <button title="Heading" onClick={() => cmd('formatBlock', 'h3')}>Heading</button>
        <button title="Plain text" onClick={() => cmd('removeFormat')}>Clear</button>
        <label className="button" title="Insert a picture">🖼 Picture<input type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) addFile(f); e.target.value = '' }} /></label>
        <button title="Draw a picture" onClick={() => setPaint({})}>✏ Draw</button>
        {extra?.(insertText)}
      </div>
      {sel && <div className="jr-tools img-tools">
        <span className="muted small">Picture:</span>
        <span className="img-size" title="Size, as a share of the box's width">
          <input type="range" min={5} max={100} value={pct} style={{ '--f': (pct - 5) / 95 } as React.CSSProperties}
            onChange={(e) => setWidth(+e.target.value, false)} onPointerUp={save} onKeyUp={save} />
          <input type="number" min={5} max={100} value={pct} onChange={(e) => setWidth(+e.target.value)} /><span>%</span>
        </span>
        {[25, 50, 100].map((p) => <button key={p} onClick={() => setWidth(p)}>{p}%</button>)}
        <span className="seg img-mode">
          {([['left', 'Wrap left', () => float('left')], ['right', 'Wrap right', () => float('right')], ['none', 'Own line', () => float('none')],
            ['behind', 'Behind text', () => layer('behind')], ['front', 'In front of text', () => layer('front')]] as [string, string, () => void][])
            .map(([k, n, f]) => <button key={k} className={mode === k ? 'on' : ''} onClick={f}>{n}</button>)}
        </span>
        <button onClick={() => openCrop(sel)}>✂ Crop</button>
        {sel.dataset.drawing && <button onClick={() => setPaint({ img: sel, start: sel.src })}>✏ Edit drawing</button>}
        <button className="danger" onClick={() => { sel.remove(); setSel(null); save() }}>Remove</button>
      </div>}
      <div ref={ed} className={`jr-editor ${empty ? 'is-empty' : ''}`} contentEditable suppressContentEditableWarning data-placeholder={placeholder}
        style={{ minHeight: `${minRows * 1.5 + 1.4}rem` }}
        onInput={save} onBlur={save}
        onClick={(e) => { let t = e.target as HTMLElement; ed.current?.querySelectorAll('img.sel').forEach((n) => n.classList.remove('sel')); if (t.tagName !== 'IMG') { const b = behindAt(e.clientX, e.clientY); if (b) t = b } if (t.tagName === 'IMG') { t.classList.add('sel'); setSel(t as HTMLImageElement) } else setSel(null) }}
        onDoubleClick={(e) => { const t = e.target as HTMLImageElement; if (t.tagName === 'IMG' && t.dataset.drawing) setPaint({ img: t, start: t.src }) }}
        onPaste={(e) => { const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); addFile(f) } }}
        onDrop={(e) => { const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); addFile(f) } }} />
      {sel && box && <div className="img-frame" onMouseDown={(e) => e.preventDefault()} style={{ left: box.x, top: box.y, width: box.w, height: box.h }} onPointerDown={startMove}
        onDoubleClick={() => { if (sel.dataset.drawing) setPaint({ img: sel, start: sel.src }) }} title="Drag to move it in the text; drag a corner to resize">
        {(['nw', 'ne', 'sw', 'se'] as const).map((c) => <span key={c} className={`img-handle ${c}`} onPointerDown={(e) => startResize(e, c)} />)}
      </div>}
      {ghost && <div className="img-ghost" style={{ left: ghost.x, top: ghost.y }} />}
      {crop && <Crop src={crop.src} start={crop.start} onApply={applyCrop} onReset={crop.whole ? resetCrop : undefined} onClose={() => setCrop(null)} />}
      {paint && <Paint start={paint.start} onClose={() => setPaint(null)} onSave={async (url) => {
        if (paint.img) { const id = paint.img.dataset.img!; await putImage(id, url); paint.img.src = url; delete paint.img.dataset.orig; delete paint.img.dataset.crop; save() } else await insertImage(url, true)
        setPaint(null)
      }} />}
    </div>
  )
}
