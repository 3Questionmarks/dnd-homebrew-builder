// The tooltip (glossary entry) form's model: what the form shows, read from an entry and written back.
import { stringify } from 'yaml'
import { slug } from '../compute'

export interface TipForm {
  name: string
  /** rule, condition, action, or one of your own */
  category: string
  /** other words it's found by: "save" for Saving Throw */
  aliases: string[]
  short: string
  description: string
  book?: string
  page?: string
  /** what the form doesn't show, kept as it was */
  rest: Record<string, unknown>
}
const KEYS = ['kind', 'name', 'category', 'aliases', 'short', 'description', 'book', 'page', 'id']

export const emptyTip = (): TipForm => ({ name: '', category: 'rule', aliases: [], short: '', description: '', rest: {} })

export function tipForm(d: Record<string, unknown>): TipForm {
  return {
    name: String(d.name ?? ''), category: String(d.category ?? 'rule'),
    aliases: Array.isArray(d.aliases) ? d.aliases.map(String) : [],
    short: String(d.short ?? ''), description: String(d.description ?? ''),
    ...(d.book ? { book: String(d.book) } : {}), ...(d.page !== undefined ? { page: String(d.page) } : {}),
    rest: Object.fromEntries(Object.entries(d).filter(([k]) => !KEYS.includes(k))),
  }
}

export function tipOf(f: TipForm): Record<string, unknown> {
  const aliases = f.aliases.map((a) => a.trim()).filter(Boolean)
  return {
    name: f.name.trim(), category: slug(f.category) || 'rule',
    ...(aliases.length ? { aliases } : {}),
    ...(f.short.trim() ? { short: f.short.trim() } : {}),
    description: f.description.trim(),
    ...(f.book ? { book: f.book } : {}), ...(f.page ? { page: /^\d+$/.test(f.page) ? +f.page : f.page } : {}),
    ...f.rest,
  }
}

const yamlOf = (v: unknown) => stringify(v, { lineWidth: 0 }).trim()
export const tipFile = (t: Record<string, unknown>) => `${yamlOf({ kind: 'glossary', ...t })}\n`
/** The tag that shows it in a description: [r]Name[/r], [c]…[/c], [a]…[/a], or [its category]…[/its category] */
export const tagOf = (category: string) => ({ rule: 'r', condition: 'c', action: 'a' } as Record<string, string>)[category] ?? category
/** The same entry for the end of the site's content/glossary.yaml. */
export const tipSiteText = (t: Record<string, unknown>) => `# Made with the Homebrew editor. Add it to the end of content/glossary.yaml.\n${yamlOf([t])}\n`
