// Pieces the homebrew editor's forms are made of, the same for every kind of homebrew.
import { useRef, useState, type ReactNode } from 'react'
import { RichDoc } from '../RichText'

export function Section({ title, sub, children }: { title: string; sub?: ReactNode; children: ReactNode }) {
  return <section className="brew-sec"><header><h3>{title}</h3>{sub && <small className="muted">{sub}</small>}</header>{children}</section>
}

export function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return <label className={`brew-field ${wide ? 'wide' : ''}`}><span>{label}</span>{children}</label>
}

/** One of a few, as buttons. */
export function Segments<T extends string>({ value, options, onChange, label }: { value: T | undefined; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div className="brew-seg" role="radiogroup" aria-label={label}>{options.map(([v, name]) => <button type="button" key={v} role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{name}</button>)}</div>
}

/** Any number of these, as chips that switch on and off. */
export function Chips({ value, options, onChange, label }: { value: string[]; options: [string, string][]; onChange: (v: string[]) => void; label: string }) {
  const on = new Set(value)
  return <div className="brew-chips" role="group" aria-label={label}>{options.map(([v, name]) => <button type="button" key={v} aria-pressed={on.has(v)} className={`chip ${on.has(v) ? 'on' : ''}`} onClick={() => onChange(on.has(v) ? value.filter((x) => x !== v) : [...value, v])}>{name}</button>)}</div>
}

const MARKS: [string, string, string, string][] = [
  ['B', 'Bold: the part that matters', '**', '**'],
  ['Rule', 'A rule from the glossary, hoverable: Initiative, Reaction…', '[r]', '[/r]'],
  ['Condition', 'A condition, hoverable: Prone, Frightened…', '[c]', '[/c]'],
  ['Action', 'An action, hoverable: Dash, Help…', '[a]', '[/a]'],
  ['Number', 'A number worked out for the character, e.g. prof or 2 * level', '{', '}'],
]

/** A description, with buttons for the markup and a preview of how it reads. */
export function TextBox({ value, onChange, rows = 6, label, placeholder }: { value: string; onChange: (v: string) => void; rows?: number; label: string; placeholder?: string }) {
  const area = useRef<HTMLTextAreaElement>(null), [preview, setPreview] = useState(false)
  const wrap = (a: string, b: string) => {
    const t = area.current
    if (!t) return
    const [s, e] = [t.selectionStart, t.selectionEnd], picked = value.slice(s, e) || (a === '{' ? 'prof' : '')
    onChange(value.slice(0, s) + a + picked + b + value.slice(e))
    requestAnimationFrame(() => { t.focus(); t.setSelectionRange(s + a.length, s + a.length + picked.length) })
  }
  return <div className="brew-text">
    <div className="brew-text-bar" role="toolbar" aria-label={`${label} markup`}>
      {MARKS.map(([name, tip, a, b]) => <button type="button" key={name} title={tip} disabled={preview} onClick={() => wrap(a, b)}>{name === 'B' ? <b>B</b> : name}</button>)}
      <span className="spacer" />
      <button type="button" className={preview ? 'on' : ''} aria-pressed={preview} onClick={() => setPreview(!preview)}>Preview</button>
    </div>
    {preview ? <div className="brew-text-preview entry-desc">{value.trim() ? <RichDoc text={value} /> : <span className="muted">Nothing yet</span>}</div>
      : <textarea ref={area} aria-label={label} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
  </div>
}
