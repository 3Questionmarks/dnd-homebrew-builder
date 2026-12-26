import { allRules, ruleName, takeRules } from './campaignRules'
import { homebrewEntries, type HomebrewEntry } from './homebrew'
import type { LocalFile } from './loader'
import { settingsOf } from './settings'
import type { Character, CharacterSettings, Registry } from './types'

// Rules saved under a name, to use again on another character, a campaign or the general rules. A template holds only
// the rules it was saved with, so one about resting leaves everything else alone.

/** One homebrew entry a template carries, with its own text. */
export type TemplateHomebrew = Omit<HomebrewEntry, 'file'>
export interface RuleTemplate {
  id: string
  name: string
  /** when it was last changed: the later one wins when two computers changed it */
  saved: number
  /** the rules it holds, by id, with their names for when the homebrew that adds one isn't here */
  rules: Record<string, string>
  values: Partial<CharacterSettings>
  /** saved from a campaign: which of its rules were required */
  required?: string[]
  /** homebrew that goes with it, chosen when it was saved */
  homebrew?: TemplateHomebrew[]
}

type Some = Partial<CharacterSettings>
/** Every setting filled in, so a template from before a setting existed gets its default. */
const filled = (values: Some, reg: Registry): CharacterSettings => {
  // an option can mean something else here, or have come in a file: a value it can't have gives its default
  const options = { ...values.options }
  for (const o of reg.rules.options ?? []) {
    const v = options[o.id], ok = v === undefined || (o.type === 'select' ? !!o.values?.some((x) => x.id === v) : o.type === 'number' ? v === null || typeof v === 'number'
      : o.type === 'formula' ? v === null || typeof v === 'string' : typeof v === 'boolean')
    if (!ok) delete options[o.id]
  }
  return settingsOf({ settings: { ...values, options }, ownRules: true, ownDisplay: true } as unknown as Character, { ...reg, campaign: undefined })
}
/** Like takeRules, but coins keep their names and colours. */
function take(onto: Some, from: Some, rules: string[], reg: Registry): Some {
  const out = takeRules(onto, from, rules, reg)
  return rules.includes('currency') ? { ...out, currencyLook: from.currencyLook ?? {} } : out
}

/** A rule's values as text, whatever order they were saved in. Nothing set and an empty list of changes are the same. */
function valueOf(st: CharacterSettings, rule: string, reg: Registry) {
  const plain = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(plain)
    if (typeof v !== 'object' || v === null) return v
    const kept = Object.entries(v).map(([k, x]) => [k, plain(x)] as const).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))
    return kept.length ? Object.fromEntries(kept) : undefined
  }
  return JSON.stringify(plain(take({}, st, [rule], reg)))
}

export function makeTemplate(id: string, name: string, st: CharacterSettings, rules: string[], reg: Registry, required?: string[], homebrew: HomebrewEntry[] = []): RuleTemplate {
  return {
    id, name, saved: Date.now(),
    rules: Object.fromEntries(rules.map((r) => [r, ruleName(r, reg)])),
    values: JSON.parse(JSON.stringify(take({}, st, rules, reg))) as Some,
    ...(required && { required: required.filter((r) => rules.includes(r)) }),
    ...(homebrew.length && { homebrew: homebrew.map(({ key, kind, name, text }) => ({ key, kind, name, text })) }),
  }
}

export interface TemplateUse {
  /** the settings now, with everything filled in */
  now: CharacterSettings
  /** the settings with every one of its rules that can be used */
  next: CharacterSettings
  /** rules it would change */
  changes: string[]
  /** rules it has that can be used here, changed or not */
  known: string[]
  /** names of rules that come from homebrew that isn't here */
  missing: string[]
  /** names of rules the campaign sets, which it can't change */
  locked: string[]
}
/** What using a template on these settings would do. */
export function useOf(t: RuleTemplate, st: CharacterSettings, reg: Registry, campaign: string[] = []): TemplateUse {
  const here = new Set(allRules(reg)), ids = Object.keys(t.rules)
  const known = ids.filter((r) => here.has(r) && !campaign.includes(r))
  const now = filled(st, reg), next = filled(applyTemplate(t, st, known, reg), reg)
  return {
    now, next, known,
    changes: allRules(reg).filter((r) => known.includes(r) && valueOf(now, r, reg) !== valueOf(next, r, reg)),
    missing: ids.filter((r) => !here.has(r)).map((r) => t.rules[r]),
    locked: ids.filter((r) => here.has(r) && campaign.includes(r)).map((r) => ruleName(r, reg)),
  }
}

/** The settings with these rules taken from the template. */
export const applyTemplate = (t: RuleTemplate, st: CharacterSettings, rules: string[], reg: Registry): CharacterSettings =>
  take(st, filled(t.values, reg), rules, reg) as CharacterSettings

/** Which rules are required once these come from the template. */
export const applyRequired = (t: RuleTemplate, required: string[], rules: string[]): string[] =>
  [...required.filter((r) => !rules.includes(r)), ...rules.filter((r) => t.required?.includes(r))]

/**
 * Two computers' templates, of rules or dice. One changed on both keeps the later change, and one deleted on one but changed on the other is kept.
 * No list online means an older version of the app saved it, not that they were deleted.
 */
export function mergeTemplates<T extends { id: string; saved: number }>(base: T[] | undefined, here: T[] | undefined, online: T[] | undefined): T[] {
  if (!online) return here ?? []
  const at = (l: T[] | undefined, id: string) => l?.find((t) => t.id === id)
  return [...new Set([...(here ?? []), ...online].map((t) => t.id))].flatMap((id) => {
    const b = at(base, id), h = at(here, id), o = at(online, id)
    if (h && o) return [o.saved > h.saved ? o : h]
    const only = (h ?? o)!
    return b && b.saved === only.saved ? [] : [only]
  })
}

// ---------- the homebrew in it ----------

export interface HomebrewUse { entry: TemplateHomebrew; /** not here, here with other contents, or here just the same */ state: 'new' | 'differs' | 'same' }
/** A template's homebrew against what's already there. */
export function homebrewUse(t: RuleTemplate, files: LocalFile[]): HomebrewUse[] {
  const here = new Map(homebrewEntries(files).map((e) => [e.key, e.text]))
  return (t.homebrew ?? []).map((entry) => ({ entry, state: !here.has(entry.key) ? 'new' : here.get(entry.key) === entry.text ? 'same' : 'differs' }))
}

/** The files with these entries added, in one of their own named after the template. Later files win, so these are the ones used. */
export function addEntries(files: LocalFile[], name: string, entries: TemplateHomebrew[]): LocalFile[] {
  if (!entries.length) return files
  const base = name.replace(/[\\/:*?"<>|]/g, '-'), taken = new Set(files.map((f) => f.name))
  let file = `${base}.yaml`
  for (let n = 2; taken.has(file); n++) file = `${base} (${n}).yaml`
  return [...files, { name: file, text: entries.map((e) => e.text).join('---\n') }]
}
