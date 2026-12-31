// The homebrew editor's feats: a form the editor fills in, made into the same YAML the content files use, and back.
// Anything the form doesn't know is kept as it was, so editing a feat by hand and then here loses nothing.
import { stringify } from 'yaml'
import { slug } from '../loader'
import type { Feature, Registry , ScaleValue } from '../types'
import { givesOf, partsOf, type Gives } from './mods'
import { actionOf, emptyParts, featureOf, PART_KEYS, readParts, writeParts, type ActionForm, type ActionParts } from './actions'
import { modernNeed, requiresCheck, requiresText, type Need, type Requires } from '../prereq'

export interface FeatForm {
  id?: string
  name: string
  category: string
  /** an option, not a feat: the list it's in, as written, and who can take it (none: anything with the list) */
  list?: string
  for?: string[]
  repeatable: boolean
  /** taken more than once, each time's choices must be different */
  different: boolean
  tags: string[]
  /** new, or standing in for one of the app's feats (hiding it), or offered as a choice with it */
  swap: '' | 'replaces' | 'alongside'
  /** the feat it replaces or is offered with */
  of: string
  /** other homebrew it can't be used without, as `kind:id` */
  needs: string[]
  /** books it can't be used without, by name: hidden while one is switched off */
  needsBooks?: string[]
  /** the prerequisite: any one of these ways */
  requires: Requires
  /** its words, written by hand; '' = made from the parts */
  preText: string
  /** a prerequisite written as text and a check: what it was, kept while the parts aren't changed */
  kept?: { parts: string; text?: string; check?: string }
  description: string
  short: string
  /** its numbers that change as you level, for its own formulas only */
  scales: ScaleValue[]
  /** what using the feat itself does: as an Action or the like, its uses, a roll, an attack… */
  act: ActionParts
  /** what it gives: modifiers, and options the player picks between */
  gives: Gives
  book?: string
  page?: string
  /** what else was on the feat and its feature, kept */
  rest: Record<string, unknown>
  restFeature: Record<string, unknown>
  /** its other features, each an action (or a feature that isn't one) */
  actions: ActionForm[]
}

export const emptyFeat = (): FeatForm => ({ name: '', category: 'general', repeatable: false, different: false, tags: [], swap: '', of: '', needs: [], requires: [], preText: '', description: '', short: '', scales: [], gives: { mods: [], groups: [] }, rest: {}, restFeature: {}, act: emptyParts(), actions: [] })

const yamlOf = (v: unknown) => stringify(v, { lineWidth: 0 }).trim()

// ---------- prerequisites ----------

/** The prerequisite's words and its check. */
export function prerequisiteOf(f: FeatForm, reg: Registry): { text?: string; check?: string } {
  if (f.kept && f.kept.parts === JSON.stringify(f.requires) && !f.preText) return { text: f.kept.text, check: f.kept.check }
  const r = f.requires.filter((n) => Object.keys(n).length)
  return { text: f.preText.trim() || requiresText(r, reg) || undefined, check: r.length ? requiresCheck(r, f.id ?? slug(f.name)) : undefined }
}

/** A prerequisite written as words and a check, as parts: one way, or the check kept whole as "anything else". */
export function readPrerequisite(text: string | undefined, check: string | undefined, reg: Registry): Requires {
  if (!text && !check) return []
  const n: Need = {}
  let ok = true
  for (const p of (check ?? '').split(' && ').map((x) => x.trim()).filter(Boolean)) {
    const lv = p.match(/^level(?:\.total)? >= (\d+)$/), ab = p.match(/^score\.(\w+) >= (\d+)$/), any = p.match(/^\((.+)\)$/)
    if (lv && !n.level) n.level = +lv[1]
    else if (ab) n.scores = { ...n.scores, [ab[1]]: +ab[2] }
    else if (any && !n.anyScore) {
      const each = any[1].split(' || ').map((x) => x.trim().match(/^score\.(\w+) >= (\d+)$/))
      if (each.some((x) => !x)) { ok = false; break }
      n.anyScore = Object.fromEntries(each.map((x) => [x![1], +x![2]]))
    } else { ok = false; break }
  }
  const made = ok ? requiresText([n], reg) : ''
  if (ok && (text ?? '') === made) return [n]
  if (ok && made && text?.startsWith(`${made}, `)) return [{ ...n, note: text.slice(made.length + 2) }]
  if (ok && !made && text) return [{ note: text }]
  return [{ formula: { check: check ?? '1', text: text ?? '' } }]
}

// ---------- the whole feat ----------

const FEAT_KEYS = ['kind', 'id', 'name', 'category', 'list', 'listName', 'for', 'tags', 'prerequisite', 'prerequisiteCheck', 'requires', 'prerequisiteDm', 'description', 'short', 'repeatable', 'differentChoices', 'features', 'book', 'page', 'replaces', 'alongside', 'needsHomebrew', 'needsBooks']
const FEATURE_KEYS = ['name', 'description', 'short', 'effects', 'choices', 'scales', ...PART_KEYS]

