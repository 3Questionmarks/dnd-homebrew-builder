// What a feat (and later other homebrew) gives, as the editor shows it: a table of modifiers, one change a row, and
// options, choices the player makes between named options that each give their own. Made into effects and choices, and back.
import { parse as parseYaml, stringify } from 'yaml'
import { slug } from '../loader'
import type { Choice, ChoiceOption, Effect, Formula } from '../types'
import { actionOf, featureOf, type ActionForm } from './actions'
import type { Requires } from '../prereq'

export type ModType =
  | 'bonus' | 'set' | 'setBase' | 'atLeast' | 'atMost' | 'scale' | 'multiply' | 'tempHp'
  | 'advantage' | 'disadvantage' | 'autoFail' | 'rollBonus'
  | 'proficiency' | 'expertise' | 'halfProficiency' | 'proficiencyOrExpertise' | 'proficiencyOrAnother'
  | 'resist' | 'immune' | 'vulnerable' | 'conditionImmune'
  | 'saveAdv' | 'saveDis' | 'unarmoredAC' | 'uses' | 'note'
  | 'override' | 'd20Is' | 'd20Min' | 'reroll' | 'noActions' | 'keepsSpeed' | 'keeps' | 'flag' | 'value'
  | 'rider' | 'dice' | 'spellBonus' | 'lessDamage' | 'rollHelp' | 'hitDice' | 'extraAction' | 'regains' | 'eachTurn' | 'unarmed' | 'attack'
  | 'spell' | 'spellAbility'
  | 'chooseScore' | 'chooseSkill' | 'chooseLanguage' | 'chooseFeat' | 'chooseTool' | 'chooseSpell' | 'chooseSpellAbility' | 'chooseOption'
  | 'raw'

export interface Mod {
  type: ModType
  /** written back under the older key it was read from (dawnTemp, deathSaveMin) */
  old?: string
  /** what it changes: a stat, a roll, a proficiency, a damage type or condition; the name of limited uses */
  sub: string
  /** how: a number or formula, dice, or words. For a choice of scores, how much each pick adds */
  value: string
  /** only while this formula is true */
  when?: string
  /** a Multiplier's rounding: down unless it says */
  round?: 'nearest' | 'up'
  /** a choice's: how many, out of which (none: any), and its id and name as they were */
  count?: number
  from?: string[]
  grant?: 'proficiency' | 'expertise'
  /** a choice of scores can take the same one twice; a choice of feats doesn't need the DM's permission */
  twice?: boolean
  skipsDm?: boolean
  cid?: string
  cname?: string
  /** a choice of feats or tools: only these ids (the categories are `from`) */
  ids?: string[]
  /** a choice of spells: the spell search's filters, and the highest level as a formula */
  facets?: Record<string, string[]>
  maxLevel?: string
  swap?: 'long' | 'level'
  /** the categories were written as a list */
  catList?: boolean
  /** a choice of spells: of these levels and schools (`from` is the class lists), and whether each was written as a list; for a key of some spell levels (`slots.L`, `damage.spell.L`), those levels */
  levels?: number[]
  schools?: string[]
  lists?: { level?: boolean; school?: boolean }
  /** the fields of a row that is one object: an add-on to attacks, less damage, an attack… */
  obj?: Record<string, unknown>
  /** limited uses come back on this rest */
  reset?: string
  /** a choice's picks unlocked by level, one level each, and what the levels count */
  unlock?: number[]
  unlockBy?: 'class' | 'character'
  /** anything else, kept as YAML: an effect or a choice */
  as?: 'effect' | 'choice'
  /** rows from one effect are written as one effect again */
  g?: number
}

