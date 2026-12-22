import { useEffect, useRef, useState } from 'react'
import type { Character, Registry } from '../engine/types'
import { settingsOf } from '../engine/settings'
import { absDay, dateText, fromAbs, timeText } from '../engine/calendar'
import { clockOf } from '../engine/clock'

export interface JournalPage { id: string; title: string; html: string }

const FONTS: [string, string][] = [
  ['Default', 'inherit'], ['Serif', 'Georgia, "Times New Roman", serif'], ['Sans', 'Inter, Arial, sans-serif'],
  ['Handwritten', '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive'], ['Typewriter', '"Courier New", monospace'],
]
// execCommand's font sizes 1–7
const SIZES: [string, string][] = [['Small', '2'], ['Normal', '3'], ['Large', '4'], ['Larger', '5'], ['Huge', '6']]
const COLORS = ['#e8e6e3', '#e0b440', '#d9534f', '#5fae5f', '#4a90d9', '#a66bd6', '#9a8f80']

/** Keep the page's own formatting, drop anything that could run (scripts, event handlers, links to javascript:). */
function clean(html: string) {
  const d = document.createElement('div')
  d.innerHTML = html
  d.querySelectorAll('script, style, iframe, object, embed').forEach((n) => n.remove())
  d.querySelectorAll('*').forEach((n) => {
    for (const a of [...n.attributes]) if (/^on/i.test(a.name) || /javascript:/i.test(a.value)) n.removeAttribute(a.name)
  })
  return d.innerHTML
}

/** The in-game date and time from the timeline, as text. */
function gameDate(char: Character, reg: Registry) {
  const st = settingsOf(char, reg), cal = st.calendar, k = clockOf(char)
  const date = fromAbs(cal, absDay(cal, st.startDate.year, st.startDate.month, st.startDate.day) + k.day)
  return `${dateText(cal, date)}, ${timeText(k.sec)} (Day ${k.day + 1})`
}

/** The journal in the Notes tab: pages with their own formatting, and the in-game date at a click. */
export function Journal({ char, update, reg }: { char: Character; update: (fn: (c: Character) => Character) => void; reg: Registry }) {
  const pages = char.journal ?? []
  const [cur, setCur] = useState<string | null>(pages[0]?.id ?? null)
  const page = pages.find((p) => p.id === cur) ?? pages[0]
  const ed = useRef<HTMLDivElement>(null)
  const [confirmDel, setConfirmDel] = useState(false)

  // load the page into the editor when it changes (not on every keystroke, or the caret jumps)
  useEffect(() => { if (ed.current) ed.current.innerHTML = page?.html ?? ''; setConfirmDel(false) }, [page?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const setPages = (fn: (p: JournalPage[]) => JournalPage[]) => update((c) => ({ ...c, journal: fn(c.journal ?? []) }))
  const save = () => { if (page && ed.current) { const html = clean(ed.current.innerHTML); setPages((ps) => ps.map((p) => (p.id === page.id ? { ...p, html } : p))) } }
  const add = () => {
    const id = `p${Date.now().toString(36)}`
    const date = gameDate(char, reg)
    setPages((ps) => [...ps, { id, title: `Page ${ps.length + 1}`, html: `<p><i>${date}</i></p><p><br></p>` }])
    setCur(id)
  }
  const move = (by: -1 | 1) => setPages((ps) => {
    const i = ps.findIndex((p) => p.id === page?.id), j = i + by
    if (i < 0 || j < 0 || j >= ps.length) return ps
    const n = [...ps];[n[i], n[j]] = [n[j], n[i]]; return n
  })
  const cmd = (name: string, value?: string) => { ed.current?.focus(); document.execCommand('styleWithCSS', false, 'true'); document.execCommand(name, false, value); save() }
  const insertDate = () => { ed.current?.focus(); document.execCommand('insertText', false, gameDate(char, reg)); save() }

  return (
    <section className="journal">
      <h3 className="s2-sec s2-sec-row">Journal <button className="small" onClick={add}>+ Page</button></h3>
      {!page ? <p className="muted small">No pages yet. Add one to start your journal: it opens with today's in-game date.</p> : (
        <div className="jr-body">
          <ul className="jr-pages">
            {pages.map((p) => (
              <li key={p.id} className={p.id === page.id ? 'on' : ''} onClick={() => setCur(p.id)}>{p.title || 'Untitled'}</li>
            ))}
          </ul>
          <div className="jr-page">
            <div className="jr-title row tight">
              <input value={page.title} placeholder="Page title" onChange={(e) => setPages((ps) => ps.map((p) => (p.id === page.id ? { ...p, title: e.target.value } : p)))} />
              <button title="Move up" onClick={() => move(-1)}>▲</button>
              <button title="Move down" onClick={() => move(1)}>▼</button>
              {confirmDel
                ? <><button className="danger" onClick={() => { setPages((ps) => ps.filter((p) => p.id !== page.id)); setCur(null) }}>Delete this page</button><button onClick={() => setConfirmDel(false)}>Keep</button></>
                : <button className="danger" onClick={() => setConfirmDel(true)}>Delete</button>}
            </div>
            <div className="jr-tools" onMouseDown={(e) => { if ((e.target as HTMLElement).tagName === 'BUTTON') e.preventDefault() }}>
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
              <button className="jr-date" title="Insert the in-game date and time from the timeline" onClick={insertDate}>📅 Date</button>
            </div>
            <div ref={ed} className="jr-editor" contentEditable suppressContentEditableWarning onInput={save} onBlur={save} />
          </div>
        </div>
      )}
    </section>
  )
}
