// The homebrew editor's backgrounds: ability scores, skills, a tool, an origin feat and equipment, as the 2024 rules
// have them, and any other features as the feat form's actions. Read from the content files' shape and written back in it;
// what the form doesn't know is kept as it was.
import { stringify } from 'yaml'
import { slug } from '../loader'
import type { Choice, Feature, Registry, StartingOption } from '../types'
import { actionOf, featureOf, type ActionForm } from './actions'
import { givesOf, partsOf, type Gives } from './mods'
import { isStandard, readWays, waysFeature, type Way } from './abilities'

export type ToolPick = { one: string } | { kind: string; name?: string } | undefined
/** What a background and a species both give, as their forms show it */
export interface OriginForm {
  name: string
  /** the abilities it raises: +2 to one and +1 to another, or +1 to each; or its own increases and choices */
  abilities: string[]
  abilityMode: 'standard' | 'own'
  /** its own: one way, or several to choose from */
  abilityWays: Way[]
  /** its own words for them; none: made from them */
  abilityText: string
  skills: string[]
  /** skills to choose, expertise it gives and to choose, languages it gives and to choose. A pick from none: from any */
  skillPick?: Pick
  expertise: string[]
  expertPick?: Pick
  languages: string[]
  languagePick?: Pick
  tool: ToolPick
  /** the feats it gives: each one feat, a choice of these, or any of some categories (none: any feat) */
  featGrants: FeatGrant[]
  /** what else it gives: modifiers, spells and choices, as a feat does */
  gives: Gives
  actions: ActionForm[]
  /** the parts it read, kept as written while the form's are the same */
  kept: Partial<Record<'abilities' | 'skills' | 'languages' | 'tool' | 'feats', Feature>>
  /** the order its features were in: parts by kind, and "action" for each action card */
  order?: string[]
}
export interface BgForm extends OriginForm {
  id?: string
  swap: '' | 'replaces' | 'alongside'
  of: string
  description: string
  /** the equipment to choose between: items ("2 Dagger") and gold each */
  equipment: { items: string[]; gold: number }[]
  tags: string[]
  needs: string[]
  needsBooks?: string[]
  book?: string
  page?: string
  /** what the form doesn't show, kept as it was */
  rest: Record<string, unknown>
  /** equipment the form can't show (other labels, descriptions), kept as it was */
  keptEquipment?: StartingOption[]
}

const KEYS = ['kind', 'id', 'name', 'replaces', 'alongside', 'description', 'startingEquipment', 'features', 'needsHomebrew', 'needsBooks', 'book', 'page', 'tags']
const none = (): Gives => ({ mods: [], groups: [] })

export const emptyOrigin = (): OriginForm => ({ name: '', abilities: [], abilityMode: 'standard', abilityWays: [[]], abilityText: '', skills: [], expertise: [], languages: [], tool: undefined,
  featGrants: [], gives: none(), actions: [], kept: {} })
export const emptyBackground = (): BgForm => ({ ...emptyOrigin(), swap: '', of: '', description: '', equipment: [{ items: [], gold: 0 }, { items: [], gold: 50 }], tags: [], needs: [], rest: {} })

const only = (o: object, keys: string[]) => Object.keys(o).every((k) => keys.includes(k))
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six']
const BASE = ['name', 'description', 'page', 'short', 'link']

export interface Pick { count: number; from: string[] }
export interface FeatGrant { way: 'one' | 'choice' | 'any'; feats: string[]; categories: string[]; count: number }
interface Skills { skills: string[]; skillPick?: Pick; expertise: string[]; expertPick?: Pick }
interface Languages { languages: string[]; languagePick?: Pick }
const pickOf = (c: Choice): Pick => ({ count: c.choose ?? 1, from: [...(c.filter ?? [])] })
const CHOICE_KEYS = ['id', 'name', 'from', 'choose', 'filter', 'grant']

