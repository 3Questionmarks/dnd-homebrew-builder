import { classesOf } from './classes'
import { homebrewEntries } from './homebrew'
import { bookOffKey, bookPrefix, isOff } from './loader'
import type { Character, Registry } from './types'

// Where content comes from, and switching it on and off: all of a source, a kind of thing in it, or one thing.
// Only what's off is kept, so anything added later is on unless its kind or its whole source is off.

export interface SourceEntry { key: string; kind: string; name: string; /** a few words on what it is or where it's from */ note?: string; /** homebrew it can't be used without */ needs?: string[]; /** the homebrew book it's in */ book?: string }
export interface Source { id: string; name: string; prefix: string; /** always on as a whole */ required?: boolean; /** listed under Homebrew rather than Sources */ homebrew: boolean; entries: SourceEntry[] }

export const SOURCE_KINDS: [kind: string, name: string][] = [
  ['class', 'Classes'], ['subclass', 'Subclasses'], ['species', 'Species'], ['background', 'Backgrounds'], ['feat', 'Feats'], ['item', 'Items'], ['spell', 'Spells'], ['creature', 'Creatures'],
  ['rules', 'Core rules'], ['glossary', 'Conditions and terms'],
]
const COLL = { class: 'classes', subclass: 'subclasses', species: 'species', background: 'backgrounds', feat: 'feats', option: 'options', item: 'items', spell: 'spells', creature: 'creatures' } as const
type CollKind = keyof typeof COLL
type Thing = { name: string; book?: string; source?: string; switchedOff?: boolean; class?: string; type?: string; rarity?: string }
const collOf = (reg: Registry, kind: string) => (kind in COLL ? reg[COLL[kind as CollKind]] : {}) as unknown as Record<string, Thing>
const HOMEBREW = 'Homebrew'
/** Kept with the homebrew switches, not the books': added homebrew, and what comes with the app. */
export const isHomebrewKey = (k: string) => !k.startsWith('@') || k.startsWith(bookPrefix(HOMEBREW))
const isAdded = (e: { source?: string }) => !!e.source?.startsWith('Homebrew')

/** The added homebrew, then each book the app has. `bundled` is the app's own content with nothing added. */
export function sourcesOf(reg: Registry, bundled: Registry): Source[] {
  const added: Source = { id: 'added', name: reg.campaign ? `Homebrew in ${reg.campaign.name}` : 'Added homebrew', prefix: '', homebrew: true, entries: homebrewEntries(reg.local ?? []).map((e) => {
    const target = e.key.startsWith(`${e.kind}:patch-`) ? collOf(reg, e.kind)[e.key.slice(e.kind.length + 7)] : undefined
    return { key: e.key, kind: e.kind, name: target ? `Changes to ${target.name}` : e.name, note: e.file, ...(e.needs ? { needs: e.needs } : {}), ...(e.book && e.kind !== 'book' ? { book: e.book } : {}) }
  }) }
  const books = new Map<string, Source>()
  for (const kind of Object.keys(COLL)) for (const [id, e] of Object.entries(collOf(bundled, kind))) {
    const book = e.book ?? 'Core Rules'
    if (!books.has(book)) books.set(book, { id: book, name: book === HOMEBREW ? 'Homebrew that comes with the app' : book, prefix: bookPrefix(book), homebrew: book === HOMEBREW, required: !!reg.rules.books?.find((b) => b.name === book)?.required, entries: [] })
    books.get(book)!.entries.push({ key: `${kind}:${id}`, kind, name: e.name, note: kind === 'subclass' ? bundled.classes[e.class!]?.name : kind === 'item' ? [e.type, e.rarity].filter(Boolean).join(' · ') : undefined })
  }
  const all = [added, ...[...books.values()].sort((a, b) => a.name.localeCompare(b.name))]
  for (const s of all) s.entries.sort((a, b) => a.name.localeCompare(b.name))
  return all
}

/** The list without required books as a whole, which stay on. */
export const withoutRequired = (off: string[], sources: Source[]) => off.filter((k) => !sources.some((s) => s.required && k === `${s.prefix}*`))

export type Shown = 'on' | 'off' | 'part'
/** Off by itself, its kind, its source, or its homebrew book. */
const offNow = (off: ReadonlySet<string>, s: Source, e: SourceEntry) => isOff(off, s.prefix, e.key) || (!!e.book && off.has(bookOffKey(e.book)))
export const entryOn = (off: string[], s: Source, e: SourceEntry) => !offNow(new Set(off), s, e)
/** Whether all, some or none of these are on. With nothing in it, a source shows its own switch. */
export function shown(off: string[], s: Source, entries = s.entries): Shown {
  const set = new Set(off)
  if (!entries.length) return set.has(`${s.prefix}*`) ? 'off' : 'on'
  const n = entries.filter((e) => !offNow(set, s, e)).length
  return n === 0 ? 'off' : n === entries.length ? 'on' : 'part'
}

const ofKind = (s: Source, kind: string) => s.entries.filter((e) => e.kind === kind)
/** Is this part of the list about this source? */
const belongs = (s: Source, k: string) => (s.prefix ? k.startsWith(s.prefix) : !k.startsWith('@'))
/** Everything in it on, forgetting what was off. */
export const allOn = (off: string[], s: Source) => off.filter((k) => !belongs(s, k))

/** A source as a whole. Switching it back on brings back what was on in it before. */
export function setSource(off: string[], s: Source, on: boolean): string[] {
  const all = `${s.prefix}*`
  if (!on) return [...new Set([...off, all])]
  const next = off.filter((k) => k !== all)
  return shown(next, s) === 'off' ? allOn(off, s) : next
}

