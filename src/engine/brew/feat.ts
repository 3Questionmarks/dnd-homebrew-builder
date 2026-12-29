// The homebrew editor's feats: a form the editor fills in, made into the same YAML the content files use, and back.
// Anything the form doesn't know is kept as it was, so editing a feat by hand and then here loses nothing.
import { parse as parseYaml, stringify } from 'yaml'
import { slug } from '../loader'
import type { Choice, Effect, Feature, Registry } from '../types'
import { requiresCheck, requiresText, type Need, type Requires } from '../prereq'

/** One thing the feat gives, as the editor shows it. `raw` is anything else, kept as YAML. */
export type Benefit =
  | { kind: 'asi'; abilities: string[]; amount: number }
  | { kind: 'bonus'; stat: string; value: string; when?: string }
  | { kind: 'prof'; list: string[] }
  | { kind: 'expertise'; list: string[] }
  | { kind: 'skills'; choose: number; grant: 'proficiency' | 'expertise'; filter: string[] }
  | { kind: 'uses'; name: string; max: string; reset: string }
  | { kind: 'defense'; as: 'resist' | 'immune' | 'vulnerable'; types: string[] }
  | { kind: 'saveAdv'; text: string }
  | { kind: 'note'; text: string }
  | { kind: 'raw'; as: 'effect' | 'choice'; yaml: string }

export interface FeatForm {
  id?: string
  name: string
  category: string
  repeatable: boolean
  tags: string[]
  /** the prerequisite: any one of these ways */
  requires: Requires
  /** its words, written by hand; '' = made from the parts */
  preText: string
  /** a prerequisite written as text and a check: what it was, kept while the parts aren't changed */
  kept?: { parts: string; text?: string; check?: string }
  description: string
  short: string
  /** it's used as one of these and listed with them on the sheet */
  action?: 'action' | 'bonus' | 'reaction'
  benefits: Benefit[]
  book?: string
  page?: string
  /** what else was on the feat and its feature, kept */
  rest: Record<string, unknown>
  restFeature: Record<string, unknown>
  /** its other features, kept as they are */
  more: Feature[]
}

export const emptyFeat = (): FeatForm => ({ name: '', category: 'general', repeatable: false, tags: [], requires: [], preText: '', description: '', short: '', benefits: [], rest: {}, restFeature: {}, more: [] })

const ABILITY_KEY = /^score\.(\w+)$/
const yamlOf = (v: unknown) => stringify(v, { lineWidth: 0 }).trim()

// ---------- prerequisites ----------

/** The prerequisite's words and its check. */
export function prerequisiteOf(f: FeatForm, reg: Registry): { text?: string; check?: string } {
  if (f.kept && f.kept.parts === JSON.stringify(f.requires) && !f.preText) return { text: f.kept.text, check: f.kept.check }
  const r = f.requires.filter((n) => Object.keys(n).length)
  return { text: f.preText.trim() || requiresText(r, reg) || undefined, check: r.length ? requiresCheck(r, f.id ?? slug(f.name)) : undefined }
}

