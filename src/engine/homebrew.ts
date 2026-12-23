import { stringify } from 'yaml'
import { entryKey, parseDocs, type LocalFile } from './loader'
import type { Registry } from './types'

/** One thing from a homebrew file, on its own, as it's sent to a campaign. */
export interface HomebrewEntry { key: string; kind: string; name: string; text: string; file: string }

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
      const name = kind === 'rules' ? `Core rules: ${Object.keys(d).filter((k) => k !== 'kind' && k !== 'book').sort().map((k) => RULE_WORDS[k] ?? k).join(', ')}`
        : d.patch ? `Changes to ${String(d.patch)}` : String(d.name)
      // the last one with an id is the one the app uses
      out.set(key, { key, kind, name: name.slice(0, 120), text: stringify({ ...d, kind }), file: f.name })
    }
  }
  return [...out.values()]
}

/** Not from a published book: added in the browser, or from a book with no online reader to send people to. */
export const isHomebrew = (e: { book?: string; source?: string }, reg: Registry) =>
  !!e.source?.startsWith('Homebrew') || !reg.rules.books?.find((b) => b.name === e.book)?.url
