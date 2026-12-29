// Pieces the homebrew editor's forms are made of, the same for every kind of homebrew.
import { useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { slug } from '../../engine/compute'
import { tagOf } from '../../engine/brew/tooltip'
import type { GlossaryEntry, Registry } from '../../engine/types'
import { lookupGlossary, RichCtx, RichDoc } from '../RichText'

const MARK = /\[(\w+)(?:=([^\]]+))?\]([\s\S]*?)\[\/\1\]/g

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
  const area = useRef<HTMLTextAreaElement>(null), [preview, setPreview] = useState(false), [finding, setFinding] = useState(false)
  const reg = useContext(RichCtx)?.reg
  // marked words with no tooltip to show
  const missing = useMemo(() => !reg ? [] : [...new Set([...value.matchAll(MARK)].filter((m) => m[1] !== 'use' && !lookupGlossary(reg, m[1], m[3], m[2])).map((m) => m[2] ?? m[3]))], [value, reg])
  const insert = (text: string) => {
    const t = area.current, [s, e] = t ? [t.selectionStart, t.selectionEnd] : [value.length, value.length]
    onChange(value.slice(0, s) + text + value.slice(e))
    setFinding(false)
    requestAnimationFrame(() => { if (t) { t.focus(); t.setSelectionRange(s + text.length, s + text.length) } })
  }
  const selected = () => { const t = area.current; return t ? value.slice(t.selectionStart, t.selectionEnd).trim() : '' }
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
      {reg && <button type="button" title="Insert one of the tooltips there are, around the words picked" disabled={preview} aria-expanded={finding} onClick={() => setFinding(!finding)}>Tooltip…</button>}
      <span className="spacer" />
      <button type="button" className={preview ? 'on' : ''} aria-pressed={preview} onClick={() => setPreview(!preview)}>Preview</button>
    </div>
    {finding && reg && <TipFinder reg={reg} words={selected()} pick={(g) => {
      const tag = tagOf(g.category), words = selected()
      insert(!words ? `[${tag}]${g.name}[/${tag}]` : lookupGlossary(reg, tag, words) === g ? `[${tag}]${words}[/${tag}]` : `[${tag}=${slug(g.name)}]${words}[/${tag}]`)
    }} close={() => setFinding(false)} />}
    {preview ? <div className="brew-text-preview entry-desc">{value.trim() ? <RichDoc text={value} /> : <span className="muted">Nothing yet</span>}</div>
      : <textarea ref={area} aria-label={label} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
    {missing.length > 0 && <small className="brew-warn">No tooltip for {missing.join(', ')}. Make one on the Homebrew page, under Tooltip.</small>}
  </div>
}

/** Search the tooltips there are, and pick one. */
function TipFinder({ reg, words, pick, close }: { reg: Registry; words: string; pick: (g: GlossaryEntry) => void; close: () => void }) {
  const [find, setFind] = useState(words), w = find.toLowerCase().split(/\s+/).filter(Boolean)
  const all = useMemo(() => Object.values(reg.glossary).filter((g) => !g.switchedOff).sort((a, b) => a.name.localeCompare(b.name)), [reg])
  const hits = all.filter((g) => w.every((x) => `${g.name} ${(g.aliases ?? []).join(' ')} ${g.category}`.toLowerCase().includes(x))).slice(0, 40)
  return <div className="brew-tipfind">
    <input autoFocus type="search" aria-label="Find a tooltip" placeholder="Find a tooltip" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') close(); if (e.key === 'Enter' && hits[0]) { e.preventDefault(); pick(hits[0]) } }} />
    <div className="brew-tipfind-list">{hits.map((g) => <button type="button" key={g.id} title={g.short ?? g.description} onClick={() => pick(g)}>
      <strong>{g.name}</strong> <span className="tip-cat">{g.category}</span></button>)}
      {!hits.length && <small className="muted">None by that name</small>}</div>
  </div>
}
