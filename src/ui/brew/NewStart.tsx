// What a new piece of homebrew starts as: its name, version and book, from scratch or from a copy of something.
import { useMemo, useState } from 'react'
import type { Registry } from '../../engine/types'
import { Field, Segments } from './parts'

export interface Begin { name: string; version: string; book: string; /** what it's a copy of */ copy?: Record<string, unknown> }

/** What can be copied for each kind of homebrew, by name */
function copiable(kind: string, reg: Registry): { name: string; note?: string; d: Record<string, unknown> }[] {
  const of = (o: Record<string, object>, note?: (d: Record<string, unknown>) => string | undefined) =>
    Object.values(o).map((d) => ({ name: String((d as { name?: string }).name ?? ''), note: note?.(d as Record<string, unknown>), d: d as Record<string, unknown> }))
  const list = kind === 'feat' ? of(reg.feats, (d) => d.category as string) : kind === 'option' ? of(reg.options, (d) => (d.listName ?? d.list) as string)
    : kind === 'background' ? of(reg.backgrounds) : kind === 'species' ? of(reg.species) : kind === 'class' ? of(reg.classes)
    : kind === 'subclass' ? of(reg.subclasses, (d) => reg.classes[d.class as string]?.name) : kind === 'item' ? of(reg.items, (d) => [d.type, d.rarity].filter(Boolean).join(', '))
    : kind === 'spell' ? of(reg.spells, (d) => (d.level ? `level ${d.level}` : 'cantrip')) : kind === 'creature' ? of(reg.creatures, (d) => d.type as string)
    : kind === 'glossary' ? of(reg.glossary, (d) => d.category as string) : kind === 'effect' ? (reg.rules.effects ?? []).map((e) => ({ name: e.name, d: e as unknown as Record<string, unknown> })) : []
  return list.filter((x) => x.name).sort((a, b) => a.name.localeCompare(b.name))
}

export function NewStart({ kind, title, reg, onStart, onCancel }: { kind: string; title: string; reg: Registry; onStart: (b: Begin) => void; onCancel: () => void }) {
  const [b, setB] = useState<Begin>({ name: '', version: '', book: '' })
  const [way, setWay] = useState<'scratch' | 'copy'>('scratch'), [q, setQ] = useState('')
  const all = useMemo(() => copiable(kind, reg), [kind, reg])
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches = all.filter((x) => words.every((w) => `${x.name} ${x.note ?? ''}`.toLowerCase().includes(w))), found = matches.slice(0, 60)
  const books = (reg.rules.books ?? []).filter((x) => x.name !== 'Homebrew')
  const isBook = kind === 'book'
  return <section className="card new-start">
    <div className="brew-row"><h2>New {title.toLowerCase()}</h2><span className="spacer" /><button type="button" className="linkish" onClick={onCancel}>Cancel</button></div>
    {all.length > 0 && <Segments label="Start" value={way} options={[['scratch', 'Start from scratch'], ['copy', 'Start from a copy of…']]} onChange={(v) => setWay(v)} />}
    {way === 'copy' && <div className="new-copy">
      <input type="search" aria-label={`Find a ${title.toLowerCase()} to copy`} placeholder={`Find a ${title.toLowerCase()}…`} value={q} autoFocus onChange={(e) => setQ(e.target.value)} />
      <div className="new-copy-list">{found.map((x, i) => <button key={`${x.name}-${i}`} type="button" className={`chip ${b.copy === x.d ? 'on' : ''}`} onClick={() => setB({ ...b, copy: x.d, name: b.name || `${x.name} (copy)` })}>
        {x.name}{x.note && <small className="muted"> {x.note}</small>}</button>)}
        {matches.length > found.length && <small className="muted">and {matches.length - found.length} more: type to find them</small>}
        {!matches.length && <small className="muted">Nothing called that</small>}</div>
    </div>}
    <div className="brew-row">
      <Field label="Name"><input value={b.name} autoFocus={way === 'scratch'} placeholder={isBook ? 'My Book of Homebrew' : `My ${title}`} onChange={(e) => setB({ ...b, name: e.target.value })} /></Field>
      <Field label="Version"><input value={b.version} placeholder="1.0" style={{ width: '6rem' }} onChange={(e) => setB({ ...b, version: e.target.value })} /></Field>
      {!isBook && kind !== 'rules' && <Field label="Book"><select value={b.book} onChange={(e) => setB({ ...b, book: e.target.value })}><option value="">Homebrew</option>
        {books.map((x) => <option key={x.name} value={x.name}>{x.name}</option>)}</select></Field>}
    </div>
    <div className="brew-row"><button type="button" className="good" disabled={way === 'copy' && !b.copy} onClick={() => onStart(way === 'copy' ? b : { ...b, copy: undefined })}>Create</button></div>
  </section>
}