/** Skills, expertise and their choices, or languages and theirs, if that's all a feature gives. */
function profsOf(ft: Feature): { skills: Skills } | { languages: Languages } | undefined {
  if (!only(ft, [...BASE, 'effects', 'choices']) || !(ft.effects?.length || ft.choices?.length)) return undefined
  const fx = ft.effects ?? [], c = ft.choices ?? []
  if (c.some((x) => !only(x, CHOICE_KEYS))) return undefined
  const all = (k: 'proficiency' | 'expertise', pre: string) => fx.flatMap((e) => e[k] ?? []).filter((p) => p.startsWith(pre)).map((p) => p.slice(pre.length))
  const count = fx.reduce((n, e) => n + (e.proficiency?.length ?? 0) + (e.expertise?.length ?? 0), 0)
  if (fx.some((e) => !only(e, ['proficiency', 'expertise']))) return undefined
  const skills = all('proficiency', 'skill.'), expertise = all('expertise', 'skill.'), languages = all('proficiency', 'language.')
  const sp = c.filter((x) => x.from === 'skills' && x.grant !== 'expertise'), ep = c.filter((x) => x.from === 'skills' && x.grant === 'expertise'), lp = c.filter((x) => x.from === 'languages' && !x.grant)
  if (count === skills.length + expertise.length && sp.length + ep.length === c.length && sp.length < 2 && ep.length < 2)
    return { skills: { skills, ...(sp[0] ? { skillPick: pickOf(sp[0]) } : {}), expertise, ...(ep[0] ? { expertPick: pickOf(ep[0]) } : {}) } }
  if (count === languages.length && lp.length === c.length && lp.length < 2) return { languages: { languages, ...(lp[0] ? { languagePick: pickOf(lp[0]) } : {}) } }
  return undefined
}

/** which standard part a feature is, if it's one */
type Part = { skills: Skills } | { languages: Languages } | { tool: ToolPick } | { feats: FeatGrant[] }
function partOf(ft: Feature): Part | undefined {
  const c = ft.choices ?? [], fx = ft.effects ?? []
  const prof = fx.length === 1 && only(fx[0], ['proficiency']) ? fx[0].proficiency ?? [] : []
  const profs = profsOf(ft)
  if (profs) return profs
  if (only(ft, [...BASE, 'effects']) && prof.length === 1 && prof[0].startsWith('tool.')) return { tool: { one: prof[0].slice(5) } }
  if (only(ft, [...BASE, 'choices']) && c.length === 1 && c[0].from === 'tools' && !c[0].filter) return { tool: { kind: String(c[0].category ?? ''), ...(c[0].name ? { name: c[0].name } : {}) } }
  if (only(ft, [...BASE, 'choices', 'requires']) && c.length && c.every((x) => x.from === 'feats' && only(x, ['id', 'name', 'from', 'choose', 'filter', 'category']) && !(x.filter?.length && x.category))) {
    return { feats: c.map((x): FeatGrant => ({ way: x.filter?.length ? (x.filter.length === 1 ? 'one' : 'choice') : 'any', feats: [...(x.filter ?? [])], categories: x.category === undefined ? [] : [x.category].flat().map(String), count: x.choose ?? 1 })) }
  }
  return undefined
}

/** The parts of an origin's features the form shows, into it; the rest as action cards. */
export function readFeatures(f: OriginForm, features: Feature[]) {
  const order: string[] = []
  // a feature that only gives modifiers and choices: the Ability Scores of its own, or the background's own benefits
  const bare = (ft: Feature) => only(ft, ['name', 'description', 'effects', 'choices']) && !!(ft.effects?.length || ft.choices?.length)
  for (const ft of features) {
    const p = partOf(ft), k = p && (Object.keys(p)[0] as keyof OriginForm['kept'])
    if (p && k && !f.kept[k]) {
      order.push(k)
      if ('feats' in p) f.featGrants = structuredClone(p.feats)
      else if ('skills' in p) Object.assign(f, structuredClone(p.skills))
      else if ('languages' in p) Object.assign(f, structuredClone(p.languages))
      else Object.assign(f, structuredClone(p))
      f.kept[k] = ft
    } else if (ft.name === 'Ability Scores' && !f.kept.abilities && readWays(ft)) {
      const ways = readWays(ft)!
      if (isStandard(ways)) f.abilities = [...(ways[0][0] as { from: string[] }).from]
      else { f.abilityMode = 'own'; f.abilityWays = ways; f.abilityText = ft.description ?? '' }
      f.kept.abilities = ft; order.push('abilities')
    } else if (ft.name === f.name && !ft.description && bare(ft) && !f.gives.mods.length && !f.gives.groups.length) { f.gives = givesOf(ft.effects ?? [], ft.choices ?? []); order.push('gives') }
    else { f.actions.push(actionOf(ft)); order.push('action') }
  }
  f.order = order
}

