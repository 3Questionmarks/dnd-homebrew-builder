// Ability score changes, as a background or species gives them: fixed changes, scores to choose, and every other score;
// or several such ways, one to choose. Written as the content files do (a choice of abilities, `add: { score.x }`), and read back.
import type { Choice, Effect, Feature, Registry } from '../types'

export type Rule =
  | { kind: 'fixed'; ability: string; amount: number }
  /** choose `count` different scores of `from` (none: any) */
  | { kind: 'pick'; count: number; amount: number; from: string[] }
  /** every score not changed by the others */
  | { kind: 'rest'; amount: number }
export type Way = Rule[]
/** the usual six, for reading when the rules aren't to hand */
export const SIX = ['str', 'dex', 'con', 'int', 'wis', 'cha']

const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`)
const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six']
const list = (names: string[], or = 'or') => (names.length > 1 ? `${names.slice(0, -1).join(', ')} ${or} ${names.at(-1)}` : names[0] ?? '')

/** The 2024 rules' way: +2 to one of three and +1 to another, or +1 to each of them */
export const standard = (from: string[]): Way[] => [
  [{ kind: 'pick', count: 1, amount: 2, from }, { kind: 'pick', count: 1, amount: 1, from }],
  from.map((ability): Rule => ({ kind: 'fixed', ability, amount: 1 })),
]
export const isStandard = (ways: Way[]) => {
  const from = ways[0]?.[0]?.kind === 'pick' ? ways[0][0].from : []
  return from.length === 3 && JSON.stringify(ways) === JSON.stringify(standard(from))
}

/** The features' words for it. */
export function waysText(ways: Way[], reg: Registry): string {
  const name = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id
  if (isStandard(ways)) {
    const from = (ways[0][0] as Extract<Rule, { kind: 'pick' }>).from
    return `**${from.map(name).join(', ')}.** Increase one by 2 and another one by 1, or increase all three by 1. None of these increases can raise a score above 20.`
  }
  const all = reg.rules.abilities.length
  const rule = (r: Rule) => r.kind === 'fixed' ? `${name(r.ability)} ${signed(r.amount)}`
    : r.kind === 'rest' ? `${signed(r.amount)} to every other score`
    : `${signed(r.amount)} to ${WORDS[r.count] ?? r.count} ${r.from.length && r.from.length < all ? `of ${list(r.from.map(name))}` : `score${r.count > 1 ? 's' : ''}`}`
  const texts = ways.map((w) => w.map(rule).join(', ')).filter(Boolean)
  return texts.length > 1 ? `Choose one: ${texts.join('; or ')}.` : texts[0] ? `${texts[0]}.` : ''
}

/** An option's name: "+2 / +1" */
const wayName = (w: Way) => w.flatMap((r) => (r.kind === 'pick' ? Array(r.count).fill(signed(r.amount)) : r.kind === 'rest' ? [`${signed(r.amount)} others`] : [signed(r.amount)])).join(' / ')

/** A way's effects and choices. What goes to every other score goes to all, and the others take it back. */
function wayParts(w: Way, abilities: string[]): { effects: Effect[]; choices: Choice[] } {
  const rest = w.reduce((n, r) => n + (r.kind === 'rest' ? r.amount : 0), 0)
  const add: Record<string, number> = Object.fromEntries(rest ? abilities.map((a) => [a, rest]) : [])
  for (const r of w) if (r.kind === 'fixed') add[r.ability] = (add[r.ability] ?? 0) + r.amount - rest
  const used = new Map<string, number>()
  const fixed = w.flatMap((r) => (r.kind === 'fixed' ? [r.ability] : []))
  const choices = w.filter((r) => r.kind === 'pick').map((r): Choice => {
    const from = r.from.length ? r.from : fixed.length ? abilities.filter((a) => !fixed.includes(a)) : []
    const base = `${r.amount < 0 ? 'minus' : 'plus'}${Math.abs(r.amount)}`, k = (used.get(base) ?? 0) + 1
    used.set(base, k)
    return { id: k > 1 ? `${base}_${k}` : base, name: signed(r.amount), from: 'abilities', amount: r.amount - rest, ...(rest ? { shownAmount: r.amount } : {}), ...(r.count !== 1 ? { choose: r.count } : {}), ...(from.length && from.length < abilities.length ? { filter: from } : {}) } as Choice
  })
  const adds = Object.fromEntries(abilities.filter((a) => add[a]).map((a) => [`score.${a}`, add[a]]))
  return { effects: Object.keys(adds).length ? [{ add: adds }] : [], choices }
}

/** The feature it makes. */
export function waysFeature(ways: Way[], reg: Registry, text?: string): Feature | undefined {
  const abilities = reg.rules.abilities.map((a) => a.id), live = ways.filter((w) => w.length)
  if (!live.length) return undefined
  const description = text?.trim() || waysText(live, reg)
  if (live.length === 1) { const p = wayParts(live[0], abilities); return { name: 'Ability Scores', description, ...(p.effects.length ? { effects: p.effects } : {}), ...(p.choices.length ? { choices: p.choices } : {}) } }
  const std = isStandard(live)
  return {
    name: 'Ability Scores', description,
    choices: [{ id: 'asi', name: 'Ability score increase', options: live.map((w, i) => {
      const p = wayParts(w, abilities)
      return { name: wayName(w), description: std ? (i ? 'Increase all three listed scores by 1.' : 'Increase one of the listed scores by 2 and a different one by 1.') : waysText([w], reg),
        ...(p.choices.length ? { choices: p.choices } : {}), ...(p.effects.length ? { effects: p.effects } : {}) }
    }) } as Choice],
  }
}

/** One way, from effects and choices; undefined when they do anything else. */
function readWay(effects: Effect[] = [], choices: Choice[] = [], abilities: string[]): Way | undefined {
  const add: Record<string, number> = {}
  for (const e of effects) {
    if (Object.keys(e).some((k) => k !== 'add')) return undefined
    for (const [k, v] of Object.entries(e.add ?? {})) { if (!k.startsWith('score.') || typeof v !== 'number') return undefined; add[k.slice(6)] = (add[k.slice(6)] ?? 0) + v }
  }
  if (choices.some((c) => c.from !== 'abilities' || c.spellAbility || c.options || (c.shownAmount !== undefined && !abilities.every((a) => add[a])))) return undefined
  // every score changed: the most usual change is what every other score gets
  const counts = new Map<number, number>()
  for (const a of abilities) if (add[a]) counts.set(add[a], (counts.get(add[a]) ?? 0) + 1)
  const rest = abilities.every((a) => add[a]) ? [...counts].sort((x, y) => y[1] - x[1])[0][0] : 0
  const rules: Rule[] = abilities.filter((a) => add[a] && add[a] !== rest).map((a) => ({ kind: 'fixed', ability: a, amount: add[a] }))
  const others = abilities.filter((a) => !rules.some((r) => r.kind === 'fixed' && r.ability === a))
  for (const c of choices) {
    const f = [...(c.filter ?? [])], any = rules.length && f.length === others.length && others.every((a) => f.includes(a))
    rules.push({ kind: 'pick', count: c.choose ?? 1, amount: (c.amount ?? 1) + rest, from: any ? [] : f })
  }
  if (rest) rules.push({ kind: 'rest', amount: rest })
  return rules
}

/** The ways a feature gives, if it gives ability score changes and nothing else. */
export function readWays(ft: Feature, abilities: string[] = SIX): Way[] | undefined {
  if (Object.keys(ft).some((k) => !['name', 'description', 'page', 'short', 'link', 'effects', 'choices'].includes(k))) return undefined
  const c = ft.choices ?? []
  if (c.length === 1 && c[0].options?.length && !ft.effects?.length) {
    const ways = c[0].options.map((o) => (Object.keys(o).every((k) => ['id', 'name', 'description', 'choices', 'effects'].includes(k)) ? readWay(o.effects, o.choices, abilities) : undefined))
    return ways.every(Boolean) ? (ways as Way[]) : undefined
  }
  const w = readWay(ft.effects, c, abilities)
  return w?.length ? [w] : undefined
}
