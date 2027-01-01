// The form for a homebrew book: a name to gather homebrew under, with its version.
import { useMemo, useState } from 'react'
import { abbrOf, bookFile, bookForm, bookOf, emptyBook, type BookForm } from '../../engine/brew/book'
import { slug } from '../../engine/loader'
import type { Registry } from '../../engine/types'
import { Field, Section, TextBox } from './parts'

export function BookEditor({ reg, start, fileName, onSave, onCancel }: {
  reg: Registry; start?: Record<string, unknown>; fileName?: string
  onSave: (name: string, text: string) => void; onCancel: () => void
}) {
  const [f, setF] = useState<BookForm>(() => (start ? bookForm(start) : emptyBook()))
  const up = (p: Partial<BookForm>) => setF((x) => ({ ...x, ...p }))
  const text = useMemo(() => bookFile(bookOf(f)), [f]), name = fileName ?? `book-${slug(f.name) || 'new'}.yaml`
  const was = start ? bookForm(start).name : ''
  const taken = !!f.name.trim() && f.name.trim() !== was && (reg.rules.books ?? []).some((b) => b.name.toLowerCase() === f.name.trim().toLowerCase())
  return <div className="brew-edit">
    <div className="brew-form">
      <Section title="Book">
        <Field label="Name" wide><input className="brew-name" value={f.name} autoFocus={!start} placeholder="My Book of Homebrew" onChange={(e) => up({ name: e.target.value })} /></Field>
        {taken && <small className="brew-warn">There's a book called that already.</small>}
        <div className="brew-row">
          <Field label="Short name"><input value={f.abbr} placeholder={abbrOf(f.name)} maxLength={8} onChange={(e) => up({ abbr: e.target.value })} /></Field>
          <Field label="Version"><input value={f.version} placeholder="1.0" onChange={(e) => up({ version: e.target.value })} /></Field>
        </div>
        <TextBox label="Description" value={f.description} rows={4} onChange={(description) => up({ description })} />
      </Section>
    </div>
    <aside className="brew-preview">
      <h3>Preview</h3>
      <div className="card">{f.name.trim() ? <><strong>{f.name.trim()}</strong> <small className="muted">{f.abbr.trim() || abbrOf(f.name)}{f.version.trim() ? ` · v${f.version.trim()}` : ''}</small>
        {f.description.trim() && <p>{f.description.trim()}</p>}</> : <span className="muted">Give it a name</span>}</div>
      <details className="brew-more"><summary>As YAML</summary><pre className="brew-yaml">{text}</pre></details>
      <div className="brew-actions">
        <button className="good" disabled={!f.name.trim() || taken} onClick={() => onSave(name, text)}>Save to my homebrew</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </aside>
  </div>
}