/** A prerequisite written as words and a check, as parts: one way, or the check kept whole as "anything else". */
function readPrerequisite(text: string | undefined, check: string | undefined, reg: Registry): Requires {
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

// ---------- benefits ----------

const choiceId = (base: string, used: Set<string>) => { let id = base, k = 1; while (used.has(id)) id = `${base}${++k}`; used.add(id); return id }

/** The feature's effects and choices for these benefits. */
export function benefitParts(list: Benefit[]): { effects: Effect[]; choices: Choice[] } {
  const effects: Effect[] = [], choices: Choice[] = [], used = new Set<string>()
  for (const b of list) {
    switch (b.kind) {
      case 'asi':
        if (b.abilities.length === 1) effects.push({ add: { [`score.${b.abilities[0]}`]: b.amount } })
        else choices.push({ id: choiceId('asi', used), name: 'Ability Score Increase', from: 'abilities', amount: b.amount, ...(b.abilities.length ? { filter: b.abilities } : {}) } as Choice)
        break
      case 'bonus': if (b.stat) effects.push({ ...(b.when ? { when: b.when } : {}), add: { [b.stat]: /^-?\d+$/.test(b.value.trim()) ? +b.value : b.value.trim() } }); break
      case 'prof': if (b.list.length) effects.push({ proficiency: b.list }); break
      case 'expertise': if (b.list.length) effects.push({ expertise: b.list }); break
      case 'skills': choices.push({ id: choiceId('skills', used), name: b.grant === 'expertise' ? 'Expertise' : 'Skills', from: 'skills', ...(b.choose !== 1 ? { choose: b.choose } : {}), ...(b.grant === 'expertise' ? { grant: 'expertise' } : {}), ...(b.filter.length ? { filter: b.filter } : {}) } as Choice); break
      case 'uses': if (b.name) effects.push({ resource: { name: b.name, max: /^\d+$/.test(b.max.trim()) ? +b.max : b.max.trim(), reset: b.reset } }); break
      case 'defense': if (b.types.length) effects.push({ defense: b.types.map((t) => `${b.as}.${t}`) } as Effect); break
      case 'saveAdv': if (b.text.trim()) effects.push({ saveWhen: { advantage: b.text.trim() } } as Effect); break
      case 'note': if (b.text.trim()) effects.push({ note: b.text.trim() }); break
      case 'raw': {
        try {
          const v = parseOne(b.yaml)
          if (v && typeof v === 'object') (b.as === 'choice' ? choices : effects).push(v as never)
        } catch { /* shown as an error by the editor */ }
      }
    }
  }
  return { effects, choices }
}

const parseOne = (s: string) => parseYaml(s) as unknown

/** The benefits an effect is, or a raw one. */
function effectBenefits(e: Effect): Benefit[] {
  const keys = Object.keys(e)
  const only = (...k: string[]) => keys.every((x) => k.includes(x))
  if (e.add && only('add', 'when')) {
    const adds = Object.entries(e.add)
    if (!e.when && adds.length === 1 && ABILITY_KEY.test(adds[0][0]) && typeof adds[0][1] === 'number') return [{ kind: 'asi', abilities: [adds[0][0].match(ABILITY_KEY)![1]], amount: adds[0][1] }]
    return adds.map(([stat, v]) => ({ kind: 'bonus', stat, value: String(v), ...(e.when ? { when: String(e.when) } : {}) }))
  }
  if (e.proficiency && only('proficiency')) return [{ kind: 'prof', list: e.proficiency }]
  if (e.expertise && only('expertise')) return [{ kind: 'expertise', list: e.expertise }]
  if (e.resource && only('resource') && Object.keys(e.resource).every((k) => ['name', 'max', 'reset'].includes(k))) return [{ kind: 'uses', name: e.resource.name, max: String(e.resource.max), reset: e.resource.reset ?? 'long rest' }]
  const def = (e as { defense?: string[] }).defense
  if (def && only('defense')) {
    const as = def[0]?.split('.')[0]
    if ((as === 'resist' || as === 'immune' || as === 'vulnerable') && def.every((d) => d.startsWith(`${as}.`))) return [{ kind: 'defense', as, types: def.map((d) => d.slice(as.length + 1)) }]
  }
  const sw = (e as { saveWhen?: Record<string, unknown> }).saveWhen
  if (sw && only('saveWhen') && Object.keys(sw).length === 1 && typeof sw.advantage === 'string') return [{ kind: 'saveAdv', text: sw.advantage }]
  if (e.note && only('note')) return [{ kind: 'note', text: e.note }]
  return [{ kind: 'raw', as: 'effect', yaml: yamlOf(e) }]
}
function choiceBenefit(c: Choice): Benefit {
  const keys = Object.keys(c), only = (...k: string[]) => keys.every((x) => k.includes(x))
  if (c.from === 'abilities' && only('id', 'name', 'from', 'amount', 'filter', 'choose') && (c.choose ?? 1) === 1) return { kind: 'asi', abilities: c.filter ?? [], amount: c.amount ?? 1 }
  if (c.from === 'skills' && only('id', 'name', 'from', 'choose', 'grant', 'filter')) return { kind: 'skills', choose: c.choose ?? 1, grant: c.grant === 'expertise' ? 'expertise' : 'proficiency', filter: c.filter ?? [] }
  return { kind: 'raw', as: 'choice', yaml: yamlOf(c) }
}

// ---------- the whole feat ----------

const FEAT_KEYS = ['kind', 'id', 'name', 'category', 'tags', 'prerequisite', 'prerequisiteCheck', 'requires', 'prerequisiteDm', 'description', 'short', 'repeatable', 'features', 'book', 'page']
const FEATURE_KEYS = ['name', 'description', 'short', 'action', 'effects', 'choices']

/** A feat from a file, as the form. */
export function featForm(d: Record<string, unknown>, reg: Registry): FeatForm {
  const f = emptyFeat(), features = (d.features as Feature[] | undefined) ?? []
  f.id = d.id as string | undefined
  f.name = String(d.name ?? '')
  f.category = String(d.category ?? 'general')
  f.repeatable = !!d.repeatable
  f.tags = (d.tags as string[] | undefined) ?? []
  f.description = String(d.description ?? '')
  f.short = String(d.short ?? '')
  f.book = d.book as string | undefined
  f.page = d.page === undefined ? undefined : String(d.page)
  if (Array.isArray(d.requires)) { f.requires = structuredClone(d.requires) as Requires; f.preText = String(d.prerequisite ?? '') }
  else if (d.prerequisite || d.prerequisiteCheck) {
    f.requires = readPrerequisite(d.prerequisite as string | undefined, d.prerequisiteCheck as string | undefined, reg)
    f.kept = { parts: JSON.stringify(f.requires), text: d.prerequisite as string | undefined, check: d.prerequisiteCheck as string | undefined }
  }
  f.rest = Object.fromEntries(Object.entries(d).filter(([k]) => !FEAT_KEYS.includes(k)))
  const [first, ...more] = features
  if (first) {
    f.action = ['action', 'bonus', 'reaction'].includes(String(first.action)) ? first.action as FeatForm['action'] : undefined
    f.benefits = [...(first.effects ?? []).flatMap(effectBenefits), ...(first.choices ?? []).map(choiceBenefit)]
    f.restFeature = Object.fromEntries(Object.entries(first).filter(([k]) => !FEATURE_KEYS.includes(k) && !(k === 'action' && f.action)))
    // a feature's own text that isn't the feat's is kept too
    for (const k of ['description', 'short'] as const) if (first[k] && first[k] !== d[k]) f.restFeature[k] = first[k]
    if (first.name && first.name !== d.name) f.restFeature.name = first.name
  }
  f.more = more
  return f
}

/** The feat the form makes, without `kind`. */
export function featOf(f: FeatForm): Record<string, unknown> {
  const { effects, choices } = benefitParts(f.benefits), r = f.requires.filter((n) => Object.keys(n).length)
  // kept as it was written while it's the same; otherwise as parts, the words and check made from them when it loads
  const pre = f.kept && f.kept.parts === JSON.stringify(f.requires) && !f.preText
    ? { ...(f.kept.text ? { prerequisite: f.kept.text } : {}), ...(f.kept.check ? { prerequisiteCheck: f.kept.check } : {}) }
    : { ...(f.preText.trim() ? { prerequisite: f.preText.trim() } : {}), ...(r.length ? { requires: r } : {}) }
  const feature: Record<string, unknown> = {
    name: f.name.trim(), ...(f.action ? { action: f.action } : {}),
    ...(effects.length ? { effects } : {}), ...(choices.length ? { choices } : {}),
    ...f.restFeature,
  }
  const id = f.id && f.id !== slug(f.name) ? f.id : undefined
  return {
    ...(id ? { id } : {}), name: f.name.trim(), category: f.category,
    ...(f.tags.length ? { tags: f.tags } : {}), ...(f.repeatable ? { repeatable: true } : {}),
    ...pre,
    ...(f.description.trim() ? { description: f.description.trim() } : {}), ...(f.short.trim() ? { short: f.short.trim() } : {}),
    ...(f.book ? { book: f.book } : {}), ...(f.page ? { page: /^\d+$/.test(f.page) ? +f.page : f.page } : {}),
    ...f.rest,
    features: [feature, ...f.more],
  }
}

/** A homebrew file of one feat. */
export const featFile = (feat: Record<string, unknown>) => `${yamlOf({ kind: 'feat', ...feat })}\n`
/** The same feat as a file for the site's content/feats/. */
export const featSiteFile = (feat: Record<string, unknown>) => ({
  path: `content/feats/${slug(String(feat.id ?? feat.name)) || 'feat'}.yaml`,
  text: `# Made with the Homebrew editor. Goes in content/feats/, and needs no "kind".\n${yamlOf([feat])}\n`,
})