export function bgForm(d: Record<string, unknown>): BgForm {
  const f = emptyBackground()
  f.id = d.id as string | undefined
  f.name = String(d.name ?? '')
  f.swap = typeof d.replaces === 'string' ? 'replaces' : typeof d.alongside === 'string' ? 'alongside' : ''
  f.of = f.swap ? String(d[f.swap]) : ''
  f.description = String(d.description ?? '')
  f.needs = Array.isArray(d.needsHomebrew) ? d.needsHomebrew.map(String) : []
  if (Array.isArray(d.needsBooks)) f.needsBooks = d.needsBooks.map(String)
  f.book = d.book as string | undefined
  f.page = d.page === undefined ? undefined : String(d.page)
  f.rest = Object.fromEntries(Object.entries(d).filter(([k]) => !KEYS.includes(k)))
  f.tags = Array.isArray(d.tags) ? d.tags.map(String) : []
  readFeatures(f, (d.features as Feature[] | undefined) ?? [])
  const eq = (d.startingEquipment as StartingOption[] | undefined) ?? []
  if (eq.every((o, i) => o.label === String.fromCharCode(65 + i) && !o.description && (o.items ?? []).every((x) => typeof x === 'string'))) f.equipment = eq.map((o) => ({ items: (o.items ?? []) as string[], gold: o.gold ?? 0 }))
  else f.keptEquipment = eq
  return f
}

const names = (ids: string[], of: (id: string) => string | undefined) => {
  const n = ids.map((id) => of(id) ?? id)
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0] ?? ''
}
const TOOL_KINDS: Record<string, string> = { artisan: "Artisan's Tools", gaming: 'Gaming Set', musical: 'Musical Instrument' }
export const toolKindName = (kind: string, name?: string) => name || TOOL_KINDS[kind] || 'tool'

