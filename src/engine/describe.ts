// Turns effects into short plain-English lines, so every feature shows what it grants.
import type { Effect, Feature, Registry } from './types'

const pretty = (id: string) => id.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

export function statName(stat: string, reg: Registry): string {
  const [head, rest] = stat.split(/\.(.*)/)
  const ab = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? pretty(id)
  const sk = (id: string) => reg.rules.skills.find((s) => s.id === id)?.name ?? pretty(id)
  switch (head) {
    case 'score': return `${ab(rest)} score`
    case 'max': return `Maximum ${ab(rest)}`
    case 'mod': return `${ab(rest)} modifier`
    case 'save': return `${ab(rest)} saving throws`
    case 'skill': return sk(rest)
    case 'passive': return `Passive ${sk(rest)}`
    case 'ac': return 'AC'
    case 'hp': return 'Hit point maximum'
    case 'prof': return 'Proficiency bonus'
    case 'speed': return 'Speed'
    case 'initiative': return 'Initiative'
    case 'workSpeed': return 'Speed at projects'
    case 'foodNeed': return 'Food needed a day'
    case 'restHours': return `${pretty(rest)} Rest length in hours`
    case 'slot': return `${pretty(rest)} slots`
    case 'critRange': return 'Critical hit range'
    case 'attack': return rest ? `${pretty(rest)} attack rolls` : 'Attack rolls'
    case 'damage': return rest ? `${pretty(rest)} damage` : 'Damage'
    default: return pretty(stat)
  }
}

export const languageName = (id: string, reg: Registry) =>
  reg.rules.languages?.find((l) => (l.id ?? l.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')) === id)?.name ?? pretty(id)

export function profName(p: string, reg: Registry): string {
  const [head, rest] = p.split(/\.(.*)/)
  if (head === 'skill' || head === 'save') return statName(p, reg)
  if (head === 'armor') return rest === 'shield' ? 'Shields' : `${pretty(rest)} armor`
  if (head === 'weapon') return rest === 'simple' || rest === 'martial' ? `${pretty(rest)} weapons` : pretty(rest)
  if (head === 'tool') return toolOf(rest, reg)?.name ?? pretty(rest)
  if (head === 'language') return languageName(rest, reg)
  return pretty(p)
}

type Ev = (f: string | number) => number
const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`)
/** "+2", or for a formula "+5 (level)" when an evaluator is given */
const prettyMath = (v: string) => v.replace(/\s*\*\s*/g, ' × ').replace(/\s*\/\s*/g, ' ÷ ')
const fmt = (v: string | number, ev?: Ev) => {
  if (typeof v === 'number') return signed(v)
  if (/^-?\d+$/.test(v)) return signed(+v)
  return ev ? `${signed(ev(v))} (${prettyMath(v)})` : `+(${prettyMath(v)})`
}
const val = (v: string | number, ev?: Ev) =>
  typeof v === 'number' || /^-?\d+$/.test(String(v)) || !ev ? String(v) : `${ev(v)} (${prettyMath(v)})`

const condition = (w: Effect['when']) => {
  if (w === undefined) return ''
  const map: Record<string, string> = {
    armored: 'while wearing armor', '!armored': 'while not wearing armor',
    shield: 'while holding a shield', '!shield': 'without a shield',
    '!armor.heavy': 'while not in heavy armor',
  }
  return ` ${map[String(w)] ?? `when ${w}`}`
}

export function describeEffect(e: Effect, reg: Registry, ev?: Ev): string[] {
  const out: string[] = []
  const when = condition(e.when)
  for (const [k, v] of Object.entries(e.add ?? {})) out.push(`${fmt(v, ev)} ${statName(k, reg)}${when}`)
  for (const [k, v] of Object.entries(e.set ?? {})) out.push(`${statName(k, reg)} becomes ${val(v, ev)}${when}`)
  for (const [k, v] of Object.entries(e.atLeast ?? {})) out.push(`${statName(k, reg)} is at least ${val(v, ev)}${when}`)
  if (e.proficiency?.length) {
    const langs = e.proficiency.filter((p) => p.startsWith('language.'))
    const other = e.proficiency.filter((p) => !p.startsWith('language.'))
    if (other.length) out.push(`Proficiency: ${other.map((p) => profName(p, reg)).join(', ')}${when}`)
    if (langs.length) out.push(`${langs.length > 1 ? 'Languages' : 'Language'}: ${langs.map((p) => profName(p, reg)).join(', ')}${when}`)
  }
  if (e.proficiencyOrExpertise?.length) out.push(`Proficiency, or Expertise if already proficient: ${e.proficiencyOrExpertise.map((p) => profName(p, reg)).join(', ')}${when}`)
  if (e.expertise?.length) out.push(`Expertise: ${e.expertise.map((p) => profName(p, reg)).join(', ')}${when}`)
  if (e.unarmoredAC !== undefined) out.push(`Unarmored AC = ${e.unarmoredAC}`)
  for (const [k, v] of Object.entries(e.override ?? {})) out.push(`Rule change: ${pretty(k)} = ${v}`)
  if (e.resource) {
    const n = ev ? ev(e.resource.max) : e.resource.max
    out.push(`${e.resource.name}: ${n} use${n === 1 ? '' : 's'}${e.resource.reset ? `, recharges on ${e.resource.reset}` : ''}`)
  }
  if (e.attack) out.push(`Attack${e.attack.name ? `: ${e.attack.name}` : ''}${e.attack.damage ? ` (${e.attack.damage}${e.attack.damageType ? ` ${e.attack.damageType}` : ''})` : ''}`)
  for (const [k, v] of Object.entries(e.saveWhen ?? {})) out.push(`${pretty(k)} on saves ${v.replace(/\[\/?\w+(=[^\]]*)?\]/g, '')}${when}`)
  if (e.note) out.push(e.note)
  return out
}

export function describeFeature(f: Feature, reg: Registry, ev?: Ev): string[] {
  // "every other score": its effects add to every score and its choices take that back, so it reads as the rest
  const shown = (f.choices ?? []).find((c) => c.from === 'abilities' && c.shownAmount !== undefined)
  const rest = shown ? shown.shownAmount! - (shown.amount ?? 1) : 0
  if (rest) return (f.effects ?? []).flatMap((e) => {
    const add = Object.entries(e.add ?? {}).filter(([k, v]) => !(k.startsWith('score.') && v === rest))
    return [...describeEffect({ ...e, add: Object.fromEntries(add) }, reg, ev), ...(e.add && add.length < Object.keys(e.add).length ? [`${fmt(rest, ev)} to every other score`] : [])]
  })
  return (f.effects ?? []).flatMap((e) => describeEffect(e, reg, ev))
}

/** A tool by proficiency id: an item, or one version of a family (Dice Set in Gaming Set). */
export function toolOf(id: string, reg: Registry): { id: string; name: string; ability?: string; utilize?: string } | undefined {
  const it = reg.items[id]
  if (it) return { id, name: it.name, ability: it.ability, utilize: it.utilize }
  for (const f of Object.values(reg.items)) {
    const v = f.type === 'tool' ? f.variants?.find((x) => x.id === id) : undefined
    if (v) return { id, name: v.name ?? v.label, ability: f.ability, utilize: f.utilize }
  }
  return undefined
}
