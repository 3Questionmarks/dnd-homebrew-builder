import { bookIn } from './brew/book'
import { effectIn } from './effectDoc'
import { parseAllDocuments } from 'yaml'
import type { CardDef, Feature, ItemDef, Registry, RulesDef } from './types'
import { applyBase, wieldedAs } from './items'
import { readMarks } from './marks'
import { needsDm, requiresCheck, requiresText } from './prereq'

// Every .yaml/.yml/.json file under /content is bundled at build time.
// (A static site can't list folders at runtime, so Vite builds the file list for us.)
const bundled = import.meta.glob(['/content/**/*.{yaml,yml,json}', '!/content/loot.yaml'], {
  query: '?raw', import: 'default', eager: true,
}) as Record<string, string>

export interface LocalFile { name: string; text: string }

type Kind = 'rules' | 'class' | 'subclass' | 'species' | 'background' | 'feat' | 'option' | 'item' | 'spell' | 'creature' | 'glossary'
const FOLDER_KIND: Record<string, Kind> = {
  classes: 'class', species: 'species', backgrounds: 'background', feats: 'feat', options: 'option', items: 'item', spells: 'spell', creatures: 'creature', glossary: 'glossary',
}
const COLLECTION: Record<Exclude<Kind, 'rules'>, keyof Registry> = {
  class: 'classes', subclass: 'subclasses', species: 'species', background: 'backgrounds',
  feat: 'feats', option: 'options', item: 'items', spell: 'spells', creature: 'creatures', glossary: 'glossary',
}

type Swappable = { id: string; source?: string; switchedOff?: boolean; replaces?: string; alongside?: string; replacedBy?: string[]; alongsideBy?: string[]; needsHomebrew?: unknown[]; needsBooks?: unknown[]; unmet?: string[] }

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

export function parseDocs(text: string, isJson: boolean): unknown[] {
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

const cardText = (c: CardDef) => `[use=Use Card]As a Magic action, you hold up the card, and its magic takes effect on you as if you had drawn it from a deck. The card then disappears.

**${c.title}.** ${c.text}[/use]`

export function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
}

/** How a thing in a homebrew file is told apart from the others, e.g. "feat:lucky"; undefined if it isn't readable content. */
export function entryKey(d: Record<string, unknown>): string | undefined {
  const kind = String(d.kind ?? '')
  if (kind !== 'rules' && !Object.hasOwn(COLLECTION, kind)) return undefined
  let id: string
  const own = effectIn(d)
  const book = bookIn(d)
  if (own) id = `effect-${String(own.id ?? slug(own.name))}`
  else if (book) id = `book-${slug(book.name.slice(0, 120))}`
  else if (kind === 'rules') {
    id = Object.keys(d).filter((k) => k !== 'kind' && k !== 'book').sort()
      .map((k) => (d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]) ? `${k}(${Object.keys(d[k]).sort().join(',')})` : k)).join('+').slice(0, 180)
  } else if (d.patch) id = `patch-${String(d.patch)}`
  else if (!d.name) return undefined
  else id = kind === 'glossary' ? `${String(d.category ?? 'rule')}-${slug(String(d.name).slice(0, 120))}` : String(d.id ?? slug(String(d.name).slice(0, 120)))
  return `${kind}:${id}`.slice(0, 200)
}

// What's switched off is kept as a list: "*" for all of a source, a kind ("feat") or one entry ("feat:lucky").
// A book's have the book in front.
export const bookPrefix = (book: string) => `@${book}/`
/** A homebrew book switched off as a whole: everything of yours in it, added to it later too. */
export const bookOffKey = (book: string) => `book:${book}`
export const isOff = (off: ReadonlySet<string>, prefix: string, key: string) =>
  off.has(`${prefix}*`) || off.has(prefix + key.slice(0, key.indexOf(':'))) || off.has(prefix + key)

/** The app's own files never change, so they're only read once. */
const parsed = new Map<string, unknown[]>()

