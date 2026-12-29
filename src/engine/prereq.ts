// A feat's prerequisites written as parts (`requires`), made into the text players read and the check the sheet runs.
// `requires` is a list of ways to meet it: any one way is enough, and a way needs all of what's in it.
import type { Registry } from './types'

export interface Need {
  /** character level, at least */
  level?: number
  /** one of these species */
  species?: string[]
  /** levels in each of these classes, at least (1 = any level in it) */
  class?: Record<string, number>
  /** each of these ability scores, at least */
  scores?: Record<string, number>
  /** one of these ability scores, at least */
  anyScore?: Record<string, number>
  /** the Spellcasting or Pact Magic feature */
  spellcasting?: boolean
  /** proficiency with all of these, or `count` of them; `total`: at least that many of a kind (skill, tool, weapon, armor, save) */
  proficient?: { of?: string[]; count?: number; total?: { kind: string; count: number } }
  expertise?: { of?: string[]; count?: number; total?: { kind: string; count: number } }
  /** these feats, by id */
  feats?: string[]
  /** at least this many feats with each tag */
  tagged?: Record<string, number>
  /** the DM has to allow it for the character */
  dm?: boolean
  /** words only, not checked */
  note?: string
  /** anything else, as a formula, with the words for it */
  formula?: { check: string; text: string }
}
export type Requires = Need[]

const list = (xs: string[], word = 'or') => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} ${word} ${xs[xs.length - 1]}`)
const up = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

/** What a proficiency is called: "Heavy armor", "Athletics", "Thieves' Tools". */
export function profName(id: string, reg: Registry): string {
  const [kind, rest] = id.split(/\.(.*)/)
  if (kind === 'skill') return reg.rules.skills.find((s) => s.id === rest)?.name ?? up(rest)
  if (kind === 'save') return `${reg.rules.abilities.find((a) => a.id === rest)?.name ?? up(rest)} saving throws`
  if (kind === 'armor') return rest === 'shield' ? 'Shields' : `${up(rest)} armor`
  if (kind === 'weapon') return rest === 'simple' || rest === 'martial' ? `${up(rest)} weapons` : up(rest)
  if (kind === 'tool') return reg.items[rest]?.name ?? up(rest)
  return up(id)
}
const KIND_WORDS: Record<string, string> = { skill: 'skills', tool: 'tools', weapon: 'weapons', armor: 'kinds of armor', save: 'saving throws', any: 'things' }

function needText(n: Need, reg: Registry): string[] {
  const ab = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? up(id)
  const out: string[] = []
  if (n.level && n.level > 1) out.push(`Level ${n.level}+`)
  if (n.species?.length) out.push(list(n.species.map((s) => reg.species[s]?.name ?? up(s))))
  for (const [c, l] of Object.entries(n.class ?? {})) out.push(`${reg.classes[c]?.name ?? up(c)}${l > 1 ? ` ${l}+` : ''}`)
  for (const [a, m] of Object.entries(n.scores ?? {})) out.push(`${ab(a)} ${m}+`)
  const any = Object.entries(n.anyScore ?? {})
  if (any.length) out.push(any.every(([, m]) => m === any[0][1]) ? `${list(any.map(([a]) => ab(a)))} ${any[0][1]}+` : list(any.map(([a, m]) => `${ab(a)} ${m}+`)))
  if (n.spellcasting) out.push('Spellcasting or Pact Magic Feature')
  for (const [what, p] of [['Proficiency with', n.proficient], ['Expertise in', n.expertise]] as const) {
    if (!p) continue
    const of = (p.of ?? []).map((x) => profName(x, reg))
    if (of.length) out.push(!p.count || p.count >= of.length ? `${what} ${list(of, 'and')}` : `${what} ${p.count === 1 ? 'one' : `at least ${p.count}`} of ${list(of)}`)
    if (p.total) out.push(`${what} at least ${p.total.count} ${KIND_WORDS[p.total.kind] ?? p.total.kind}`)
  }
  for (const f of n.feats ?? []) out.push(`The ${reg.feats[f]?.name ?? up(f)} feat`)
  for (const [t, c] of Object.entries(n.tagged ?? {})) out.push(`At least ${c} ${up(t)} feat${c > 1 ? 's' : ''}`)
  if (n.formula?.text) out.push(n.formula.text)
  if (n.note) out.push(n.note)
  if (n.dm) out.push("Your DM's permission")
  return out
}

/** The words for it: "Level 4+, Strength 13+", ways apart with "or". */
export const requiresText = (r: Requires, reg: Registry) => r.map((n) => needText(n, reg).join(', ')).filter(Boolean).join('; or ')

/** The check for it. `id`: the feat's, for the DM's permission. `dm`: what the DM's permission counts as, when not looked up. */
export function requiresCheck(r: Requires, id: string, dm?: boolean): string {
  const ways = r.map((n) => {
    const all: string[] = []
    if (n.level && n.level > 1) all.push(`level.total >= ${n.level}`)
    if (n.species?.length) all.push(`(${n.species.map((s) => `species.${s}`).join(' || ')})`)
    for (const [c, l] of Object.entries(n.class ?? {})) all.push(`class.${c} >= ${Math.max(1, l)}`)
    for (const [a, m] of Object.entries(n.scores ?? {})) all.push(`score.${a} >= ${m}`)
    const any = Object.entries(n.anyScore ?? {})
    if (any.length) all.push(`(${any.map(([a, m]) => `score.${a} >= ${m}`).join(' || ')})`)
    if (n.spellcasting) all.push('spellcasting')
    for (const [v, total, p] of [['has', 'profs', n.proficient], ['expert', 'experts', n.expertise]] as const) {
      if (!p) continue
      const of = p.of ?? []
      if (of.length) all.push(!p.count || p.count >= of.length ? of.map((x) => `${v}.${x}`).join(' && ') : `(${of.map((x) => `${v}.${x}`).join(' + ')}) >= ${p.count}`)
      if (p.total) all.push(`${total}.${p.total.kind} >= ${p.total.count}`)
    }
    for (const f of n.feats ?? []) all.push(`feat.${f}`)
    for (const [t, c] of Object.entries(n.tagged ?? {})) all.push(`feats.tag.${t} >= ${c}`)
    if (n.formula?.check) all.push(`(${n.formula.check})`)
    // a note alone isn't checked
    if (n.dm) all.push(dm === undefined ? `dm.${id}` : dm ? '1' : '0')
    return all.length ? all.join(' && ') : '1'
  })
  return ways.length === 1 ? ways[0] : ways.map((w) => `(${w})`).join(' || ')
}
export const needsDm = (r: Requires | undefined) => !!r?.some((n) => n.dm)
