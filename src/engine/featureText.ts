// What a feature's text says for one character: in short for the sheet and tooltips, whole for its side panel, with
// what the character's other features change about it.
import type { ResolvedFeature } from './compute'
import type { Feature, Improvement, Registry } from './types'

/** A piece of text and the feature its formulas are worked out for. */
export interface TextPart { text: string; key?: string }
export interface FeatureText { short: TextPart[]; full: TextPart[]; /** the short text leaves something out */ more: boolean }

const plain = (s: string) => s.trim().toLowerCase()
const names = (f: Feature, want: string) => f.id === want || plain(f.name) === plain(want)
const improvementsOf = (f: Feature): Improvement[] => [f.improves ?? []].flat().map((x) => (typeof x === 'string' ? { feature: x } : x))
/** "class:fighter", so a Fighter's improvement goes to the Fighter's Extra Attack and not the Barbarian's as well */
const from = (f: ResolvedFeature) => f.key.split('/')[0]

/** What a feature says by itself. One a feat gives often has no text of its own: it's the feat's. */
function ownText(f: ResolvedFeature, reg: Registry): { short?: string; description?: string } {
  if (f.feature.description || f.feature.short) return f.feature
  return (f.source.startsWith('Feat: ') && Object.values(reg.feats).find((x) => x.name === f.source.slice(6))) || {}
}

/** The features the character has that improve this one, in the order they came. */
export function improvedBy(f: ResolvedFeature, all: ResolvedFeature[]): { by: ResolvedFeature; how: Improvement }[] {
  return all.filter((x) => x.key !== f.key).flatMap((by) => improvementsOf(by.feature)
    .filter((how) => names(f.feature, how.feature) && (from(by) === from(f) || !all.some((x) => names(x.feature, how.feature) && from(x) === from(by))))
    .map((how) => ({ by, how }))).sort((a, b) => (a.by.feature.level ?? 0) - (b.by.feature.level ?? 0))
}

export function featureText(f: ResolvedFeature, all: ResolvedFeature[], reg: Registry): FeatureText {
  const own = ownText(f, reg), part = (text: string | undefined, key: string): TextPart[] => (text ? [{ text, key }] : [])
  let short = part(own.short ?? own.description, f.key), full = part(own.description ?? own.short, f.key)
  const added: TextPart[] = [], sections: TextPart[] = []
  for (const { by, how } of improvedBy(f, all)) {
    const its = ownText(by, reg)
    if (how.short) short = part(how.short, by.key)
    if (how.adds) added.push({ text: how.adds, key: by.key })
    else if (!how.short) added.push(...part(its.short ?? its.description, by.key))
    if (how.description) full = part(how.description, by.key)
    else sections.push(...part(its.description ?? its.short, by.key).map((p) => ({ ...p, text: `**${by.feature.name}.** ${p.text}` })))
  }
  short = [...short, ...added]; full = [...full, ...sections]
  const say = (l: TextPart[]) => l.map((p) => p.text).join('\n\n')
  return { short, full, more: say(short) !== say(full) }
}

const ordinal = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`
/** Where a feature is from: "1st-level Fighter feature", "Dwarf trait", "Tough feat". */
export function originOf(f: ResolvedFeature): string {
  if (f.source.startsWith('Feat: ')) return `${f.source.slice(6)} feat`
  const kind = f.key.split(':')[0], level = f.feature.level
  if (f.parent?.levelled) return `${ordinal(level ?? 1)}-level ${f.source} feature`
  if (kind === 'species') return `${level ? `${ordinal(level)}-level ` : ''}${f.source} trait`
  return kind === 'bg' ? `${f.source} background` : f.source
}
