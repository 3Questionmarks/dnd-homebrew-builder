import { DAY_HOURS } from './calendar'
import { ruleKeys, ruleName } from './campaignRules'
import { compute } from './compute'
import { homebrewEntries, type HomebrewEntry } from './homebrew'
import { buildRegistry, entryKey, parseDocs, type LocalFile } from './loader'
import { LEVEL_LIMIT } from './settings'
import { KINDS, MAX_COUNT, MAX_HANDS, MAX_SLOTS } from './equipment'
import type { RuleTemplate, TemplateHomebrew } from './templates'
import type { Character, CharacterSettings, Registry } from './types'

// Templates as files, to send to someone else. A file can have been written by anyone, so nothing in it is taken as it
// is: only known settings with sensible values get through, homebrew is read again from its own text, and what could
// stop the app from opening is left out. Importing one only adds it to the list; using it is a separate step.

const FORMAT = 'rules-template', VERSION = 1
/** Characters in a file. An online account's settings, homebrew and templates have 2 MB between them. */
export const FILE_LIMIT = 1_000_000
const ENTRY_LIMIT = 100_000, ENTRIES = 300

export function templateFile(t: RuleTemplate): string {
  const { name, rules, values, required, homebrew } = t
  return JSON.stringify({ format: FORMAT, version: VERSION, name, rules, values, required, homebrew }, null, 1)
}

// ---------- settings ----------

type Check = (v: unknown) => unknown
const BAD = Symbol('bad')
class Wrong extends Error {}
const need = (ok: boolean) => { if (!ok) throw new Wrong() }
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const unsafe = (k: string) => k === '__proto__' || k === 'constructor' || k === 'prototype'

const num = (min: number, max: number, whole = true): Check => (v) => { need(typeof v === 'number' && v >= min && v <= max && (!whole || Number.isInteger(v))); return v }
const str = (max: number, like = /^/): Check => (v) => { need(typeof v === 'string' && v.length <= max && like.test(v)); return v }
const bool: Check = (v) => { need(typeof v === 'boolean'); return v }
const oneOf = (...all: string[]): Check => (v) => { need(all.includes(v as string)); return v }
const list = (max: number, of: Check, min = 0): Check => (v) => { need(Array.isArray(v) && v.length <= max && v.length >= min); return (v as unknown[]).map(of) }
const map = (max: number, of: Check, key = /^/): Check => (v) => {
  need(isObj(v)); const all = Object.entries(v as object); need(all.length <= max)
  return Object.fromEntries(all.map(([k, x]) => { need(!unsafe(k) && k.length <= 250 && key.test(k)); return [k, of(x)] }))
}
const orNull = (of: Check): Check => (v) => (v === null ? v : of(v))
/** These fields and no others. Those ending in ? can be missing. */
const shape = (fields: Record<string, Check>): Check => (v) => {
  need(isObj(v)); const out: Record<string, unknown> = {}
  for (const [f, of] of Object.entries(fields)) {
    const name = f.replace('?', ''), x = (v as Record<string, unknown>)[name]
    if (x === undefined && f.endsWith('?')) continue
    out[name] = of(x)
  }
  return out
}