/** A choice between named options, each with its own modifiers and options. */
export interface OptionGroup {
  id: string
  name: string
  description?: string
  short?: string
  count: number
  /** picks unlocked by level, one level each, and what the levels count */
  unlock?: number[]
  unlockBy?: 'class' | 'character'
  /** the same option can be picked more than once */
  twice?: boolean
  options: OptionForm[]
  /** its place among the choices it was read from */
  at?: number
  /** keys it was written with, kept when they're empty */
  had?: string[]
  rest: Record<string, unknown>
}
export interface OptionForm {
  name: string
  description: string
  short?: string
  /** its prerequisite as written (words and check), and as parts once it's been edited */
  pre?: { text?: string; check?: string }
  requires?: Requires
  /** features it gives, as actions */
  actions?: ActionForm[]
  mods: Mod[]
  groups: OptionGroup[]
  had?: string[]
  rest: Record<string, unknown>
}

export interface Gives { mods: Mod[]; groups: OptionGroup[] }

/** keys with a spell level in them, which the editor shows as one with the levels picked: slots.1, damage.spell.0 */
const LEVELLED = /^(slots|damage\.spell)\.(\d)$/
export const ofLevels = (sub: string) => sub.endsWith('.L')
const MAPS = { bonus: 'add', set: 'set', setBase: 'setBase', atLeast: 'atLeast', atMost: 'atMost', scale: 'scale', rollBonus: 'rollBonus', override: 'override', d20Is: 'd20Is', d20Min: 'd20Min', reroll: 'reroll' } as const
const LISTS = { advantage: 'advantage', disadvantage: 'disadvantage', autoFail: 'autoFail', proficiency: 'proficiency', expertise: 'expertise', halfProficiency: 'halfProficiency', proficiencyOrExpertise: 'proficiencyOrExpertise', noActions: 'noActions', keepsSpeed: 'keepsSpeed', keeps: 'keeps' } as const
/** effects that are on or off: `flag` rows, the key as `sub` */
export const FLAGS = ['deathSaveAgain', 'doubleHitDice', 'maxHitDice', 'wards', 'noSpells', 'somaticHandsFull', 'halfOnChecks'] as const
/** effects that are one number: `value` rows */
export const VALUES = ['dawnTemp', 'deathSaveMin'] as const
/** effects that are one object, and the keys each can have */
export const OBJECTS: Partial<Record<ModType, string[]>> = {
  rider: ['name', 'when', 'add', 'to', 'resource', 'oncePerTurn', 'weapons', 'ability', 'note'],
  lessDamage: ['name', 'from', 'save', 'types', 'magic', 'evasion', 'halve', 'reduce', 'reaction', 'resource', 'note'],
  rollHelp: ['name', 'on', 'ability', 'reroll', 'd20', 'only', 'power', 'add', 'failed', 'resource', 'keepIfFailed'],
  hitDice: ['dice', 'type', 'only'],
  extraAction: ['kind', 'note', 'attacks'],
  regains: ['dice', 'every'],
  eachTurn: ['heal', 'atZero', 'temp'],
  unarmed: ['damage', 'damageType'],
  attack: ['name', 'natural', 'ability', 'toHit', 'proficient', 'damage', 'damageType', 'damageOnly', 'addAbilityToDamage', 'range', 'notes'],
  dice: ['to', 'dice', 'type'],
  spellBonus: ['to', 'how', 'add', 'set', 'type', 'levels', 'ability', 'class', 'spell'],
}
const DEFENSES = ['resist', 'immune', 'vulnerable', 'conditionImmune'] as const
const CHOOSE: Partial<Record<ModType, { from: string; base: string; name: string }>> = {
  chooseScore: { from: 'abilities', base: 'asi', name: 'Ability Score Increase' },
  chooseSkill: { from: 'skills', base: 'skills', name: 'Skills' },
  chooseLanguage: { from: 'languages', base: 'languages', name: 'Languages' },
  chooseFeat: { from: 'feats', base: 'feat', name: 'Feat' },
  chooseTool: { from: 'tools', base: 'tool', name: 'Tool' },
  chooseSpell: { from: 'spells', base: 'spell', name: 'Spell' },
  chooseSpellAbility: { from: 'abilities', base: 'ability', name: 'Spellcasting ability' },
  chooseOption: { from: 'options', base: 'option', name: 'Option' },
}
/** a choice from a list of options: what it leaves out and who it picks as, kept in `obj` */
const LIST_KEYS = ['exclude', 'tags', 'as']
const GRANT_KEYS = ['ability', 'free', 'noSlot', 'cls', 'castAt', 'time', 'range', 'prepared', 'components', 'concentration', 'atLevel']
export const isChoice = (t: ModType) => t in CHOOSE