/** With the whole source off, switching on part of it leaves its other kinds off. */
function openSource(off: Set<string>, s: Source, kind: string): boolean {
  if (!off.delete(`${s.prefix}*`)) return false
  for (const [k] of SOURCE_KINDS) if (k !== kind) off.add(s.prefix + k)
  return true
}

/** With its book off, switching on part of it leaves the rest of the book off. */
function openBooks(off: Set<string>, s: Source, keep: (e: SourceEntry) => boolean) {
  for (const book of new Set(s.entries.filter((e) => keep(e) && e.book && off.has(bookOffKey(e.book))).map((e) => e.book!))) {
    off.delete(bookOffKey(book))
    for (const x of s.entries) if (x.book === book && !keep(x)) off.add(s.prefix + x.key)
  }
}

/** A homebrew book as a whole. Switched back on, all of it is on. */
export function setBook(off: string[], s: Source, book: string, on: boolean): string[] {
  if (!on) return [...new Set([...off, bookOffKey(book)])]
  const mine = new Set(s.entries.filter((e) => e.book === book).map((e) => s.prefix + e.key))
  return off.filter((k) => k !== bookOffKey(book) && !mine.has(k))
}
/** The homebrew books, with what's in each. */
export const booksIn = (s: Source) => [...new Set(s.entries.flatMap((e) => (e.book ? [e.book] : [])))].sort().map((book) => ({ book, entries: s.entries.filter((e) => e.book === book) }))

export function setKind(off: string[], s: Source, kind: string, on: boolean): string[] {
  const next = new Set(off), entries = ofKind(s, kind)
  if (!on) return [...next.add(s.prefix + kind)]
  openSource(next, s, kind)
  openBooks(next, s, (e) => e.kind === kind)
  next.delete(s.prefix + kind)
  if (shown([...next], s, entries) === 'off') for (const e of entries) next.delete(s.prefix + e.key)
  return [...next]
}

/** One thing. Switching it on while its kind is off leaves the rest of its kind off. Switched on, what it needs comes on too. */
export function setEntry(off: string[], s: Source, e: SourceEntry, on: boolean, seen = new Set<string>()): string[] {
  if (on && !seen.has(e.key)) {
    seen.add(e.key)
    for (const k of e.needs ?? []) { const n = s.entries.find((x) => x.key === k); if (n && offNow(new Set(off), s, n)) off = setEntry(off, s, n, true, seen) }
  }
  const next = new Set(off)
  if (!on) return [...next.add(s.prefix + e.key)]
  openBooks(next, s, (x) => x.key === e.key)
  const opened = openSource(next, s, e.kind)
  if (next.delete(s.prefix + e.kind) || opened) for (const x of ofKind(s, e.kind)) next.add(s.prefix + x.key)
  next.delete(s.prefix + e.key)
  return [...next]
}

/** `disabledBooks` from older saves, as the lists used now. It used to hide homebrew from those books too. */
export function fromBooks(books: string[], reg: Registry): string[] {
  if (!books.length) return []
  const out = books.map((b) => `${bookPrefix(b)}*`)
  if (books.includes(HOMEBREW)) out.push('*')
  else for (const kind of Object.keys(COLL)) for (const [id, e] of Object.entries(collOf(reg, kind))) if (isAdded(e) && books.includes(e.book!)) out.push(`${kind}:${id}`)
  return out
}

/** The entries a character is made of or carries, that exist. */
export function usedBy(char: Character, reg: Registry): { kind: string; id: string; name: string; off: boolean; homebrew: boolean }[] {
  const ids: [CollKind, string | undefined][] = [
    ...classesOf(char).flatMap((k): [CollKind, string | undefined][] => [['class', k.id], ['subclass', k.subclassId]]), ['species', char.speciesId], ['background', char.backgroundId],
    ...Object.values(char.choices).flat().map((id): [CollKind, string] => ['feat', id]),
    ...char.inventory.flatMap((e): [CollKind, string | undefined][] => (e.custom ? [] : [['item', e.itemId], ['item', e.baseId]])),
    ...(char.settings?.spells?.list ?? []).map((s): [CollKind, string | undefined] => ['spell', s.spell]),
  ]
  const out = new Map<string, { kind: string; id: string; name: string; off: boolean; homebrew: boolean }>()
  for (const [kind, raw] of ids) {
    if (!raw) continue
    const id = kind === 'item' && !reg.items[raw] ? reg.itemAlias[raw.split('__')[0]]?.itemId ?? raw : raw
    const e = Object.hasOwn(collOf(reg, kind), id) ? collOf(reg, kind)[id] : undefined
    if (e) out.set(`${kind}:${id}`, { kind, id, name: e.name, off: !!e.switchedOff, homebrew: isAdded(e) || e.book === HOMEBREW })
  }
  return [...out.values()]
}

/** These ids, each with what homebrew replaces it with or offers alongside it */
export const withSwaps = (all: Record<string, { replacedBy?: string[]; alongsideBy?: string[] }>, ids: string[]): string[] =>
  [...new Set(ids.flatMap((id) => [id, ...(all[id]?.replacedBy ?? []), ...(all[id]?.alongsideBy ?? [])]))]

/** Things to choose from: not what's switched off, unless it's what's chosen now. */
export const offered = <T extends { id: string; switchedOff?: boolean }>(all: Record<string, T>, current?: string): T[] =>
  Object.values(all).filter((e) => !e.switchedOff || e.id === current)
