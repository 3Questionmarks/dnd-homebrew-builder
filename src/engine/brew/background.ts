// The homebrew editor's backgrounds: ability scores, skills, a tool, an origin feat and equipment, as the 2024 rules
// have them, and any other features as the feat form's actions. Read from the content files' shape and written back in it;
// what the form doesn't know is kept as it was.
import { stringify } from 'yaml'
import { slug } from '../loader'
import type { Choice, Feature, Registry, StartingOption } from '../types'
import { actionOf, featureOf, type ActionForm } from './actions'

export type ToolPick = { one: string } | { kind: string; name?: string } | undefined
export interface BgForm {
  id?: string
  name: string
  swap: '' | 'replaces' | 'alongside'
  of: string
  description: string
  /** the abilities it raises: +2 to one and +1 to another, or +1 to each */
  abilities: string[]
  skills: string[]
  tool: ToolPick
  /** the origin feat's id */
  feat?: string
  /** option A: items ("2 Dagger") and gold; option B is gold alone */
  items: string[]
  gold: number
  altGold: number
  actions: ActionForm[]
  needs: string[]
  needsBooks?: string[]
  book?: string
  page?: string
  /** what the form doesn't show, kept as it was */
  rest: Record<string, unknown>
  /** the parts it read, kept as written while the form's are the same */
  kept: Partial<Record<'abilities' | 'skills' | 'tool' | 'feat', Feature>>
  /** equipment the form can't show (other labels, descriptions), kept as it was */
  keptEquipment?: StartingOption[]
}

const KEYS = ['kind', 'id', 'name', 'replaces', 'alongside', 'description', 'startingEquipment', 'features', 'needsHomebrew', 'needsBooks', 'book', 'page']

export const emptyBackground = (): BgForm => ({ name: '', swap: '', of: '', description: '', abilities: [], skills: [], tool: undefined, items: [], gold: 0, altGold: 50, actions: [], needs: [], rest: {}, kept: {} })

const only = (o: object, keys: string[]) => Object.keys(o).every((k) => keys.includes(k))
const BASE = ['name', 'description', 'page', 'short', 'link']

/** which standard part a feature is, if it's one */
function partOf(ft: Feature): { abilities: string[] } | { skills: string[] } | { tool: ToolPick } | { feat: string } | undefined {
  const c = ft.choices ?? [], fx = ft.effects ?? []
  if (only(ft, [...BASE, 'choices']) && c.length === 1 && c[0].id === 'asi' && c[0].options?.length === 2) {
    const two = c[0].options[0].choices?.[0]?.filter
    if (two?.length) return { abilities: [...two] }
  }
  const prof = fx.length === 1 && only(fx[0], ['proficiency']) ? fx[0].proficiency ?? [] : []
  if (only(ft, [...BASE, 'effects']) && prof.length && prof.every((k) => k.startsWith('skill.'))) return { skills: prof.map((k) => k.slice(6)) }
  if (only(ft, [...BASE, 'effects']) && prof.length === 1 && prof[0].startsWith('tool.')) return { tool: { one: prof[0].slice(5) } }
  if (only(ft, [...BASE, 'choices']) && c.length === 1 && c[0].from === 'tools' && !c[0].filter) return { tool: { kind: String(c[0].category ?? ''), ...(c[0].name ? { name: c[0].name } : {}) } }
  if (only(ft, [...BASE, 'choices', 'requires']) && c.length === 1 && c[0].from === 'feats' && c[0].filter?.length === 1) return { feat: c[0].filter[0] }
  return undefined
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
  for (const ft of (d.features as Feature[] | undefined) ?? []) {
    const p = partOf(ft), k = p && (Object.keys(p)[0] as keyof BgForm['kept'])
    if (p && k && !f.kept[k]) { Object.assign(f, structuredClone(p)); f.kept[k] = ft }
    else f.actions.push(actionOf(ft))
  }
  const eq = (d.startingEquipment as StartingOption[] | undefined) ?? []
  const a = eq.find((o) => o.label === 'A'), b = eq.find((o) => o.label === 'B')
  if (eq.length === 2 && a && b && !a.description && !b.description && !b.items?.length && a.items?.every((x) => typeof x === 'string')) {
    f.items = (a.items ?? []) as string[]; f.gold = a.gold ?? 0; f.altGold = b.gold ?? 0
  } else if (eq.length) f.keptEquipment = eq
  return f
}