/** Everything there is. What's in `sourcesOff` is marked as switched off, or for changes to something else, left out. */
export function buildRegistry(local: LocalFile[] = [], sourcesOff: string[] = []): Registry {
  const off = new Set(sourcesOff)
  const reg: Registry = {
    rules: { abilities: [], skills: [], maxLevel: 20, formulas: {} },
    classes: {}, subclasses: {}, species: {}, backgrounds: {}, feats: {}, options: {}, items: {}, spells: {}, creatures: {}, itemAlias: {}, glossary: {},
    errors: [], files: [], local,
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
      docs = parsed.get(src.file) ?? parseDocs(src.text, src.file.endsWith('.json'))
      if (src.origin === 'bundled') parsed.set(src.file, docs)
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
      if (!kind || (kind !== 'rules' && !(kind in COLLECTION))) {
        reg.errors.push({ file: src.file, message: 'Unknown content kind. Add `kind: class|subclass|species|background|feat|option|item|spell|creature|rules`.' })
        continue
      }
      const key = src.origin === 'local' ? entryKey({ ...d, kind }) : undefined, isLocalOff = !!key && (isOff(off, '', key) || (typeof d.book === 'string' && off.has(bookOffKey(d.book))))
      if (isLocalOff && (kind === 'rules' || d.patch)) continue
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
      if (kind === 'class' && d.multiclass) {
        // one ability can be written without a list of its own: [str] is [[str]]
        const m = d.multiclass as { abilities?: unknown; features?: unknown }, all = Array.isArray(m.abilities) ? m.abilities : []
        d.multiclass = { abilities: all.map((a: unknown) => [a].flat().map(String)), features: Array.isArray(m.features) ? m.features : [] }
      }
      if (kind === 'option') {
        if (!d.list) { reg.errors.push({ file: src.file, message: `Option "${d.name}" needs \`list: <the list it's in>\`` }); continue }
        d.listName = (d.listName as string) ?? String(d.list); d.list = slug(String(d.list))
        // who can take it: a bare id is a class's
        if (d.for !== undefined) d.for = [d.for].flat().map(String).map((w) => (w.includes(':') ? w : `class:${w}`))
      }
      if (kind === 'class' && typeof d.hitDie !== 'number') {
        reg.errors.push({ file: src.file, message: `Class "${d.name}" needs a numeric hitDie` })
      }
      if (kind === 'glossary') {
        d.category = (d.category as string) ?? 'rule'
        d.id = `${d.category}:${slug(String(d.name))}`
      }
      if (kind !== 'item' && kind !== 'spell' && kind !== 'creature' && kind !== 'glossary' && !Array.isArray(d.features)) d.features = []
      if (kind === 'item' && !d.type) d.type = 'gear'
      if (kind === 'spell') d.level = Math.max(0, Math.min(9, Math.round(Number(d.level) || 0)))
      // a card says what it does once, for the deck and for the item
      if (kind === 'item' && d.card) d.description = d.description ? `${String(d.description)}\n\n**Drawn from a Deck.** ${(d.card as CardDef).text}` : cardText(d.card as CardDef)
      const coll = reg[COLLECTION[kind]] as Record<string, { switchedOff?: boolean } | undefined>
      if (isLocalOff) {
        // what it replaced is back; and a term nobody can have needs no keeping
        const had = coll[d.id as string]
        if ((had && !had.switchedOff) || (kind === 'glossary' && d.category !== 'condition')) continue
        d.switchedOff = true
      } else if (src.origin === 'bundled' && kind !== 'glossary' && off.size && isOff(off, bookPrefix(String(d.book)), `${kind}:${String(d.id)}`)) d.switchedOff = true
      // later files win: browser homebrew can replace bundled content with the same id
      coll[d.id as string] = d
      ids.push(d.id as string)
    }
    reg.files.push({ file: src.file, kind: fileKind, ids, origin: src.origin })
  }

  // what needs homebrew that's missing or switched off is switched off too, and so on down the line
  const swappable = ['class', 'subclass', 'species', 'background', 'feat', 'option', 'item', 'spell', 'creature'] as const
  const find = (key: string): Swappable | undefined => {
    if (key.startsWith('rules:effect-')) { const e = reg.rules.effects?.find((x) => x.id === key.slice(13)); return e && { id: e.id } }
    const i = key.indexOf(':'), kind = key.slice(0, i) as (typeof swappable)[number], id = key.slice(i + 1)
    if (!swappable.includes(kind)) return undefined
    const coll = reg[COLLECTION[kind]] as unknown as Record<string, Swappable>
    return Object.hasOwn(coll, id) ? coll[id] : undefined
  }
  for (let changed = true, round = 0; changed && round < 20; round++) {
    changed = false
    for (const kind of swappable) for (const d of Object.values(reg[COLLECTION[kind]] as unknown as Record<string, Swappable>)) {
      if (d.switchedOff || (!Array.isArray(d.needsHomebrew) && !Array.isArray(d.needsBooks))) continue
      const unmet = [...(Array.isArray(d.needsHomebrew) ? d.needsHomebrew : []).map(String).filter((k) => { const t = find(k); return !t || (t.switchedOff && !t.replacedBy?.length) }),
        ...(Array.isArray(d.needsBooks) ? d.needsBooks : []).map(String).filter((b) => off.has(`${bookPrefix(b)}*`)).map((b) => `book:${b}`)]
      if (unmet.length) { d.unmet = unmet; d.switchedOff = true; changed = true }
    }
  }
  // homebrew that replaces something hides it, as if switched off; one alongside it is offered with it
  for (const kind of swappable) {
    const coll = reg[COLLECTION[kind]] as unknown as Record<string, Swappable>
    for (const d of Object.values(coll)) for (const [k, by] of [['replaces', 'replacedBy'], ['alongside', 'alongsideBy']] as const) {
      const id = d[k]
      if (!id || d.switchedOff) continue
      const t = Object.hasOwn(coll, id) ? coll[id] : undefined
      if (!t || t === d) { reg.errors.push({ file: d.source ?? '?', message: `${k}: no ${kind} with id "${id}"` }); continue }
      t[by] = [...(t[by] ?? []), d.id]
      if (by === 'replacedBy') t.switchedOff = true
    }
  }
  for (const sc of Object.values(reg.subclasses)) {
    if (!reg.classes[sc.class]) {
      reg.errors.push({ file: sc.source ?? '?', message: `Subclass "${sc.name}" points at unknown class "${sc.class}"` })
    }
  }
  for (const it of Object.values(reg.items)) if (it.description?.includes('[use=') || it.variants?.some((v) => v.description?.includes('[use='))) {
    reg.items[it.id] = { ...readMarks(it), ...(it.variants && { variants: it.variants.map(readMarks) }) }
  }
  expandMagicBases(reg)
  // generic forms fill in what a magic item leaves out (a ring's weight, a staff's…)
  for (const it of Object.values(reg.items)) {
    const g = it.generic ? reg.items[it.generic] : undefined
    if (g && it.weight === undefined) it.weight = g.weight
  }
  // prerequisites written as parts, once everything they name is in
  for (const ft of [...Object.values(reg.feats), ...Object.values(reg.options)]) {
    if (!Array.isArray(ft.requires) || !ft.requires.length) continue
    ft.prerequisite ??= requiresText(ft.requires, reg) || undefined
    ft.prerequisiteCheck ??= requiresCheck(ft.requires, ft.id)
    if (needsDm(ft.requires)) ft.prerequisiteDm ??= requiresCheck(ft.requires, ft.id, true)
  }
  ownEffects(reg)
  return reg
}

