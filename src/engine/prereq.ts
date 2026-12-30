// A feat's prerequisites written as parts (`requires`), made into the text players read and the check the sheet runs.
// `requires` is a list of ways to meet it: any one way is enough, and a way needs all of what's in it.
import type { Registry } from './types'

export interface Need {
  /** character level, at least, and at most */
  level?: number
  levelMax?: number
  /** each of these classes: levels in it, at least (1 or none = any), and this subclass of it */
  classes?: { class: string; level?: number; subclass?: string }[]
  /** one of these subspecies, as species.option ("elf.drow"): an option chosen in one of the species' choices */
  subspecies?: string[]
  /** ability scores, each at least and at most: all of them, or any one (`any`) */
  abilities?: { of: { ability: string; min?: number; max?: number }[]; any?: boolean }
  /** a spell slot of this level or higher */
  slots?: number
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
  if (kind === 'language') return reg.rules.languages?.find((l) => (l.id ?? slugOf(l.name)) === rest)?.name ?? up(rest)
  return up(id)
}
/** What an option of one of a species' choices is called: a subspecies */
const optionName = (reg: Registry, species: string, opt: string) =>
  reg.species[species]?.features.flatMap((f) => f.choices ?? []).flatMap((c) => c.options ?? []).find((o) => (o.id ?? slugOf(o.name)) === opt)?.name ?? up(opt)
const slugOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

/** What a species' subspecies are: the options of its choices that are written out (a lineage), not picked from a list */
export const subspeciesOf = (reg: Registry, species: string): [string, string][] =>
  (reg.species[species]?.features ?? []).flatMap((f) => f.choices ?? []).filter((c) => c.options?.length && !c.from).flatMap((c) => c.options!).map((o): [string, string] => [`${species}.${o.id ?? slugOf(o.name)}`, o.name])

/** A prerequisite as the editor writes it now: levels in classes, and ability scores, as rows */
export function modernNeed(n: Need): Need {
  const { class: cls, scores, anyScore, ...rest } = n, out: Need = { ...rest }
  if (cls && Object.keys(cls).length) out.classes = [...(n.classes ?? []), ...Object.entries(cls).map(([c, l]) => ({ class: c, ...(l > 1 ? { level: l } : {}) }))]
  const rows = [...Object.entries(scores ?? {}).map(([a, m]) => ({ ability: a, min: m })), ...Object.entries(anyScore ?? {}).map(([a, m]) => ({ ability: a, min: m }))]
  // both kinds in one way can't be one list: the "any" ones stay as they were
  if (scores && anyScore && Object.keys(scores).length && Object.keys(anyScore).length) return { ...out, abilities: { of: rows.slice(0, Object.keys(scores).length) }, anyScore }
  if (rows.length) out.abilities = { of: [...(n.abilities?.of ?? []), ...rows], ...(anyScore && Object.keys(anyScore).length ? { any: true } : {}) }
  return out
}

const KIND_WORDS: Record<string, string> = { skill: 'skills', tool: 'tools', weapon: 'weapons', armor: 'kinds of armor', save: 'saving throws', any: 'things' }