let groupCount = 0
/** a group for a new row: its own effect */
export const newGroup = () => --groupCount

const num = (v: string): Formula => (/^-?\d+(\.\d+)?$/.test(v.trim()) ? +v : v.trim())
const yamlOf = (v: unknown) => stringify(v, { lineWidth: 0 }).trim()
const isFormula = (v: unknown): v is Formula => typeof v === 'string' || typeof v === 'number'
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')

// ---------- read ----------

/** The rows one effect is, or one raw row. */
function effectMods(e: Effect, g: number): Mod[] {
  const raw = (): Mod[] => [{ type: 'raw', as: 'effect', sub: '', value: yamlOf(e), g }]
  const rec = e as Record<string, unknown>
  const when = e.when === undefined ? undefined : String(e.when)
  if (e.when !== undefined && !isFormula(e.when)) return raw()
  const out: Mod[] = []
  const row = (m: Omit<Mod, 'g' | 'when'>) => out.push({ ...m, ...(when !== undefined ? { when } : {}), g })
  for (const [k, v] of Object.entries(rec)) {
    if (k === 'when') continue
    const map = (Object.entries(MAPS) as [ModType, string][]).find(([, key]) => key === k)
    const list = (Object.entries(LISTS) as [ModType, string][]).find(([, key]) => key === k)
    if (k === 'multiply') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return raw()
      for (const [sub, x] of Object.entries(v as Record<string, unknown>)) {
        if (isFormula(x)) row({ type: 'multiply', sub, value: String(x) })
        else if (x && typeof x === 'object' && isFormula((x as { by: Formula }).by) && Object.keys(x).every((y) => y === 'by' || y === 'round')) {
          const r = (x as { round?: string }).round
          row({ type: 'multiply', sub, value: String((x as { by: Formula }).by), ...(r === 'nearest' || r === 'up' ? { round: r } : {}) })
        } else return raw()
      }
    } else if (map) {
      if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.values(v).every(isFormula)) return raw()
      const same = new Map<string, Mod>()
      for (const [sub, x] of Object.entries(v as Record<string, Formula>)) {
        const l = sub.match(LEVELLED)
        if (!l) { row({ type: map[0], sub, value: String(x) }); continue }
        const at = same.get(`${l[1]}=${x}`)
        if (at) { at.levels = [...at.levels!, +l[2]].sort((a, b) => a - b); continue }
        row({ type: map[0], sub: `${l[1]}.L`, value: String(x), levels: [+l[2]] })
        same.set(`${l[1]}=${x}`, out.at(-1)!)
      }
    } else if (list) {
      if (!strings(v)) return raw()
      for (const sub of v) row({ type: list[0], sub, value: '' })
    } else if (k === 'defense') {
      if (!strings(v)) return raw()
      for (const d of v) {
        const [as, ...t] = d.split('.')
        if (!(DEFENSES as readonly string[]).includes(as) || !t.length) return raw()
        row({ type: as as ModType, sub: t.join('.'), value: '' })
      }
    } else if (k === 'saveWhen') {
      if (!v || typeof v !== 'object' || !Object.entries(v).every(([a, x]) => (a === 'advantage' || a === 'disadvantage') && typeof x === 'string')) return raw()
      for (const [a, x] of Object.entries(v as Record<string, string>)) row({ type: a === 'advantage' ? 'saveAdv' : 'saveDis', sub: '', value: x })
    } else if (k === 'tempHp') {
      const t = v as { amount?: Formula; on?: string }
      if (!t || typeof t !== 'object' || !isFormula(t.amount) || !Object.keys(t).every((x) => x === 'amount' || x === 'on')) return raw()
      row({ type: 'tempHp', sub: t.on ?? 'start', value: String(t.amount) })
    } else if (k in OBJECTS) {
      if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.keys(v).every((x) => OBJECTS[k as ModType]!.includes(x))) return raw()
      const obj = structuredClone(v) as Record<string, unknown>
      // the editor's chips are words: spell levels as "0", "3"
      if (k === 'spellBonus' && Array.isArray(obj.levels)) obj.levels = obj.levels.map(String)
      row({ type: k as ModType, sub: '', value: '', obj })
    } else if (k === 'spells') {
      if (!Array.isArray(v) || !v.every((x) => x && typeof x === 'object' && typeof x.spell === 'string' && Object.keys(x).every((y) => y === 'spell' || GRANT_KEYS.includes(y)))) return raw()
      let last: Mod | undefined
      for (const { spell, ...how } of v as { spell: string }[]) {
        if (last && JSON.stringify(last.obj) === JSON.stringify(how)) { last.ids = [...last.ids!, spell]; continue }
        row({ type: 'spell', sub: spell, value: '', obj: how, ids: [spell] })
        last = out.at(-1)
      }
    } else if (k === 'spellAbility' && typeof v === 'string') row({ type: 'spellAbility', sub: v, value: '' })
    else if ((FLAGS as readonly string[]).includes(k) && v === true) row({ type: 'flag', sub: k, value: '' })
    // the older ways of saying these
    else if (k === 'deathSaveMin' && isFormula(v)) row({ type: 'd20Min', sub: 'deathSave', value: String(v), old: k })
    else if (k === 'dawnTemp' && isFormula(v)) row({ type: 'tempHp', sub: 'dawn', value: String(v), old: k })
    else if (k === 'unarmoredAC' && isFormula(v)) row({ type: 'unarmoredAC', sub: '', value: String(v) })
    else if (k === 'note' && typeof v === 'string') row({ type: 'note', sub: '', value: v })
    else if (k === 'resource') {
      const r = v as Record<string, unknown>
      if (!r || typeof r.name !== 'string' || !isFormula(r.max) || !Object.keys(r).every((x) => ['name', 'max', 'reset'].includes(x)) || (r.reset !== undefined && typeof r.reset !== 'string')) return raw()
      row({ type: 'uses', sub: r.name, value: String(r.max), ...(r.reset !== undefined ? { reset: r.reset as string } : {}) })
    } else return raw()
  }
  return out.length ? out : raw()
}