/** A feature's own effect (`effect`), which using it switches on: added to the effects, as `applies`. */
function ownEffects(reg: Registry) {
  const walk = (fs: Feature[] | undefined, owner: string) => {
    for (const f of fs ?? []) {
      if (f.effect && typeof f.effect === 'object') {
        const id = slug(`own ${owner} ${f.name ?? 'effect'}`)
        if (!(reg.rules.effects ??= []).some((e) => e.id === id)) reg.rules.effects.push({ group: 'Features', ...f.effect, id, name: f.effect.name || f.name })
        f.applies ??= id
      }
      for (const c of f.choices ?? []) for (const o of c.options ?? []) walk(o.features, `${owner} ${o.name}`)
    }
  }
  for (const [kind, coll] of [['class', reg.classes], ['subclass', reg.subclasses], ['species', reg.species], ['background', reg.backgrounds], ['feat', reg.feats], ['option', reg.options]] as const) {
    for (const x of Object.values(coll as Record<string, { id: string; features?: Feature[] }>)) walk(x.features, `${kind} ${x.id}`)
  }
}

// ---- magic weapons / armor / ammunition made from a mundane item ----------------------------------
// A magic item with `base:` ("Any Simple or Martial", "Longsword or Shortsword", "Any Medium or Heavy,
// Except Hide Armor", "Any Ammunition", "Shield"…) lists the mundane items it can be made from in
// `baseOptions`; each copy a character owns picks one (see engine/items.ts). A +N version becomes a real
// bonus (attack/damage for weapons, AC for armor/shields).