function needText(n: Need, reg: Registry): string[] {
  const ab = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? up(id)
  const out: string[] = []
  const lo = n.level && n.level > 1 ? n.level : 0, hi = n.levelMax && n.levelMax < 20 ? n.levelMax : 0
  if (lo || hi) out.push(lo && hi ? `Level ${lo}–${hi}` : lo ? `Level ${lo}+` : `Level ${hi} or lower`)
  const subs = (n.subspecies ?? []).map((x) => { const [s, o] = x.split('.'); return `${optionName(reg, s, o)} (${reg.species[s]?.name ?? up(s)})` })
  if (subs.length) out.push(list(subs))
  else if (n.species?.length) out.push(list(n.species.map((s) => reg.species[s]?.name ?? up(s))))
  for (const [c, l] of Object.entries(n.class ?? {})) out.push(`${reg.classes[c]?.name ?? up(c)}${l > 1 ? ` ${l}+` : ''}`)
  for (const c of n.classes ?? []) if (c.class) out.push(`${c.subclass ? `${reg.subclasses[c.subclass]?.name ?? up(c.subclass)} ` : ''}${reg.classes[c.class]?.name ?? up(c.class)}${(c.level ?? 1) > 1 ? ` ${c.level}+` : ''}`)
  const abs = n.abilities?.of.filter((x) => x.ability && (x.min || x.max)) ?? []
  if (abs.length) {
    const one = (x: (typeof abs)[number]) => (x.min && x.max ? `${ab(x.ability)} ${x.min}–${x.max}` : x.min ? `${ab(x.ability)} ${x.min}+` : `${ab(x.ability)} ${x.max} or lower`)
    // "Strength or Dexterity 13+" when they all need the same
    const same = abs.every((x) => x.min === abs[0].min && !x.max)
    out.push(n.abilities!.any && same && abs.length > 1 ? `${list(abs.map((x) => ab(x.ability)))} ${abs[0].min}+` : list(abs.map(one), n.abilities!.any ? 'or' : 'and'))
  }
  for (const [a, m] of Object.entries(n.scores ?? {})) out.push(`${ab(a)} ${m}+`)
  const any = Object.entries(n.anyScore ?? {})
  if (any.length) out.push(any.every(([, m]) => m === any[0][1]) ? `${list(any.map(([a]) => ab(a)))} ${any[0][1]}+` : list(any.map(([a, m]) => `${ab(a)} ${m}+`)))
  if (n.spellcasting) out.push('Spellcasting or Pact Magic Feature')
  if (n.slots) out.push(n.slots > 1 ? `Spell slots of level ${n.slots} or higher` : 'Spell slots')
  for (const [what, p] of [['Proficiency with', n.proficient], ['Expertise in', n.expertise]] as const) {
    if (!p) continue
    // languages are spoken, not "proficiency with": all of a list says each, some of it says which
    const all = p.of ?? [], every = !p.count || p.count >= all.length
    const langs = all.filter((x) => x.startsWith('language.')).map((x) => profName(x, reg)), of = all.filter((x) => !x.startsWith('language.')).map((x) => profName(x, reg))
    if (every || !langs.length || !of.length) {
      if (of.length) out.push(every ? `${what} ${list(of, 'and')}` : `${what} ${p.count === 1 ? 'one' : `at least ${p.count}`} of ${list(of)}`)
      if (langs.length) out.push(every ? `Can speak ${list(langs, 'and')}` : `Can speak ${p.count === 1 ? '' : `at least ${p.count} of `}${list(langs)}`)
    } else out.push(`${p.count === 1 ? 'One' : `At least ${p.count}`} of: ${list([...of.map((x) => `${what} ${x}`), ...langs.map((x) => `can speak ${x}`)])}`)
    if (p.total) out.push(p.total.kind === 'language' ? `Can speak at least ${p.total.count} languages` : `${what} at least ${p.total.count} ${KIND_WORDS[p.total.kind] ?? p.total.kind}`)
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
    if (n.levelMax && n.levelMax < 20) all.push(`level.total <= ${n.levelMax}`)
    if (n.subspecies?.length) all.push(`(${n.subspecies.map((s) => `species.${s}`).join(' || ')})`)
    else if (n.species?.length) all.push(`(${n.species.map((s) => `species.${s}`).join(' || ')})`)
    for (const [c, l] of Object.entries(n.class ?? {})) all.push(`class.${c} >= ${Math.max(1, l)}`)
    for (const c of n.classes ?? []) if (c.class) all.push([`class.${c.class} >= ${Math.max(1, c.level ?? 1)}`, ...(c.subclass ? [`subclass.${c.subclass}`] : [])].join(' && '))
    const abs = (n.abilities?.of ?? []).filter((x) => x.ability && (x.min || x.max)).map((x) => [x.min ? `score.${x.ability} >= ${x.min}` : '', x.max ? `score.${x.ability} <= ${x.max}` : ''].filter(Boolean).join(' && '))
    if (abs.length) all.push(`(${abs.map((x) => (abs.length > 1 ? `(${x})` : x)).join(n.abilities!.any ? ' || ' : ' && ')})`)
    if (n.slots) all.push(`(${Array.from({ length: 10 - Math.max(1, n.slots) }, (_, i) => `slots.${i + Math.max(1, n.slots!)}`).join(' + ')}) >= 1`)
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
