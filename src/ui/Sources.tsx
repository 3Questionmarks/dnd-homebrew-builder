import { useMemo, useState, type ReactNode } from 'react'
import { buildRegistry } from '../engine/loader'
import { allOn, booksIn, entryOn, setBook, setEntry, setKind, setSource, shown, sourcesOf, SOURCE_KINDS, usedBy, withoutRequired, type Shown, type Source, type SourceEntry } from '../engine/sources'
import type { Character, Registry } from '../engine/types'
import { Link } from './Link'

let core: Registry | undefined
export const bundled = () => (core ??= buildRegistry())
const countOn = (off: string[], s: Source, entries: SourceEntry[]) => entries.filter((e) => entryOn(off, s, e)).length

/** What's switched off, in a few words. */
export function offSummary(off: string[], reg: Registry, homebrew: boolean): string {
  const sources = sourcesOf(reg, bundled()).filter((s) => s.homebrew === homebrew), kept = withoutRequired(off, sources)
  const parts = sources.flatMap((s) => {
    const n = s.entries.length - countOn(kept, s, s.entries)
    return !n ? [] : [n === s.entries.length ? `${s.name} off` : `${n} of ${s.entries.length} off in ${s.name}`]
  })
  return parts.join(', ') || 'Everything on'
}

function Switch({ state, label, onClick, disabled, title }: { state: Shown; label: string; onClick: () => void; disabled?: boolean; title?: string }) {
  return <button type="button" className={`switch ${state}`} aria-label={label} aria-pressed={state === 'part' ? 'mixed' : state === 'on'} disabled={disabled} title={title} onClick={onClick}><span /></button>
}

interface CardProps { reg: Registry; off: string[]; setOff: (off: string[]) => void; /** whose rules these are, to say what they use */ char?: Character }
const useSources = (reg: Registry, homebrew: boolean) => useMemo(() => sourcesOf(reg, bundled()).filter((s) => s.homebrew === homebrew), [reg, homebrew])
const useUses = (reg: Registry, char?: Character) => useMemo(() => new Set(char ? usedBy(char, reg).map((u) => `${u.kind}:${u.id}`) : []), [char, reg])

/** The books, with a switch for each, each category in it, and each thing. */
export function SourcesCard({ head, reg, off: saved, setOff, char }: CardProps & { head: ReactNode }) {
  const sources = useSources(reg, false), uses = useUses(reg, char), off = withoutRequired(saved, sources)
  return (
    <section className="card sources">
      {head}
      <p className="muted small">Characters keep anything they already have, marked as switched off.</p>
      {sources.map((s) => <SourceTree key={s.id} s={s} off={off} setOff={setOff} uses={uses} />)}
    </section>
  )
}

/** All added homebrew at once, and the way in to the rest of the switches. */
export function HomebrewCard({ head, reg, off, setOff, open }: CardProps & { head: ReactNode; open: () => void }) {
  const [added] = useSources(reg, true), state = shown(off, added), n = countOn(off, added, added.entries)
  return (
    <section className="card sources">
      {head}
      <div className="setting-row">
        <div><strong>{added.name}</strong><div className="muted small">{!added.entries.length ? (reg.campaign ? 'None has been approved yet.' : <>None yet. Make or import some on the <Link to={['homebrew']}>Homebrew page</Link>.</>) : `${n} of ${added.entries.length} on`}</div></div>
        <Switch state={state} label={`All of: ${added.name}`} onClick={() => setOff(setSource(off, added, state === 'off'))} />
      </div>
      {added.entries.length > 0 && <BookRows s={added} off={off} setOff={setOff} />}
      <button type="button" className="mt" onClick={open}>Choose what's on ›</button>
    </section>
  )
}

