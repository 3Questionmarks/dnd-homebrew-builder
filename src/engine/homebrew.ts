import { stringify } from 'yaml'
import { effectIn } from './effectDoc'
import { entryKey, parseDocs, type LocalFile } from './loader'
import type { Registry } from './types'

/** One thing from a homebrew file, on its own, as it's sent to a campaign. */
export interface HomebrewEntry { key: string; kind: string; name: string; text: string; file: string; /** other homebrew it can't be used without, as keys */ needs?: string[] }

/** These, with all the homebrew they need, and what that needs, from `all` */
export function withNeeds<T extends { key: string; needs?: string[] }>(chosen: T[], all: T[]): T[] {
  const out = new Map(chosen.map((e) => [e.key, e])), todo = [...chosen]
  for (let e = todo.pop(); e; e = todo.pop()) for (const k of e.needs ?? []) {
    const n = all.find((x) => x.key === k)
    if (n && !out.has(k)) { out.set(k, n); todo.push(n) }
  }
  return [...out.values()]
}

const RULE_WORDS: Record<string, string> = { formulas: 'formulas', options: 'optional rules', effects: 'effects', conditionRules: 'conditions', features: 'features', skills: 'skills', abilities: 'abilities', books: 'books', xpTable: 'XP table' }

/** Every entry in these files. Unreadable files and entries are left out: the Homebrew page already says what's wrong with them. */
export function homebrewEntries(files: LocalFile[]): HomebrewEntry[] {
  const out = new Map<string, HomebrewEntry>()
  for (const f of files) {
    let docs: unknown[], defaults: Record<string, unknown> = {}
    try { docs = parseDocs(f.text, f.name.endsWith('.json')) } catch { continue }
    for (const raw of docs) {
      if (typeof raw !== 'object' || raw === null) continue
      if ('defaults' in raw && Object.keys(raw).length === 1) { defaults = { ...defaults, ...(raw as { defaults: object }).defaults }; continue }
      const d: Record<string, unknown> = { ...defaults, ...raw }, key = entryKey(d)
      if (!key) continue
      const kind = String(d.kind)
      const own = effectIn(d)
      const name = own ? own.name : kind === 'rules' ? `Core rules: ${Object.keys(d).filter((k) => k !== 'kind' && k !== 'book').sort().map((k) => RULE_WORDS[k] ?? k).join(', ')}`
        : d.patch ? `Changes to ${String(d.patch)}` : String(d.name)
      // the last one with an id is the one the app uses
      const needs = Array.isArray(d.needsHomebrew) ? d.needsHomebrew.map(String).filter((k) => k !== key) : []
      out.set(key, { key, kind, name: name.slice(0, 120), text: stringify({ ...d, kind }), file: f.name, ...(needs.length ? { needs } : {}) })
    }
  }
  return [...out.values()]
}

/** Not from a published book: added in the browser, or from a book with no online reader to send people to. */
export const isHomebrew = (e: { book?: string; source?: string }, reg: Registry) =>
  !!e.source?.startsWith('Homebrew') || !reg.rules.books?.find((b) => b.name === e.book)?.url
