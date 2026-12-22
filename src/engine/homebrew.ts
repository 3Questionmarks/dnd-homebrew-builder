import { stringify } from 'yaml'
import { parseDocs, slug, type LocalFile } from './loader'
import type { Registry } from './types'

/** One thing from a homebrew file, on its own, as it's sent to a campaign. */
export interface HomebrewEntry { key: string; kind: string; name: string; text: string; file: string }

const KINDS = ['class', 'subclass', 'species', 'background', 'feat', 'item', 'rules', 'glossary']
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
      const d: Record<string, unknown> = { ...defaults, ...raw }, kind = String(d.kind ?? '')
      if (!KINDS.includes(kind)) continue
      let id: string, name: string
      if (kind === 'rules') {
        const parts = Object.keys(d).filter((k) => k !== 'kind' && k !== 'book').sort()
        id = parts.map((k) => (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]) ? `${k}(${Object.keys(d[k]).sort().join(',')})` : k)).join('+').slice(0, 180)
        name = `Core rules: ${parts.map((k) => RULE_WORDS[k] ?? k).join(', ')}`.slice(0, 120)
      } else if (d.patch) { id = `patch-${String(d.patch)}`; name = `Changes to ${String(d.patch)}` }
      else if (d.name) { name = String(d.name).slice(0, 120); id = kind === 'glossary' ? `${String(d.category ?? 'rule')}-${slug(name)}` : String(d.id ?? slug(name)) }
      else continue
      // the last one with an id is the one the app uses
      out.set(`${kind}:${id}`, { key: `${kind}:${id}`.slice(0, 200), kind, name, text: stringify({ ...d, kind }), file: f.name })
    }
  }
  return [...out.values()]
}

/** Not from a published book: added in the browser, or from a book with no online reader to send people to. */
export const isHomebrew = (e: { book?: string; source?: string }, reg: Registry) =>
  !!e.source?.startsWith('Homebrew') || !reg.rules.books?.find((b) => b.name === e.book)?.url