/** A choice as a row, or undefined if it's one with options or one the rows can't make. */
function choiceMod(c: Choice): Mod | undefined {
  const type = c.from === 'abilities' && c.spellAbility ? 'chooseSpellAbility' : (Object.entries(CHOOSE) as [ModType, { from: string }][]).find(([t, x]) => x.from === c.from && t !== 'chooseSpellAbility')?.[0]
  if (!type || c.options) return
  const keys: Record<string, string[]> = {
    chooseScore: ['amount', 'filter', 'allowDuplicates'], chooseSkill: ['grant', 'filter'], chooseLanguage: ['filter'], chooseFeat: ['category', 'skipsDm', 'filter'], chooseTool: ['category', 'filter'],
    chooseSpell: ['level', 'school', 'lists', 'filter', 'spell', 'facets', 'maxLevel', 'levels', 'levelsBy', 'swap'], chooseSpellAbility: ['filter', 'spellAbility'], chooseOption: ['list', 'filter', ...LIST_KEYS],
  }
  if (!Object.keys(c).every((k) => ['id', 'name', 'from', 'choose', ...keys[type]].includes(k))) return
  if (type === 'chooseSpell') {
    const lv = c.level === undefined ? [] : [c.level].flat(), sc = c.school === undefined ? [] : [c.school].flat()
    if (!lv.every((x) => typeof x === 'number') || !strings(sc) || (c.lists !== undefined && !strings(c.lists)) || (c.filter !== undefined && !strings(c.filter)) || (c.choose !== undefined && typeof c.choose !== 'number')) return
    if (c.spell !== undefined && (typeof c.spell !== 'object' || !Object.keys(c.spell).every((k) => GRANT_KEYS.includes(k)))) return
    return { type, sub: '', value: '', cid: c.id, ...(c.name !== undefined ? { cname: c.name } : {}), ...(c.choose !== undefined ? { count: c.choose } : {}),
      from: c.lists ?? [], levels: lv, schools: sc, ...(c.filter ? { ids: c.filter } : {}), obj: { ...c.spell }, lists: { level: Array.isArray(c.level), school: Array.isArray(c.school) },
      ...(c.facets ? { facets: structuredClone(c.facets) as Record<string, string[]> } : {}), ...(c.maxLevel !== undefined ? { maxLevel: String(c.maxLevel) } : {}),
      ...(c.swap === 'long' || c.swap === 'level' ? { swap: c.swap } : {}), ...(Array.isArray(c.levels) ? { unlock: c.levels } : {}), ...(c.levelsBy ? { unlockBy: c.levelsBy } : {}) }
  }
  if (type === 'chooseOption') {
    if (typeof c.list !== 'string' || (c.filter !== undefined && !strings(c.filter)) || (c.choose !== undefined && typeof c.choose !== 'number')
      || (c.exclude !== undefined && !strings(c.exclude)) || (c.tags !== undefined && !strings(c.tags)) || (c.as !== undefined && typeof c.as !== 'string' && !strings(c.as))) return
    return { type, sub: c.list, value: '', cid: c.id, ...(c.name !== undefined ? { cname: c.name } : {}), ...(c.choose !== undefined ? { count: c.choose } : {}),
      ...(c.filter ? { ids: c.filter } : {}), obj: Object.fromEntries(LIST_KEYS.filter((k) => k in c).map((k) => [k, structuredClone(c[k as keyof Choice])])) }
  }
  const byCat = type === 'chooseFeat' || type === 'chooseTool'
  const from = byCat ? (c.category === undefined ? [] : [c.category].flat()) : c.filter ?? []
  if (!strings(from) || (byCat && c.filter !== undefined && !strings(c.filter)) || (c.choose !== undefined && typeof c.choose !== 'number') || (c.amount !== undefined && typeof c.amount !== 'number')) return
  return {
    type, sub: '', value: type === 'chooseScore' && c.amount !== undefined ? String(c.amount) : '', cid: c.id, ...(c.name !== undefined ? { cname: c.name } : {}),
    ...(c.choose !== undefined ? { count: c.choose } : {}), from, ...(byCat && c.filter ? { ids: c.filter } : {}), ...(Array.isArray(c.category) ? { catList: true } : {}),
    ...(c.grant ? { grant: c.grant } : {}), ...(c.allowDuplicates ? { twice: true } : {}), ...(c.skipsDm ? { skipsDm: true } : {}),
    ...(Array.isArray(c.levels) ? { unlock: c.levels } : {}), ...(c.levelsBy ? { unlockBy: c.levelsBy } : {}),
  }
}

