import { parseAllDocuments } from 'yaml'
import type { ItemDef, Registry, RulesDef } from './types'

// Every .yaml/.yml/.json file under /content is bundled at build time.
// (A static site can't list folders at runtime, so Vite builds the file list for us.)
const bundled = import.meta.glob('/content/**/*.{yaml,yml,json}', {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>

export interface LocalFile { name: string; text: string }

type Kind = 'rules' | 'class' | 'subclass' | 'species' | 'background' | 'feat' | 'item' | 'glossary'
const FOLDER_KIND: Record<string, Kind> = {
  classes: 'class', species: 'species', backgrounds: 'background', feats: 'feat', items: 'item', glossary: 'glossary',
}
const COLLECTION: Record<Exclude<Kind, 'rules'>, keyof Registry> = {
  class: 'classes', subclass: 'subclasses', species: 'species', background: 'backgrounds',
  feat: 'feats', item: 'items', glossary: 'glossary',
}

/** Work out what a file is from its path, e.g. /content/classes/fighter/champion.yaml -> subclass of fighter. */
function inferFromPath(path: string): { kind?: Kind; parentClass?: string } {
  const parts = path.replace(/^\/content\//, '').split('/')
  const base = parts[parts.length - 1].replace(/\.(ya?ml|json)$/, '')
  if (parts.length === 1 && base === 'rules') return { kind: 'rules' }
  if (parts.length === 1 && base === 'glossary') return { kind: 'glossary' }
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
    classes: {}, subclasses: {}, species: {}, backgrounds: {}, feats: {}, items: {}, glossary: {},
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
    // an entry like `defaults: { book: ..., page: ... }` applies to the entries after it in the same file
    let defaults: Record<string, unknown> = {}
    for (const raw of docs) {
      if (typeof raw !== 'object' || raw === null) {
        reg.errors.push({ file: src.file, message: 'Each entry must be an object' })
        continue
      }
      if ('defaults' in raw && Object.keys(raw).length === 1) {
        defaults = { ...defaults, ...((raw as { defaults: Record<string, unknown> }).defaults ?? {}) }
        continue
      }
      const d = { ...defaults, ...(raw as Record<string, unknown>) }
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
      // `patch: <id>` adds or replaces fields on an entry loaded earlier (e.g. lore on a bundled species)
      if (d.patch) {
        const coll = reg[COLLECTION[kind]] as unknown as Record<string, Record<string, unknown>>
        const target = coll[String(d.patch)]
        if (!target) {
          reg.errors.push({ file: src.file, message: `patch: no ${kind} with id "${d.patch}"` })
          continue
        }
        const { patch: _p, kind: _k, ...fields } = d
        void _p; void _k
        coll[String(d.patch)] = { ...target, ...fields }
        ids.push(String(d.patch))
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
      if (kind === 'glossary') {
        d.category = (d.category as string) ?? 'rule'
        d.id = `${d.category}:${slug(String(d.name))}`
      }
      if (kind !== 'item' && kind !== 'glossary' && !Array.isArray(d.features)) d.features = []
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
  expandMagicBases(reg)
  return reg
}

// ---- magic weapons / armor / ammunition made from a mundane item ----------------------------------
// A magic item with `base:` ("Any Simple or Martial", "Longsword or Shortsword", "Any Medium or Heavy,
// Except Hide Armor", "Any Ammunition", "Shield"…) becomes one specific item per valid base item, with
// the base's real stats (damage, AC, properties, weight). The generic entry stays as `generic: true` and
// isn't listed. A +N in the name becomes a real bonus (attack/damage for weapons, AC for armor/shields).

const normName = (s: string) => s.toLowerCase().replace(/[-’']/g, ' ').replace(/\s+armor$/, '').replace(/\s+/g, ' ').trim()
const SINGULAR: Record<string, string> = { Arrows: 'Arrow', Bolts: 'Bolt', 'Firearm Bullets': 'Firearm Bullet', 'Sling Bullets': 'Sling Bullet', Needles: 'Needle' }

export function basesFor(spec: string, items: ItemDef[]): ItemDef[] {
  const weapons = items.filter((i) => i.type === 'weapon' && !i.tags?.includes('magic'))
  const armor = items.filter((i) => i.type === 'armor' && !i.tags?.includes('magic'))
  const ammo = items.filter((i) => i.type === 'ammunition' && !i.tags?.includes('magic'))
  const melee = weapons.filter((w) => !w.ranged)
  const s = spec.toLowerCase()
  const out = new Set<ItemDef>()
  if (/any ammunition/.test(s)) ammo.forEach((x) => out.add(x))
  if (/any (simple or martial|weapon)/.test(s)) weapons.forEach((x) => out.add(x))
  if (/any melee weapon/.test(s)) melee.forEach((x) => out.add(x))
  if (/^any (light|medium|heavy)/.test(s) || /^any armor/.test(s)) {
    const kinds = ['light', 'medium', 'heavy'].filter((k) => s.split(/except/)[0].includes(k))
    armor.filter((a) => kinds.includes(a.armorType ?? '')).forEach((x) => out.add(x))
  }
  if (out.size === 0) {
    // an explicit list: "Glaive, Greatsword, Longsword, or Scimitar" / "Half-Plate Armor or Plate Armor" / "Shield"
    const all = [...weapons, ...armor, ...items.filter((i) => i.type === 'shield')]
    for (const part of spec.split(/,\s*(?:or\s+)?|\s+or\s+/)) {
      const hit = all.find((i) => normName(i.name) === normName(part))
      if (hit) out.add(hit)
    }
  }
  const ex = s.match(/except ([\w\s-]+)/)
  return [...out].filter((x) => !ex || normName(x.name) !== normName(ex[1]))
}

function specificName(name: string, base: ItemDef, many: boolean) {
  const baseName = SINGULAR[base.name] ?? base.name
  const plus = name.match(/^(Weapon|Armor|Ammunition|Shield), (\+\d)$/)
  if (plus) return `${plus[2]} ${baseName}`
  if (/\b(Weapon|Armor|Ammunition)\b/.test(name)) return name.replace(/\b(Weapon|Armor|Ammunition)\b/, baseName)
  return many ? `${name} (${baseName})` : name
}

function expandMagicBases(reg: Registry) {
  const items = Object.values(reg.items)
  for (const g of items) {
    if (!g.base || !g.tags?.includes('magic') || g.generic) continue
    const bases = basesFor(g.base, items)
    if (bases.length === 0) continue
    const bonus = +(g.name.match(/, \+(\d)$/)?.[1] ?? 0)
    const single = bases.length === 1
    for (const b of bases) {
      const id = single ? g.id : `${g.id}__${b.id}`
      const it: ItemDef = {
        ...b, ...g, id, name: single && !/, \+\d$/.test(g.name) ? g.name : specificName(g.name, b, !single), type: b.type, base: b.name, baseId: b.id,
        variantOf: single ? undefined : g.id,
        // stats come from the base item (magic ammunition is single pieces)
        category: b.category, damage: b.damage, damageType: b.damageType, versatile: b.versatile, properties: b.properties,
        range: b.range, ranged: b.ranged, mastery: b.mastery, armorType: b.armorType, ammo: b.ammo,
        weight: b.bundle ? (b.weight ?? 0) / b.bundle : b.weight, bundle: undefined, cost: g.cost,
      }
      if (bonus && (b.type === 'weapon' || b.type === 'ammunition')) it.bonus = bonus
      if (b.ac !== undefined) it.ac = bonus && (b.type === 'armor' || b.type === 'shield') ? `${b.ac} + ${bonus}` : b.ac
      reg.items[id] = it
    }
    if (!single) reg.items[g.id] = { ...g, generic: true }
  }
}

function mergeRules(into: RulesDef, from: Partial<RulesDef>) {
  if (from.abilities) into.abilities = from.abilities
  if (from.skills) into.skills = from.skills
  if (from.languages) into.languages = from.languages
  if (from.alignments) into.alignments = from.alignments
  if (from.lifestyles) into.lifestyles = from.lifestyles
  if (from.personalityByAlignment) into.personalityByAlignment = { ...into.personalityByAlignment, ...from.personalityByAlignment }
  if (from.startingWealth) into.startingWealth = from.startingWealth
  if (from.maxLevel) into.maxLevel = from.maxLevel
  if (from.formulas) into.formulas = { ...into.formulas, ...from.formulas }
  if (from.features) into.features = from.features
  if (from.xpTable) into.xpTable = from.xpTable
  if (from.books) into.books = [...(into.books ?? []).filter((b) => !from.books!.some((x) => x.name === b.name)), ...from.books]
  if (from.options) {
    const byId = new Map((into.options ?? []).map((o) => [o.id, o]))
    for (const o of from.options) byId.set(o.id, o)
    into.options = [...byId.values()]
  }
}