/** The features an origin's form makes: its parts, then its action cards. */
export function featuresOf(f: OriginForm, reg: Registry): Feature[] {
  const same = (k: keyof OriginForm['kept'], p: object) => f.kept[k] && JSON.stringify(partOf(f.kept[k]!)) === JSON.stringify(p) ? f.kept[k]! : undefined
  const parts = new Map<string, Feature>(), put = (kind: string, ft: Feature) => parts.set(kind, ft)
  {
    const ways = f.abilityMode === 'own' ? f.abilityWays.filter((w) => w.length) : f.abilities.length ? [[{ kind: 'pick', count: 1, amount: 2, from: f.abilities }, { kind: 'pick', count: 1, amount: 1, from: f.abilities }], f.abilities.map((a) => ({ kind: 'fixed', ability: a, amount: 1 }))] as Way[] : []
    const kept = f.kept.abilities, was = kept && readWays(kept)
    if (kept && JSON.stringify(was) === JSON.stringify(ways) && (f.abilityMode === 'standard' || f.abilityText === (kept.description ?? ''))) put('abilities', kept)
    else { const ft = waysFeature(ways, reg, f.abilityMode === 'own' && kept && f.abilityText === (kept.description ?? '') ? '' : f.abilityMode === 'own' ? f.abilityText : ''); if (ft) put('abilities', ft) }
  }
  const skillName = (s: string) => reg.rules.skills.find((x) => x.id === s)?.name
  const langs = (reg.rules.languages ?? []).map((l) => ({ id: l.id ?? slug(l.name), name: l.name })), langName = (s: string) => langs.find((l) => l.id === s)?.name
  const pick = (p: Pick | undefined) => (p && p.count > 0 ? p : undefined)
  const sk: Skills = { skills: f.skills, ...(pick(f.skillPick) ? { skillPick: f.skillPick } : {}), expertise: f.expertise, ...(pick(f.expertPick) ? { expertPick: f.expertPick } : {}) }
  const choiceOf = (id: string, name: string, from: string, p: Pick, grant?: string) => ({ id, name, from, ...(p.count !== 1 ? { choose: p.count } : {}), ...(p.from.length ? { filter: p.from } : {}), ...(grant ? { grant } : {}) }) as Choice
  /** "two skills of your choice", "one of Arcana or History" */
  const pickText = (p: Pick, what: [string, string], of: (id: string) => string | undefined) => `${WORDS[p.count] ?? p.count} ${p.from.length ? `of ${names(p.from, of).replace(/ and ([^,]*)$/, ' or $1')}` : `${what[p.count > 1 ? 1 : 0]} of your choice`}`
  if (sk.skills.length || sk.skillPick || sk.expertise.length || sk.expertPick) put('skills', same('skills', { skills: sk }) ?? {
    name: 'Skill Proficiencies',
    description: [[...(sk.skills.length ? [names(sk.skills, skillName)] : []), ...(sk.skillPick ? [pickText(sk.skillPick, ['skill', 'skills'], skillName)] : [])].join(', and ')
      .replace(/^([a-z])/, (c) => c.toUpperCase()), ...(sk.expertise.length || sk.expertPick ? [`Expertise in ${[...(sk.expertise.length ? [names(sk.expertise, skillName)] : []), ...(sk.expertPick ? [pickText(sk.expertPick, ['skill', 'skills'], skillName)] : [])].join(', and ')}`] : [])]
      .filter(Boolean).join('. ').concat(sk.skillPick || sk.expertise.length || sk.expertPick ? '.' : ''),
    ...(sk.skills.length || sk.expertise.length ? { effects: [...(sk.skills.length ? [{ proficiency: sk.skills.map((s) => `skill.${s}`) }] : []), ...(sk.expertise.length ? [{ expertise: sk.expertise.map((s) => `skill.${s}`) }] : [])] } : {}),
    ...(sk.skillPick || sk.expertPick ? { choices: [...(sk.skillPick ? [choiceOf('skills', 'Skill', 'skills', sk.skillPick)] : []), ...(sk.expertPick ? [choiceOf('expertise', 'Expertise', 'skills', sk.expertPick, 'expertise')] : [])] } : {}),
  })
  const lg: Languages = { languages: f.languages, ...(pick(f.languagePick) ? { languagePick: f.languagePick } : {}) }
  if (lg.languages.length || lg.languagePick) put('languages', same('languages', { languages: lg }) ?? {
    name: 'Languages',
    description: [...(lg.languages.length ? [names(lg.languages, langName)] : []), ...(lg.languagePick ? [pickText(lg.languagePick, ['language', 'languages'], langName)] : [])].join(', and ').replace(/^([a-z])/, (c) => c.toUpperCase()) + '.',
    ...(lg.languages.length ? { effects: [{ proficiency: lg.languages.map((s) => `language.${s}`) }] } : {}),
    ...(lg.languagePick ? { choices: [choiceOf('languages', 'Language', 'languages', lg.languagePick)] } : {}),
  })
  const tool = f.tool
  if (tool && ('one' in tool ? tool.one : true)) put('tool', same('tool', { tool }) ?? ('one' in tool
    ? { name: 'Tool Proficiency', description: reg.items[tool.one]?.name ?? tool.one, effects: [{ proficiency: [`tool.${tool.one}`] }] }
    : { name: 'Tool Proficiency', description: `Choose one kind of ${toolKindName(tool.kind, tool.name)}.`, choices: [{ id: 'tool', name: toolKindName(tool.kind, tool.name), from: 'tools', ...(tool.kind ? { category: tool.kind } : {}) } as Choice] }))
  const grants = f.featGrants.map((g): FeatGrant => ({ ...g, feats: g.way === 'any' ? [] : g.feats.slice(0, g.way === 'one' ? 1 : undefined), categories: g.way === 'any' ? g.categories : [] }))
    .filter((g) => g.way === 'any' || g.feats.length).map((g) => ({ ...g, way: g.way === 'any' ? 'any' : g.feats.length === 1 ? 'one' : 'choice', count: g.way === 'one' || (g.way === 'choice' && g.feats.length === 1) ? 1 : g.count } as FeatGrant))
  if (grants.length) {
    const featName = (x: string) => reg.feats[x]?.name ?? x
    const catName = (c: string) => ({ epic_boon: 'Epic Boon' } as Record<string, string>)[c] ?? c.replace(/_/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase())
    const originOnly = grants.every((g) => g.way === 'any' ? g.categories.length === 1 && g.categories[0] === 'origin' : g.feats.every((x) => reg.feats[x]?.category === 'origin'))
    const total = grants.reduce((n, g) => n + g.count, 0)
    const text = (g: FeatGrant) => g.way === 'one' ? `${featName(g.feats[0])}.`
      : g.way === 'choice' ? `Choose ${WORDS[g.count] ?? g.count}: ${names(g.feats, featName).replace(/ and ([^,]*)$/, ' or $1')}.`
      : `Choose ${g.count === 1 ? (/^[AEIOU]/.test(g.categories.length ? catName(g.categories[0]) : 'x') ? 'an' : 'a') : WORDS[g.count] ?? g.count} ${g.categories.length ? `${names(g.categories, catName).replace(/ and ([^,]*)$/, ' or $1')} ` : ''}feat${g.count > 1 ? 's' : ''}.`
    put('feats', same('feats', { feats: grants }) ?? {
      name: `${originOnly ? 'Origin ' : ''}Feat${total > 1 ? 's' : ''}`, ...(originOnly ? { requires: 'option.originFeats' } : {}), description: grants.map(text).join(' '),
      choices: grants.map((g, k) => ({ id: k ? `feat${k + 1}` : 'feat', name: 'Feat', from: 'feats', ...(g.count !== 1 ? { choose: g.count } : {}),
        ...(g.way === 'any' ? (g.categories.length ? { category: g.categories.length === 1 ? g.categories[0] : g.categories } : {}) : { filter: g.feats }) } as Choice)),
    })
  }
  const { effects, choices } = partsOf(f.gives)
  if (effects.length || choices.length) put('gives', { name: f.name.trim(), ...(effects.length ? { effects } : {}), ...(choices.length ? { choices } : {}) })
  // in the order they were read in; what's new after
  const acts = f.actions.map(featureOf), out: Feature[] = []
  let a = 0
  for (const t of f.order ?? []) {
    if (t === 'action') { if (a < acts.length) out.push(acts[a++]) }
    else if (parts.has(t)) { out.push(parts.get(t)!); parts.delete(t) }
  }
  return [...out, ...parts.values(), ...acts.slice(a)]
}