const COLOUR = str(9, /^#[\da-f]{3,8}$/i), ID = str(120), OFF = list(5000, str(250))
const LEVELS = list(40, shape({ mods: list(30, shape({ kind: oneOf('d20', 'speedFt', 'speedPct', 'hpPct', 'dis', 'noMove', 'death'), 'value?': num(-1000, 1000, false), 'target?': str(40) })) }))
const CHECKS: Partial<Record<keyof CharacterSettings, Check>> = {
  advancement: oneOf('milestone', 'xp'),
  maxLevel: orNull(num(1, LEVEL_LIMIT)),
  xpTable: orNull(list(LEVEL_LIMIT, num(0, 1e9), 1)),
  hpMode: oneOf('fixed', 'rolled', 'manual'),
  hpFixed: shape({ type: oneOf('average', 'max', 'number'), value: num(0, 10_000) }),
  hpRoll: shape({ avgFloor: bool, rerollBelow: num(0, 1000), rerollMax: num(0, 1000) }),
  abilityMethod: oneOf('manual', 'rolled', 'standard', 'pointbuy'),
  pointBuy: shape({ budget: num(0, 10_000), start: num(0, 100), max: num(0, 100), steps: map(120, num(0, 10_000), /^\d{1,3}$/) }),
  standardArray: list(30, num(0, 1000)),
  abilityRoll: shape({ count: num(1, 20), die: num(2, 1000), dropLowest: num(0, 20), dropHighest: num(0, 20), rerollBelow: num(0, 1000), rerollMax: num(0, 1000),
    arrays: num(1, 10), rollsPerArray: num(1, 12), limitTotals: bool, totalOf: oneOf('best', 'all'), validMin: num(-100_000, 100_000), validMax: num(-100_000, 100_000) }),
  skillAbilities: map(300, list(30, ID)),
  craftTimes: map(3000, num(0, 1_000_000, false)),
  equipLayout: shape({ hands: num(0, MAX_HANDS), side: orNull(num(0, MAX_COUNT)), slots: list(MAX_SLOTS, shape({ id: str(40, /^(?!(side|hand\d*)$)[\w-]+$/), name: str(40), accepts: list(KINDS.length, oneOf(...KINDS.map(([k]) => k))), count: orNull(num(0, MAX_COUNT)), at: oneOf('left', 'right', 'below') })) }),
  rng: shape({ method: oneOf('fair', 'basic', 'karmic'), low: num(0, 20), streak: num(0, 1000), extra: num(0, 1000) }),
  currencyDefs: list(50, shape({ id: str(30, /^[a-z0-9]*$/), cp: num(1, 1e9), 'change?': bool })),
  currencyLook: map(50, shape({ 'name?': str(60), 'short?': str(20), 'color?': COLOUR }), /^[a-z0-9]*$/),
  exhaustionEdits: map(4, LEVELS, /^(r2024|r2014|homebrew|custom)$/),
  exhaustionLevels: LEVELS,
  exhaustionTable: list(40, shape({ d20: num(-1000, 1000, false), 'speedFt?': num(-1000, 1000, false), speed: num(0, 100, false), hp: num(0, 100, false), dis: list(40, str(40)) })),
  calendar: shape({ preset: oneOf('gregorian', 'tamriel', 'tamriel13', 'custom'), months: list(100, shape({ name: str(60), days: num(1, 1000), 'dawn?': num(0, DAY_HOURS[1] * 60), 'dusk?': num(0, DAY_HOURS[1] * 60) }), 1), 'dayHours?': num(...DAY_HOURS), weekdays: list(100, str(60)),
    leap: oneOf('every', 'gregorian', 'none'), leapEvery: num(1, 100_000), leapOffset: num(-1e6, 1e6), leapMonth: num(-1, 99), leapDayName: str(60), eraBefore: str(30), eraAfter: str(30), weekdayAnchor: num(-1e9, 1e9) }),
  homebrewOff: OFF, sourcesOff: OFF,
}
const check = (of: Check, v: unknown): unknown => { try { return of(v) } catch (e) { if (e instanceof Wrong) return BAD; throw e } }

// ---------- homebrew ----------

const textIf = (v: unknown) => v == null || typeof v === 'string'
const named = (v: unknown, by: 'name' | 'id') => v == null || (Array.isArray(v) && v.every((x) => isObj(x) && typeof x[by] === 'string' && textIf(x.description)))
/** Whether an entry has the outline the app counts on: words where it shows words, lists where it goes through lists. */
function sound(text: string): boolean {
  const [d] = parseDocs(text, false)
  if (!isObj(d) || !entryKey(d) || Object.keys(d).some(unsafe)) return false
  if (!['id', 'name', 'patch', 'book', 'class', 'description', 'category', 'type', 'rarity', 'lore'].every((k) => textIf(d[k]))) return false
  if (!named(d.features, 'name') || !(d.tags == null || (Array.isArray(d.tags) && d.tags.every((x) => typeof x === 'string')))) return false
  return d.kind !== 'rules' || (['options', 'effects', 'abilities', 'skills'].every((k) => named(d[k], 'id') && named(d[k], 'name')) && !(Array.isArray(d.abilities) && !d.abilities.length)
    && (d.formulas == null || (isObj(d.formulas) && Object.values(d.formulas).every((x) => typeof x === 'string' || typeof x === 'number'))))
}

/** Whether characters can still be worked out with these added: a plain one, and one of each class, species and background they bring. */
function works(entries: HomebrewEntry[]): boolean {
  try {
    const reg = buildRegistry(entries.map(asFile))
    const base = { id: 'x', name: 'x', level: 5, baseScores: Object.fromEntries(reg.rules.abilities.map((a) => [a.id, 10])), choices: {}, inventory: [], hp: { current: null, temp: 0 },
      resourcesUsed: {}, currency: { cp: 0, sp: 0, gp: 0, pp: 0 }, notes: '', customFeatures: [], settings: {}, ownRules: true, ownDisplay: true } as unknown as Character
    const tries: Partial<Character>[] = [{}]
    for (const e of entries) {
      const id = e.key.slice(e.kind.length + 1).replace(/^patch-/, '')
      if (e.kind === 'class') tries.push({ classId: id }, { classId: Object.keys(reg.classes).find((x) => x !== id), settings: { levelClasses: [id] } })
      if (e.kind === 'subclass' && reg.subclasses[id]) tries.push({ classId: reg.subclasses[id].class, subclassId: id })
      if (e.kind === 'species') tries.push({ speciesId: id })
      if (e.kind === 'background') tries.push({ backgroundId: id })
      if (e.kind === 'item') tries.push({ inventory: [{ uid: 'i', itemId: id, qty: 1, equipped: true }] as unknown as Character['inventory'] })
    }
    for (const t of tries) compute({ ...base, ...t }, reg)
    return true
  } catch { return false }
}
/** An entry as a file of its own, named so an error in it can be told apart. */
export const asFile = (e: { key: string; text: string }): LocalFile => ({ name: `${e.key}.yaml`, text: e.text })

export interface Imported { template: Omit<RuleTemplate, 'id' | 'saved'>; /** names of what was in the file but couldn't be used */ left: string[] }

/** Read a template file. Throws, in words for the player, when it isn't one. */
export function readTemplate(text: string, reg: Registry): Imported {
  if (text.length > FILE_LIMIT) throw new Error('This file is too big to be a template.')
  let raw: unknown
  try { raw = JSON.parse(text) } catch { throw new Error("This isn't a template file.") }
  if (!isObj(raw) || raw.format !== FORMAT || !isObj(raw.rules) || !isObj(raw.values)) throw new Error("This isn't a template file.")
  if (typeof raw.version !== 'number' || raw.version > VERSION) throw new Error('This template was saved by a newer version of the app. Refresh the page and try again.')
  const left: string[] = [], src = raw.values

  const values: Record<string, unknown> = {}, bad = new Set<string>()
  for (const [k, of] of Object.entries(CHECKS)) {
    if (!Object.hasOwn(src, k)) continue
    const v = check(of, src[k])
    if (v === BAD) bad.add(k)
    else values[k] = v
  }
  const options: Record<string, unknown> = {}
  if (isObj(src.options)) for (const [k, v] of Object.entries(src.options).slice(0, 2000)) {
    if (/^[\w-]{1,80}$/.test(k) && !unsafe(k) && (v === null || typeof v === 'boolean' || Number.isFinite(v) || (typeof v === 'string' && v.length <= 500))) options[k] = v
  }
  values.options = options

  const rules: Record<string, string> = {}
  for (const [id, said] of Object.entries(raw.rules).slice(0, 2000)) {
    if (!/^(option\.)?[\w-]{1,80}$/.test(id) || unsafe(id)) continue
    const own = ruleName(id, reg), name = own !== id.replace(/^option\./, '') || typeof said !== 'string' ? own : said.slice(0, 120)
    // a rule with a setting that makes no sense is left out whole
    const keys = [...(unsafe(id) ? [] : ruleKeys(id)), ...(id === 'currency' ? ['currencyLook'] : [])]
    if (keys.some((k) => bad.has(k))) left.push(name)
    else rules[id] = name
  }

  let entries: HomebrewEntry[] = []
  const sent = Array.isArray(raw.homebrew) ? raw.homebrew : []
  for (const e of sent.slice(0, ENTRIES) as unknown[]) {
    const its = isObj(e) && typeof e.text === 'string' && e.text.length <= ENTRY_LIMIT ? e.text : undefined
    let one: HomebrewEntry[] = []
    // what it is comes from its text, not from what the file calls it
    try { if (its !== undefined && sound(its)) one = homebrewEntries([{ name: 'x.yaml', text: its }]) } catch { /* unreadable: left out */ }
    if (one.length === 1 && !entries.some((x) => x.key === one[0].key)) entries.push(one[0])
    else left.push(isObj(e) && typeof e.name === 'string' && e.name ? e.name.slice(0, 120) : 'A homebrew entry')
  }
  if (sent.length > ENTRIES) left.push(`${sent.length - ENTRIES} more homebrew entries`)
  if (entries.length && !works(entries)) {
    let kept: HomebrewEntry[] = []
    const add = (some: HomebrewEntry[]) => {
      if (works([...kept, ...some])) kept = [...kept, ...some]
      else if (some.length === 1) left.push(some[0].name)
      else { add(some.slice(0, some.length >> 1)); add(some.slice(some.length >> 1)) }
    }
    add(entries)
    entries = kept
  }
  const homebrew: TemplateHomebrew[] = entries.map(({ key, kind, name, text }) => ({ key, kind, name, text }))
  if (!Object.keys(rules).length && !homebrew.length) throw new Error('There is nothing in this template that can be used.')
  const required = Array.isArray(raw.required) ? [...new Set(raw.required.filter((r): r is string => typeof r === 'string' && Object.hasOwn(rules, r)))] : undefined
  return { left, template: {
    name: (typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim().slice(0, 60) : '') || 'Imported template',
    rules, values: values as Partial<CharacterSettings>, ...(required && { required }), ...(homebrew.length && { homebrew }),
  } }
}