const normName = (s: string) => s.toLowerCase().replace(/[-’']/g, ' ').replace(/\s+armor$/, '').replace(/\s+/g, ' ').trim()

export function basesFor(spec: string, items: ItemDef[]): ItemDef[] {
  const weapons = items.filter((i) => i.type === 'weapon' && !i.tags?.includes('magic'))
  const armor = items.filter((i) => i.type === 'armor' && !i.tags?.includes('magic'))
  const ammo = items.filter((i) => i.type === 'ammunition' && !i.tags?.includes('magic'))
  const melee = weapons.filter((w) => !w.ranged)
  const s = spec.toLowerCase()
  const out = new Set<ItemDef>()
  if (/any ammunition/.test(s)) ammo.forEach((x) => out.add(x))
  // "Any Weapon that Deals Bludgeoning Damage", "Any Martial Weapon", "Any Sword"
  const deals = s.match(/any weapon that deals (\w+) damage/)?.[1], cat = s.match(/any (simple|martial) weapon/)?.[1], kind = s.match(/any (bow|crossbow|sword)\b/)?.[1]
  const KINDS: Record<string, RegExp> = { bow: /(^|\s|long|short)bow$/i, crossbow: /crossbow$/i, sword: /sword|rapier|scimitar/i }
  if (deals) weapons.filter((w) => w.damageType === deals).forEach((x) => out.add(x))
  else if (cat) weapons.filter((w) => w.category === cat).forEach((x) => out.add(x))
  else if (kind) weapons.filter((w) => KINDS[kind].test(w.name)).forEach((x) => out.add(x))
  else if (/any (simple or martial|weapon)/.test(s)) weapons.forEach((x) => out.add(x))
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

function expandMagicBases(reg: Registry) {
  for (const it of Object.values(reg.items)) {
    const as = it.wieldAs ?? (it.type === 'staff' && it.tags?.includes('magic') ? 'Quarterstaff' : false)
    const b = as && Object.values(reg.items).find((x) => x.type === 'weapon' && !x.base && x.name === as)
    if (b) reg.items[it.id] = wieldedAs(it, b)
  }
  const items = Object.values(reg.items)
  for (const g of items) {
    // versions merged into one entry: their old ids still resolve
    for (const v of g.variants ?? []) if (v.id !== g.id) reg.itemAlias[v.id] = { itemId: g.id, variant: v.id }
    if (!g.base || !g.tags?.includes('magic')) continue
    const bases = basesFor(g.base, items)
    if (bases.length === 0) continue
    // one possible base and no versions: just bake the base's stats in (Sun Blade = a Longsword)
    if (bases.length === 1 && !g.variants?.length) reg.items[g.id] = applyBase(g, bases[0], false)
    else reg.items[g.id] = { ...g, baseOptions: bases.map((b) => b.id) }
  }
}

function mergeRules(into: RulesDef, from: Partial<RulesDef>) {
  if (from.abilities) into.abilities = from.abilities
  if (from.skills) into.skills = from.skills
  if (from.languages) into.languages = from.languages
  if (from.alignments) into.alignments = from.alignments
  if (from.lifestyles) into.lifestyles = from.lifestyles
  if (from.focuses) into.focuses = [...new Map([...(into.focuses ?? []), ...from.focuses].map((f) => [f.id, f])).values()]
  if (from.personalityByAlignment) into.personalityByAlignment = { ...into.personalityByAlignment, ...from.personalityByAlignment }
  if (from.startingWealth) into.startingWealth = from.startingWealth
  if (from.maxLevel) into.maxLevel = from.maxLevel
  if (from.formulas) into.formulas = { ...into.formulas, ...from.formulas }
  if (from.features) into.features = from.features
  if (from.xpTable) into.xpTable = from.xpTable
  if (from.conditionRules) into.conditionRules = { ...into.conditionRules, ...from.conditionRules }
  if (from.potionMix) into.potionMix = from.potionMix
  if (from.itemProperties) {
    const byId = new Map((into.itemProperties ?? []).map((p) => [p.id, p]))
    for (const p of from.itemProperties) byId.set(p.id, p)
    into.itemProperties = [...byId.values()]
  }
  if (from.effects) {
    const byId = new Map((into.effects ?? []).map((e) => [e.id, e]))
    for (const e of from.effects) byId.set(e.id, e)
    into.effects = [...byId.values()]
  }
  if (from.books) into.books = [...(into.books ?? []).filter((b) => !from.books!.some((x) => x.name === b.name)), ...from.books]
  if (from.options) {
    const byId = new Map((into.options ?? []).map((o) => [o.id, o]))
    for (const o of from.options) byId.set(o.id, o)
    into.options = [...byId.values()]
  }
}
