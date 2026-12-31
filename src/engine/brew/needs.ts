// What a piece of homebrew uses that comes from other homebrew or from a book that can be switched off: what it needs.
import type { HomebrewEntry } from '../homebrew'
import type { Registry } from '../types'

/** Spells, effects and feats a document names, by where they're named: spell: fire_bolt, applies: raging, feat: alert. */
function refs(x: unknown, out: { spell: Set<string>; effect: Set<string>; feat: Set<string> }) {
  if (Array.isArray(x)) { for (const y of x) refs(y, out); return }
  if (!x || typeof x !== 'object') return
  for (const [k, v] of Object.entries(x)) {
    if (typeof v === 'string' && k === 'spell') out.spell.add(v)
    else if (typeof v === 'string' && (k === 'applies' || (k === 'effect' && !('name' in x)))) out.effect.add(v)
    else if (typeof v === 'string' && k === 'feat') out.feat.add(v)
    else refs(v, out)
  }
}

/** The homebrew (keys) and books (names) a document can't be used without, from what it names. `self`: its own key. */
export function autoNeeds(doc: unknown, reg: Registry, entries: HomebrewEntry[], self?: string): { homebrew: string[]; books: string[] } {
  const r = { spell: new Set<string>(), effect: new Set<string>(), feat: new Set<string>() }
  refs(doc, r)
  const homebrew = new Set<string>(), books = new Set<string>()
  const optional = (b?: string) => !!b && b !== 'Homebrew' && !!reg.rules.books?.some((x) => x.name === b && !x.required)
  const add = (key: string, book?: string) => {
    if (key === self) return
    if (entries.some((e) => e.key === key)) homebrew.add(key)
    else if (optional(book)) books.add(book!)
  }
  for (const id of r.spell) add(`spell:${id}`, Object.hasOwn(reg.spells, id) ? reg.spells[id].book : undefined)
  for (const id of r.feat) add(`feat:${id}`, Object.hasOwn(reg.feats, id) ? reg.feats[id].book : undefined)
  for (const id of r.effect) add(`rules:effect-${id}`)
  return { homebrew: [...homebrew].sort(), books: [...books].sort() }
}

/** What a document says it needs, without what's worked out from what it uses: what was added by hand. */
export function chosenNeeds(doc: Record<string, unknown>, reg: Registry, entries: HomebrewEntry[], self?: string): { needs: string[]; needsBooks?: string[] } {
  const was = autoNeeds(doc, reg, entries, self)
  const needs = (Array.isArray(doc.needsHomebrew) ? doc.needsHomebrew.map(String) : []).filter((k) => !was.homebrew.includes(k))
  const books = Array.isArray(doc.needsBooks) ? doc.needsBooks.map(String).filter((b) => !was.books.includes(b)) : undefined
  return { needs, ...(books ? { needsBooks: books } : {}) }
}
/** Both together, as the file has them. */
export const allNeeds = (auto: { homebrew: string[]; books: string[] }, needs: string[], needsBooks: string[] = []) =>
  ({ needs: [...new Set([...auto.homebrew, ...needs])], needsBooks: [...new Set([...auto.books, ...needsBooks])] })