/** The submenu: homebrew by category and one thing at a time. */
export function HomebrewMenu({ head, reg, off, setOff, char, back }: CardProps & { head: ReactNode; back: () => void }) {
  const [added, ...own] = useSources(reg, true), uses = useUses(reg, char)
  return (
    <>
      <button type="button" className="src-back" autoFocus onClick={back}>‹ Back to all rules</button>
      <section className="card sources">
        {head}
        <p className="muted small">Characters keep anything they already have, marked as switched off.</p>
        {added.entries.length ? <SourceTree s={added} off={off} setOff={setOff} uses={uses} start />
          : <p>{reg.campaign ? 'No homebrew has been approved for this campaign yet.' : <>You haven't added any homebrew yet. Make or import some on the <Link to={['homebrew']}>Homebrew page</Link>.</>}</p>}
        {own.map((s) => <SourceTree key={s.id} s={s} off={off} setOff={setOff} uses={uses} />)}
      </section>
    </>
  )
}

interface TreeProps { s: Source; off: string[]; setOff: (off: string[]) => void; uses: Set<string> }

/** Each homebrew book of yours, switched on and off as a whole. */
function BookRows({ s, off, setOff }: Omit<TreeProps, 'uses'>) {
  return <>{booksIn(s).map(({ book, entries }) => {
    const state = shown(off, s, entries), n = countOn(off, s, entries)
    return <div key={book} className="setting-row src-book">
      <span><strong>{book}</strong> <span className="muted small">{n === entries.length ? `${n} on` : `${n} of ${entries.length} on`}</span></span>
      <Switch state={state} label={`All of the book ${book}`} onClick={() => setOff(setBook(off, s, book, state === 'off'))} />
    </div>
  })}</>
}
function SourceTree({ s, off, setOff, uses, start = false }: TreeProps & { start?: boolean }) {
  const [open, setOpen] = useState(start), state = shown(off, s), n = countOn(off, s, s.entries)
  return (
    <div className="src-tree">
      <div className="setting-row">
        <button type="button" className="src-open" aria-expanded={open} onClick={() => setOpen(!open)}><span className="caret">{open ? '▾' : '▸'}</span><strong>{s.name}</strong> <span className="muted small">{n === s.entries.length ? `${n} on` : `${n} of ${s.entries.length} on`}</span></button>
        {state === 'part' && <button type="button" className="linkish small" onClick={() => setOff(allOn(off, s))}>turn all on</button>}
        {s.required && state !== 'off' ? <span className="muted small">Always on</span>
          : <Switch state={state} label={s.name} onClick={() => setOff(setSource(off, s, state === 'off'))} />}
      </div>
      {open && s.homebrew && !s.prefix && booksIn(s).length > 0 && <div className="src-kinds"><h4 className="src-head">Books</h4><BookRows s={s} off={off} setOff={setOff} /><h4 className="src-head">By category</h4></div>}
      {open && <div className="src-kinds">{SOURCE_KINDS.map(([kind, name]) => {
        const list = s.entries.filter((e) => e.kind === kind)
        return list.length > 0 && <Kind key={kind} {...{ s, off, setOff, uses, kind, name, list }} />
      })}</div>}
    </div>
  )
}

function Kind({ s, off, setOff, uses, kind, name, list }: TreeProps & { kind: string; name: string; list: SourceEntry[] }) {
  const [open, setOpen] = useState(false), [find, setFind] = useState(''), [max, setMax] = useState(100)
  const state = shown(off, s, list), n = countOn(off, s, list), words = find.toLowerCase().split(/\s+/).filter(Boolean)
  const hits = words.length ? list.filter((e) => words.every((w) => `${e.name} ${e.note ?? ''}`.toLowerCase().includes(w))) : list
  return (
    <div>
      <div className="setting-row">
        <button type="button" className="src-open" aria-expanded={open} onClick={() => setOpen(!open)}><span className="caret">{open ? '▾' : '▸'}</span>{name} <span className="muted small">{n === list.length ? `${n} on` : `${n} of ${list.length} on`}</span></button>
        <Switch state={state} label={`${name} in ${s.name}`} onClick={() => setOff(setKind(off, s, kind, state === 'off'))} />
      </div>
      {open && <div className="src-things">
        {list.length > 15 && <input type="search" aria-label={`Search ${name.toLowerCase()}`} placeholder={`Search ${name.toLowerCase()}`} value={find} onChange={(e) => setFind(e.target.value)} />}
        {hits.slice(0, max).map((e) => {
          const on = entryOn(off, s, e), lacks = (e.needs ?? []).filter((k) => { const n = s.entries.find((x) => x.key === k); return !n || !entryOn(off, s, n) })
          return (
            <div key={e.key} className={`setting-row ${on ? '' : 'src-off'}`}>
              <span>{e.name} {e.note && <span className="muted small">{e.note}</span>}{uses.has(e.key.replace(':patch-', ':')) && <span className="hb-tag">In use</span>}
                {on && lacks.length > 0 && <span className="err small"> Off until it has {lacks.map((k) => s.entries.find((x) => x.key === k)?.name ?? k).join(', ')}</span>}</span>
              <Switch state={on ? 'on' : 'off'} label={e.name} onClick={() => setOff(setEntry(off, s, e, !on))} />
            </div>
          )
        })}
        {hits.length === 0 && <p className="muted small">Nothing matches.</p>}
        {hits.length > max && <button type="button" onClick={() => setMax(max + 300)}>Show more ({hits.length - max} more)</button>}
      </div>}
    </div>
  )
}