/** A feat from a file, as the form. */
export function featForm(d: Record<string, unknown>, reg: Registry): FeatForm {
  const f = emptyFeat(), features = (d.features as Feature[] | undefined) ?? []
  f.id = d.id as string | undefined
  f.name = String(d.name ?? '')
  f.category = String(d.category ?? 'general')
  f.different = d.differentChoices === true
  if (d.kind === 'option' || d.list !== undefined) { f.list = String(d.listName ?? d.list ?? ''); f.for = d.for === undefined ? [] : [d.for].flat().map(String) }
  f.repeatable = !!d.repeatable
  f.tags = (d.tags as string[] | undefined) ?? []
  f.swap = typeof d.replaces === 'string' ? 'replaces' : typeof d.alongside === 'string' ? 'alongside' : ''
  f.of = f.swap ? String(d[f.swap]) : ''
  f.needs = Array.isArray(d.needsHomebrew) ? d.needsHomebrew.map(String) : []
  if (Array.isArray(d.needsBooks)) f.needsBooks = d.needsBooks.map(String)
  f.description = String(d.description ?? '')
  f.short = String(d.short ?? '')
  f.book = d.book as string | undefined
  f.page = d.page === undefined ? undefined : String(d.page)
  if (Array.isArray(d.requires)) { f.requires = (structuredClone(d.requires) as Requires).map(modernNeed); f.preText = String(d.prerequisite ?? '') }
  else if (d.prerequisite || d.prerequisiteCheck) {
    f.requires = readPrerequisite(d.prerequisite as string | undefined, d.prerequisiteCheck as string | undefined, reg).map(modernNeed)
    f.kept = { parts: JSON.stringify(f.requires), text: d.prerequisite as string | undefined, check: d.prerequisiteCheck as string | undefined }
  }
  f.rest = Object.fromEntries(Object.entries(d).filter(([k]) => !FEAT_KEYS.includes(k)))
  const [first, ...more] = features
  if (first) {
    const { parts, effects, kept } = readParts(first)
    f.act = parts
    f.scales = structuredClone(first.scales ?? [])
    f.gives = givesOf(effects, first.choices ?? [])
    f.restFeature = { ...Object.fromEntries(Object.entries(first).filter(([k]) => !FEATURE_KEYS.includes(k))), ...(Object.keys(kept).length ? { __kept: kept } : {}) }
    // a feature's own text that isn't the feat's is kept too
    for (const k of ['description', 'short'] as const) if (first[k] && first[k] !== d[k]) f.restFeature[k] = first[k]
    if (first.name && first.name !== d.name) f.restFeature.name = first.name
  }
  f.actions = more.map(actionOf)
  return f
}

/** The feat the form makes, without `kind`. */
export function featOf(f: FeatForm): Record<string, unknown> {
  const { effects, choices } = partsOf(f.gives), { __kept, ...restFeature } = f.restFeature as { __kept?: Record<string, unknown> }
  const w = writeParts(f.act, f.name.trim(), effects, __kept), r = f.requires.filter((n) => Object.keys(n).length)
  // kept as it was written while it's the same; otherwise as parts, the words and check made from them when it loads
  const pre = f.kept && f.kept.parts === JSON.stringify(f.requires) && !f.preText
    ? { ...(f.kept.text ? { prerequisite: f.kept.text } : {}), ...(f.kept.check ? { prerequisiteCheck: f.kept.check } : {}) }
    : { ...(f.preText.trim() ? { prerequisite: f.preText.trim() } : {}), ...(r.length ? { requires: r } : {}) }
  const feature: Record<string, unknown> = {
    name: f.name.trim(), ...w.fields,
    ...(w.effects.length ? { effects: w.effects } : {}), ...(choices.length ? { choices } : {}),
    ...restFeature,
  }
  const id = f.id && f.id !== slug(f.name) ? f.id : undefined
  const scales = f.scales.filter((s) => s.name.trim()).map((s) => ({ ...(s.id && s.id !== slug(s.name) ? { id: s.id } : {}), name: s.name.trim(), values: s.values, ...(s.by ? { by: s.by } : {}) }))
  return {
    ...(id ? { id } : {}), name: f.name.trim(), ...(f.list !== undefined ? { list: f.list.trim(), ...(f.for?.length ? { for: f.for } : {}) } : { category: f.category }),
    ...(f.tags.length ? { tags: f.tags } : {}), ...(f.repeatable ? { repeatable: true, ...(f.different ? { differentChoices: true } : {}) } : {}),
    ...(f.swap && f.of ? { [f.swap]: f.of } : {}), ...(f.needs.length ? { needsHomebrew: f.needs } : {}), ...(f.needsBooks?.length ? { needsBooks: f.needsBooks } : {}),
    ...pre,
    ...(f.description.trim() ? { description: f.description.trim() } : {}), ...(f.short.trim() ? { short: f.short.trim() } : {}),
    ...(f.book ? { book: f.book } : {}), ...(f.page ? { page: /^\d+$/.test(f.page) ? +f.page : f.page } : {}),
    ...f.rest,
    // every feature of it reads its scaling values
    features: [feature, ...f.actions.map(featureOf)].map((x) => (scales.length ? { ...x, scales } : x)),
  }
}

/** A homebrew file of one feat, or option. */
export const featFile = (feat: Record<string, unknown>) => `${yamlOf({ kind: feat.list !== undefined ? 'option' : 'feat', ...feat })}\n`
/** The same as a file for the site's content/feats/ (or content/options/). */
export const featSiteFile = (feat: Record<string, unknown>) => {
  const dir = feat.list !== undefined ? 'options' : 'feats'
  return { path: `content/${dir}/${slug(String(feat.id ?? feat.name)) || 'new'}.yaml`, text: `# Made with the Homebrew editor. Goes in content/${dir}/, and needs no "kind".\n${yamlOf([feat])}\n` }
}
/** A new option, in a list */
export const emptyOption = (list = ''): FeatForm => ({ ...emptyFeat(), list, for: [] })