const OPTION_KEYS = ['name', 'description', 'short', 'prerequisite', 'prerequisiteCheck', 'features', 'effects', 'choices']
function optionGroup(c: Choice, at: number): OptionGroup | undefined {
  if (!Array.isArray(c.options) || c.from !== undefined || !c.options.every((o) => o && typeof o.name === 'string')) return
  if (c.choose !== undefined && typeof c.choose !== 'number') return
  if (c.levels !== undefined && !(Array.isArray(c.levels) && c.levels.every((l) => typeof l === 'number'))) return
  const { id, name, choose, options, description, short, levels, levelsBy, allowDuplicates, ...rest } = c
  const had = (o: object, keys: string[]) => keys.filter((k) => k in o)
  return {
    id, name: name ?? '', count: choose ?? 1, at, had: had(c, ['name', 'choose']), rest,
    ...(description ? { description } : {}), ...(short ? { short } : {}), ...(levels ? { unlock: levels } : {}), ...(levelsBy ? { unlockBy: levelsBy } : {}), ...(allowDuplicates ? { twice: true } : {}),
    options: options!.map((o): OptionForm => ({
      name: o.name, description: o.description ?? '', ...(o.short ? { short: o.short } : {}),
      ...(o.prerequisite || o.prerequisiteCheck ? { pre: { text: o.prerequisite, check: o.prerequisiteCheck } } : {}), ...(o.features?.length ? { actions: o.features.map(actionOf) } : {}),
      ...givesOf(o.effects ?? [], o.choices ?? []), had: had(o, ['description', 'effects', 'choices']),
      rest: Object.fromEntries(Object.entries(o).filter(([k]) => !OPTION_KEYS.includes(k))),
    })),
  }
}