const names = (ids: string[], of: (id: string) => string | undefined) => {
  const n = ids.map((id) => of(id) ?? id)
  return n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0] ?? ''
}
const TOOL_KINDS: Record<string, string> = { artisan: "Artisan's Tools", gaming: 'Gaming Set', musical: 'Musical Instrument' }
export const toolKindName = (kind: string, name?: string) => name || TOOL_KINDS[kind] || 'tool'

/** The background the form makes, without `kind`. `reg` names its abilities, skills, tools and feat. */
export function bgOf(f: BgForm, reg: Registry): Record<string, unknown> {
  const ability = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name
  const same = (k: keyof BgForm['kept'], p: object) => f.kept[k] && JSON.stringify(partOf(f.kept[k]!)) === JSON.stringify(p) ? f.kept[k]! : undefined
  const parts: Feature[] = []
  if (f.abilities.length) {
    const list = f.abilities.map((a) => ability(a) ?? a)
    parts.push(same('abilities', { abilities: f.abilities }) ?? {
      name: 'Ability Scores',
      description: `**${list.join(', ')}.** ${f.abilities.length === 3 ? 'Increase one by 2 and another one by 1, or increase all three by 1.' : `Increase one by 2 and another one by 1, or increase ${f.abilities.length === 2 ? 'both' : 'each'} by 1.`} None of these increases can raise a score above 20.`,
      choices: [{ id: 'asi', name: 'Ability score increase', options: [
        { name: '+2 / +1', description: 'Increase one of the listed scores by 2 and a different one by 1.', choices: [
          { id: 'plus2', name: '+2', from: 'abilities', amount: 2, filter: f.abilities }, { id: 'plus1', name: '+1', from: 'abilities', amount: 1, filter: f.abilities }] as Choice[] },
        { name: f.abilities.map(() => '+1').join(' / '), description: `Increase all ${f.abilities.length === 3 ? 'three' : ''} listed scores by 1.`.replace('  ', ' '), effects: [{ add: Object.fromEntries(f.abilities.map((a) => [`score.${a}`, 1])) }] },
      ] }],
    })
  }
  if (f.skills.length) parts.push(same('skills', { skills: f.skills }) ?? {
    name: 'Skill Proficiencies', description: names(f.skills, (s) => reg.rules.skills.find((x) => x.id === s)?.name), effects: [{ proficiency: f.skills.map((s) => `skill.${s}`) }],
  })
  const tool = f.tool
  if (tool && ('one' in tool ? tool.one : true)) parts.push(same('tool', { tool }) ?? ('one' in tool
    ? { name: 'Tool Proficiency', description: reg.items[tool.one]?.name ?? tool.one, effects: [{ proficiency: [`tool.${tool.one}`] }] }
    : { name: 'Tool Proficiency', description: `Choose one kind of ${toolKindName(tool.kind, tool.name)}.`, choices: [{ id: 'tool', name: toolKindName(tool.kind, tool.name), from: 'tools', ...(tool.kind ? { category: tool.kind } : {}) } as Choice] }))
  if (f.feat) parts.push(same('feat', { feat: f.feat }) ?? {
    name: 'Origin Feat', requires: 'option.originFeats', description: `${reg.feats[f.feat]?.name ?? f.feat}.`, choices: [{ id: 'feat', name: 'Feat', from: 'feats', filter: [f.feat] } as Choice],
  })
  const items = f.items.map((x) => x.trim()).filter(Boolean)
  const equipment = f.keptEquipment ?? (items.length || f.gold || f.altGold ? [{ label: 'A', ...(items.length ? { items } : {}), ...(f.gold ? { gold: f.gold } : {}) }, { label: 'B', gold: f.altGold }] : undefined)
  const id = f.id && f.id !== slug(f.name) ? f.id : undefined
  return {
    ...(id ? { id } : {}), name: f.name.trim(), ...(f.swap && f.of ? { [f.swap]: f.of } : {}),
    ...(f.needs.length ? { needsHomebrew: f.needs } : {}), ...(f.needsBooks?.length ? { needsBooks: f.needsBooks } : {}),
    ...(f.description.trim() ? { description: f.description.trim() } : {}),
    ...(equipment ? { startingEquipment: equipment } : {}),
    ...(f.book ? { book: f.book } : {}), ...(f.page ? { page: /^\d+$/.test(f.page) ? +f.page : f.page } : {}),
    ...f.rest,
    features: [...parts, ...f.actions.map(featureOf)],
  }
}

/** A homebrew file of one background. */
export const bgFile = (bg: Record<string, unknown>) => `${stringify({ kind: 'background', ...bg }, { lineWidth: 0 }).trim()}\n`
