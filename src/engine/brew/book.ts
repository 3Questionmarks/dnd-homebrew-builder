// A homebrew book: a name to gather homebrew under, written as a rules file that adds one book.
import { stringify } from 'yaml'
import type { BookDef } from '../types'

export interface BookForm { name: string; abbr: string; version: string; description: string; /** what the form doesn't show, kept */ rest: Record<string, unknown> }
const KEYS = ['name', 'abbr', 'version', 'description']

/** The book a file's document adds, if that's all it does. */
export function bookIn(d: Record<string, unknown> | null | undefined): BookDef | undefined {
  if (!d || d.kind !== 'rules' || !Object.keys(d).every((k) => k === 'kind' || k === 'books') || !Array.isArray(d.books) || d.books.length !== 1) return undefined
  const b = d.books[0] as BookDef
  return b && typeof b === 'object' && typeof b.name === 'string' && b.name.trim() ? b : undefined
}

export const emptyBook = (): BookForm => ({ name: '', abbr: '', version: '', description: '', rest: {} })
export function bookForm(d: Record<string, unknown>): BookForm {
  const b = (bookIn(d) ?? {}) as Record<string, unknown>
  return { name: String(b.name ?? ''), abbr: String(b.abbr ?? ''), version: String(b.version ?? ''), description: String(b.description ?? ''), rest: Object.fromEntries(Object.entries(b).filter(([k]) => !KEYS.includes(k))) }
}
/** "My Book" → "MB" */
export const abbrOf = (name: string) => name.split(/\s+/).filter((w) => /^[A-Z0-9]/i.test(w) && !/^(of|the|and|a|an)$/i.test(w)).map((w) => w[0].toUpperCase()).join('').slice(0, 5) || 'HB'
export function bookOf(f: BookForm): Record<string, unknown> {
  return { kind: 'rules', books: [{ name: f.name.trim(), abbr: f.abbr.trim() || abbrOf(f.name.trim()), ...(f.version.trim() ? { version: f.version.trim() } : {}), ...(f.description.trim() ? { description: f.description.trim() } : {}), ...f.rest }] }
}
export const bookFile = (d: Record<string, unknown>) => `${stringify(d, { lineWidth: 0 }).trim()}\n`