/** The background the form makes, without `kind`. `reg` names its abilities, skills, tools and feat. */
export function bgOf(f: BgForm, reg: Registry): Record<string, unknown> {
  const features = featuresOf(f, reg)
  const eq = f.equipment.map((o) => ({ items: o.items.map((x) => x.trim()).filter(Boolean), gold: o.gold })).filter((o) => o.items.length || o.gold)
  const equipment = f.keptEquipment ?? (eq.length ? eq.map((o, i) => ({ label: String.fromCharCode(65 + i), ...(o.items.length ? { items: o.items } : {}), ...(o.gold ? { gold: o.gold } : {}) })) : undefined)
  const id = f.id && f.id !== slug(f.name) ? f.id : undefined
  return {
    ...(id ? { id } : {}), name: f.name.trim(), ...(f.swap && f.of ? { [f.swap]: f.of } : {}), ...(f.tags.length ? { tags: f.tags } : {}),
    ...(f.needs.length ? { needsHomebrew: f.needs } : {}), ...(f.needsBooks?.length ? { needsBooks: f.needsBooks } : {}),
    ...(f.description.trim() ? { description: f.description.trim() } : {}),
    ...(equipment ? { startingEquipment: equipment } : {}),
    ...(f.book ? { book: f.book } : {}), ...(f.page ? { page: /^\d+$/.test(f.page) ? +f.page : f.page } : {}),
    ...f.rest,
    features,
  }
}

/** A homebrew file of one background. */
export const bgFile = (bg: Record<string, unknown>) => `${stringify({ kind: 'background', ...bg }, { lineWidth: 0 }).trim()}\n`