/** What some effects and choices are, as rows and options. */
export function givesOf(effects: Effect[], choices: Choice[]): Gives {
  const mods: Mod[] = [], groups: OptionGroup[] = []
  effects.forEach((e) => mods.push(...effectMods(e, newGroup())))
  choices.forEach((c, i) => {
    const g = optionGroup(c, i)
    if (g) { groups.push(g); return }
    if (c.ifHave === 'another' && ['skills', 'tools', 'languages'].includes(c.from ?? '') && c.filter?.length && Object.keys(c).every((k) => ['id', 'name', 'from', 'filter', 'ifHave', 'choose'].includes(k))) {
      const g = newGroup(); c.filter.forEach((id) => mods.push({ type: 'proficiencyOrAnother', sub: `${c.from!.slice(0, -1)}.${id}`, value: '', g })); return
    }
    mods.push(choiceMod(c) ?? { type: 'raw', as: 'choice', sub: '', value: yamlOf(c), g: newGroup() })
  })
  return { mods, groups }
}

// ---------- write ----------

const choiceId = (base: string, used: Set<string>) => { let id = base, k = 1; while (used.has(id)) id = `${base}${++k}`; used.add(id); return id }

/** The effects and choices for some rows and options. */
export function partsOf(g: Gives, used = new Set<string>()): { effects: Effect[]; choices: Choice[] } {
  for (const m of g.mods) if (m.cid) used.add(m.cid)
  for (const o of g.groups) used.add(o.id)
  const effects: Effect[] = [], choices: Choice[] = []
  let cur: Record<string, unknown> | undefined, curG: number | undefined, curWhen: string | undefined
  const start = (m: Mod) => { cur = m.when ? { when: num(m.when) } : {}; curG = m.g; curWhen = m.when; effects.push(cur as Effect) }
  /** this row's place in the current effect; a new effect when it's from another one, or has the key already */
  const into = (m: Mod, key: string, sub?: string) => {
    if (!cur || m.g === undefined || curG !== m.g || curWhen !== m.when) start(m)
    else if (sub === undefined ? key in cur! && !Array.isArray(cur![key]) : (cur![key] as Record<string, unknown> | undefined)?.[sub] !== undefined) start(m)
    return cur!
  }
  // "proficiency, or another if they have it": a choice of just those, that asks for others in place of any had
  const another = g.mods.filter((m) => m.type === 'proficiencyOrAnother' && m.sub)
  for (const kind of ['skill', 'tool', 'language']) {
    const ids = another.filter((m) => m.sub.startsWith(`${kind}.`)).map((m) => m.sub.slice(kind.length + 1))
    if (ids.length) choices.push({ id: choiceId(`${kind}s`, used), name: kind === 'skill' ? 'Skills' : kind === 'tool' ? 'Tools' : 'Languages', from: `${kind}s`, filter: ids, ifHave: 'another' } as Choice)
  }
  for (const m of g.mods) {
    if (m.type === 'proficiencyOrAnother') continue
    const legacy = !!m.old && ((m.old === 'dawnTemp' && m.type === 'tempHp' && m.sub === 'dawn') || (m.old === 'deathSaveMin' && m.type === 'd20Min' && m.sub === 'deathSave'))
    const map = legacy ? undefined : MAPS[m.type as keyof typeof MAPS], list = LISTS[m.type as keyof typeof LISTS], ch = CHOOSE[m.type]
    if (ch) {
      const c: Record<string, unknown> = { id: m.cid ?? choiceId(ch.base, used), name: m.cname ?? (m.type === 'chooseSkill' && m.grant === 'expertise' ? 'Expertise' : ch.name), from: ch.from }
      if (m.unlock?.length) { c.levels = [...m.unlock].sort((a, b) => a - b); if (m.unlockBy) c.levelsBy = m.unlockBy }
      else if (m.count !== undefined && (m.cid || m.count !== 1)) c.choose = m.count
      if (m.type === 'chooseScore') { if (m.value.trim()) c.amount = +m.value || 1; if (m.twice) c.allowDuplicates = true }
      if (m.type === 'chooseSkill' && m.grant === 'expertise') c.grant = 'expertise'
      if (m.type === 'chooseSpell') {
        const lv = m.levels ?? [], sc = m.schools ?? []
        if (lv.length) c.level = lv.length === 1 && !m.lists?.level ? lv[0] : lv
        if (sc.length) c.school = sc.length === 1 && !m.lists?.school ? sc[0] : sc
        if (m.from?.length) c.lists = m.from
        if (m.ids?.length) c.filter = m.ids
        if (m.obj && Object.keys(tidy(m.obj)).length) c.spell = tidy(m.obj)
        const f = Object.fromEntries(Object.entries(m.facets ?? {}).filter(([, v]) => v?.length))
        if (Object.keys(f).length) c.facets = f
        if (m.maxLevel?.trim()) c.maxLevel = num(m.maxLevel)
        if (m.swap) c.swap = m.swap
      } else if (m.type === 'chooseOption') {
        c.list = m.sub
        if (m.ids?.length) c.filter = m.ids
        for (const k of LIST_KEYS) { const v = m.obj?.[k]; if (v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)) c[k] = v }
      } else if (m.type === 'chooseSpellAbility') { if (m.from?.length) c.filter = m.from; c.spellAbility = true }
      else if (m.type === 'chooseFeat' || m.type === 'chooseTool') {
        if (m.from?.length) c.category = m.from.length === 1 && !m.catList ? m.from[0] : m.from
        if (m.skipsDm) c.skipsDm = true
        if (m.ids?.length) c.filter = m.ids
      } else if (m.from?.length) c.filter = m.from
      choices.push(c as unknown as Choice)
      continue
    }
    if (m.type === 'raw') {
      try {
        const v = parseYaml(m.value) as unknown
        if (v && typeof v === 'object' && !Array.isArray(v)) (m.as === 'choice' ? choices : effects).push(v as never)
      } catch { /* the editor shows the error */ }
      cur = undefined
      continue
    }
    if (m.type === 'multiply') { if (!m.sub) continue; const e = into(m, 'multiply', m.sub); e.multiply = { ...(e.multiply as object), [m.sub]: m.round ? { by: num(m.value), round: m.round } : num(m.value) } }
    else if (map) {
      if (!m.sub) continue
      const keys = ofLevels(m.sub) ? (m.levels ?? []).map((l) => m.sub.replace(/L$/, String(l))) : [m.sub]
      if (!keys.length) continue
      const e = into(m, map, keys[0])
      e[map] = { ...(e[map] as object), ...Object.fromEntries(keys.map((k) => [k, num(m.value)])) }
    }
    else if (list) { if (!m.sub) continue; const e = into(m, list); e[list] = [...((e[list] as string[]) ?? []), m.sub] }
    else if ((DEFENSES as readonly string[]).includes(m.type)) { if (!m.sub) continue; const e = into(m, 'defense'); e.defense = [...((e.defense as string[]) ?? []), `${m.type}.${m.sub}`] }
    else if (m.type === 'saveAdv' || m.type === 'saveDis') {
      if (!m.value.trim()) continue
      const k = m.type === 'saveAdv' ? 'advantage' : 'disadvantage', e = into(m, 'saveWhen', k)
      e.saveWhen = { ...(e.saveWhen as object), [k]: m.value.trim() }
    } else if (OBJECTS[m.type]) {
      if (m.obj) { const o = tidy(m.obj); if (m.type === 'spellBonus' && Array.isArray(o.levels)) o.levels = o.levels.map(Number); if (m.type === 'spellBonus') { if (o.to === 'time') { delete o.add; delete o.how; delete o.type } else delete o.set } into(m, m.type)[m.type] = o }
    }
    else if (m.type === 'spell') { const ids = m.ids?.length ? m.ids : m.sub ? [m.sub] : []; if (ids.length) { const e = into(m, 'spells'); e.spells = [...((e.spells as unknown[]) ?? []), ...ids.map((spell) => ({ spell, ...tidy(m.obj ?? {}) }))] } }
    else if (m.type === 'spellAbility') { if (m.sub) into(m, 'spellAbility').spellAbility = m.sub }
    else if (m.type === 'flag') { if (m.sub) into(m, m.sub)[m.sub] = true }
    else if (m.type === 'value') { if (m.sub && m.value.trim()) into(m, m.sub)[m.sub] = num(m.value) }
    else if (legacy) { if (m.value.trim()) into(m, m.old!)[m.old!] = num(m.value) }
    else if (m.type === 'tempHp') { if (m.sub && m.value.trim()) into(m, 'tempHp').tempHp = { amount: num(m.value), on: m.sub } }
    else if (m.type === 'unarmoredAC') { if (m.value.trim()) into(m, 'unarmoredAC').unarmoredAC = num(m.value) }
    else if (m.type === 'note') { if (m.value.trim()) into(m, 'note').note = m.value.trim() }
    else if (m.type === 'uses') { if (m.sub.trim()) into(m, 'resource').resource = { name: m.sub.trim(), max: num(m.value || '1'), ...(m.reset ? { reset: m.reset } : {}) } }
  }
  // the options, each where it was among the choices
  for (const o of [...g.groups].sort((a, b) => (a.at ?? 1e9) - (b.at ?? 1e9))) {
    const had = (k: string, x: { had?: string[] }) => x.had?.includes(k)
    const c = {
      id: o.id || choiceId(slug(o.name) || 'option', used), ...(o.name || had('name', o) ? { name: o.name } : {}),
      ...(o.description?.trim() ? { description: o.description } : {}), ...(o.short?.trim() ? { short: o.short } : {}),
      ...(o.unlock?.length ? { levels: [...o.unlock].sort((a, b) => a - b), ...(o.unlockBy ? { levelsBy: o.unlockBy } : {}) } : o.count !== 1 || had('choose', o) ? { choose: o.count } : {}),
      ...(o.twice ? { allowDuplicates: true } : {}), ...o.rest,
      options: o.options.map((x): ChoiceOption => {
        const p = partsOf({ mods: x.mods, groups: x.groups }, used)
        return {
          name: x.name, ...(x.description || had('description', x) ? { description: x.description } : {}), ...(x.short?.trim() ? { short: x.short } : {}),
          ...(x.pre?.text ? { prerequisite: x.pre.text } : {}), ...(x.pre?.check ? { prerequisiteCheck: x.pre.check } : {}),
          ...(x.actions?.length ? { features: x.actions.filter((a) => a.name.trim()).map(featureOf) } : {}),
          ...(p.effects.length || had('effects', x) ? { effects: p.effects } : {}), ...(p.choices.length || had('choices', x) ? { choices: p.choices } : {}), ...x.rest,
        } as ChoiceOption
      }),
    } as Choice
    choices.splice(o.at === undefined ? choices.length : Math.min(o.at, choices.length), 0, c)
  }
  return { effects, choices }
}

/** an object row's fields as written, without empty ones (the form gives numbers where they're numbers) */
const tidy = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)))

/** A new option group. */
export const emptyGroup = (): OptionGroup => ({ id: '', name: '', count: 1, options: [{ name: '', description: '', mods: [], groups: [], rest: {} }], rest: {} })
