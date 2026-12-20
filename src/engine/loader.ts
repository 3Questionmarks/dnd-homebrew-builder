import { parseAllDocuments } from 'yaml'
import type { Registry, RulesDef } from './types'

// Every .yaml/.yml/.json file under /content is bundled at build time.
// (A static site can't list folders at runtime, so Vite builds the file list for us.)
const bundled = import.meta.glob('/content/**/*.{yaml,yml,json}', {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>

export interface LocalFile { name: string; text: string }

type Kind = 'rules' | 'class' | 'subclass' | 'species' | 'background' | 'feat' | 'item'
const FOLDER_KIND: Record<string, Kind> = {
  classes: 'class', species: 'species', backgrounds: 'background', feats: 'feat', items: 'item',
}
const COLLECTION: Record<Exclude<Kind, 'rules'>, keyof Registry> = {
  class: 'classes', subclass: 'subclasses', species: 'species', background: 'backgrounds',
  feat: 'feats', item: 'items',
}

/** Work out what a file is from its path, e.g. /content/classes/fighter/champion.yaml -> subclass of fighter. */
function inferFromPath(path: string): { kind?: Kind; parentClass?: string } {
  const parts = path.replace(/^\/content\//, '').split('/')
  const base = parts[parts.length - 1].replace(/\.(ya?ml|json)$/, '')
  if (parts.length === 1 && base === 'rules') return { kind: 'rules' }
  if (parts[0] === 'classes' && parts.length === 3) {
    // classes/<class>/class.yaml is the class; anything else in that folder is a subclass
    return base === 'class' ? { kind: 'class' } : { kind: 'subclass', parentClass: parts[1] }
  }
  return { kind: FOLDER_KIND[parts[0]] }
}

function parseDocs(text: string, isJson: boolean): unknown[] {
  if (isJson) {
    const v = JSON.parse(text)
    return Array.isArray(v) ? v : [v]
  }
  const out: unknown[] = []
  for (const doc of parseAllDocuments(text)) {
    if (doc.errors.length) throw new Error(doc.errors[0].message)
    const v = doc.toJS()
    if (v == null) continue
    if (Array.isArray(v)) out.push(...v)
    else out.push(v)
  }
  return out
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
}

export function buildRegistry(local: LocalFile[] = []): Registry {
  const reg: Registry = {
    rules: { abilities: [], skills: [], maxLevel: 20, formulas: {} },
    classes: {}, subclasses: {}, species: {}, backgrounds: {}, feats: {}, items: {},
    errors: [], files: [],
  }

  const sources: { file: string; text: string; origin: 'bundled' | 'local' }[] = [
    // rules.yaml first so everything else can rely on it
    ...Object.entries(bundled)
      .sort(([a], [b]) => (a.endsWith('/rules.yaml') ? -1 : b.endsWith('/rules.yaml') ? 1 : a.localeCompare(b)))
      .map(([file, text]) => ({ file, text, origin: 'bundled' as const })),
    ...local.map((f) => ({ file: `local:${f.name}`, text: f.text, origin: 'local' as const })),
  ]

  for (const src of sources) {
    if (src.file.endsWith('README.md')) continue
    let docs: unknown[]
    try {
      docs = parseDocs(src.text, src.file.endsWith('.json'))
    } catch (e) {
      reg.errors.push({ file: src.file, message: `Parse error: ${(e as Error).message}` })
      continue
    }
    const inferred = src.origin === 'bundled' ? inferFromPath(src.file) : {}
    const ids: string[] = []
    let fileKind = inferred.kind ?? '?'
    for (const raw of docs) {
      if (typeof raw !== 'object' || raw === null) {
        reg.errors.push({ file: src.file, message: 'Each entry must be an object' })
        continue
      }
      const d = raw as Record<string, unknown>
      const kind = (d.kind as Kind | undefined) ?? inferred.kind
      fileKind = kind ?? fileKind
      if (!kind) {
        reg.errors.push({ file: src.file, message: 'Unknown content kind. Add `kind: class|subclass|species|background|feat|item|rules`.' })
        continue
      }
      if (kind === 'rules') {
        mergeRules(reg.rules, d as Partial<RulesDef>)
        ids.push('rules')
        continue
      }
      if (!d.name) {
        reg.errors.push({ file: src.file, message: `A ${kind} entry is missing \`name\`` })
        continue
      }
      d.id = (d.id as string) ?? slug(String(d.name))
      d.source = src.origin === 'local' ? 'Homebrew (browser)' : src.file.replace(/^\/content\//, '')
      d.book = (d.book as string) ?? (src.origin === 'local' ? 'Homebrew' : 'Core Rules')
      if (kind === 'subclass') {
        d.class = (d.class as string) ?? inferred.parentClass
        if (!d.class) {
          reg.errors.push({ file: src.file, message: `Subclass "${d.name}" needs \`class: <class id>\`` })
          continue
        }
      }
      if (kind === 'class' && typeof d.hitDie !== 'number') {
        reg.errors.push({ file: src.file, message: `Class "${d.name}" needs a numeric hitDie` })
      }
      if (kind !== 'item' && !Array.isArray(d.features)) d.features = []
      if (kind === 'item' && !d.type) d.type = 'gear'
      const coll = reg[COLLECTION[kind]] as Record<string, unknown>
      // later files win: browser homebrew can replace bundled content with the same id
      coll[d.id as string] = d
      ids.push(d.id as string)
    }
    reg.files.push({ file: src.file, kind: fileKind, ids, origin: src.origin })
  }

  for (const sc of Object.values(reg.subclasses)) {
    if (!reg.classes[sc.class]) {
      reg.errors.push({ file: sc.source ?? '?', message: `Subclass "${sc.name}" points at unknown class "${sc.class}"` })
    }
  }
  return reg
}

function mergeRules(into: RulesDef, from: Partial<RulesDef>) {
  if (from.abilities) into.abilities = from.abilities
  if (from.skills) into.skills = from.skills
  if (from.maxLevel) into.maxLevel = from.maxLevel
  if (from.formulas) into.formulas = { ...into.formulas, ...from.formulas }
  if (from.features) into.features = from.features
  if (from.xpTable) into.xpTable = from.xpTable
  if (from.options) {
    const byId = new Map((into.options ?? []).map((o) => [o.id, o]))
    for (const o of from.options) byId.set(o.id, o)
    into.options = [...byId.values()]
  }
}
