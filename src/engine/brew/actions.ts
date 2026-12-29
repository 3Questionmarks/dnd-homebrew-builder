// The homebrew editor's actions: what using a feature does (its kind of action, uses, a roll, an attack, an effect it
// switches on, what it does to others), and the features a feat has besides its own, each as an action. Anything the
// form doesn't know is kept.
import type { AttackDef, Effect, Feature, TargetUse } from '../types'
import { givesOf, partsOf, type Gives } from './mods'

export type ActionKind = 'action' | 'bonus' | 'reaction' | 'other'

/** What using it does. */
export interface ActionParts {
  action?: ActionKind
  /** its own limited uses: a resource named for it, where it was among its effects */
  uses?: { name: string; max: string; reset?: string; at?: number }
  /** a Use button: rolls this, heals by it, spends a use of another feature's (`spends`) */
  roll?: string
  heal?: boolean
  label?: string
  spends?: string
  tempHp?: string
  /** an effect it switches on for you (rules.yaml effects id) */
  applies?: string
  /** actions it lets you take with it (Cunning Action) */
  takes: string[]
  /** an attack it adds to the list, or damage with a save */
  attack?: { def: AttackDef; at?: number }
  /** what it does to others, who are asked */
  target: TargetUse[]
  /** the target was written as one, not a list */
  oneTarget?: boolean
}

/** One of a feat's other features, as an action. */
export interface ActionForm extends ActionParts {
  name: string
  description: string
  short: string
  gives: Gives
  rest: Record<string, unknown>
}

export const emptyParts = (): ActionParts => ({ takes: [], target: [] })
export const emptyAction = (): ActionForm => ({ ...emptyParts(), action: 'action', name: '', description: '', short: '', gives: { mods: [], groups: [] }, rest: {} })

const ATTACK_KEYS = ['name', 'ability', 'toHit', 'proficient', 'damage', 'damageType', 'damageOnly', 'addAbilityToDamage', 'range', 'notes']
const TARGET_KEYS = ['label', 'applies', 'effect', 'condition', 'proficient', 'heal', 'temp', 'targets', 'self', 'concentration', 'rounds', 'die']
const USE_KEYS = ['roll', 'heal', 'resource', 'label']
/** the feature's keys an action is made of */
export const PART_KEYS = ['action', 'use', 'tempHp', 'applies', 'takes', 'target']

const str = (v: unknown) => (v === undefined ? undefined : String(v))
const num = (v: string) => (/^-?\d+$/.test(v.trim()) ? +v : v.trim())
const only = (o: object, keys: string[]) => Object.keys(o).every((k) => keys.includes(k))

/** Takes what using it does out of a feature: the parts, the effects left, and the keys it couldn't read (kept as they are). */
export function readParts(ft: Feature): { parts: ActionParts; effects: Effect[]; kept: Record<string, unknown> } {
  const p = emptyParts(), kept: Record<string, unknown> = {}
  if (['action', 'bonus', 'reaction', 'other'].includes(String(ft.action))) p.action = ft.action
  else if (ft.action !== undefined) kept.action = ft.action
  const u = ft.use as Record<string, unknown> | undefined
  if (u && typeof u === 'object' && only(u, USE_KEYS) && ['string', 'undefined'].includes(typeof u.roll) && ['boolean', 'undefined'].includes(typeof u.heal)) {
    p.roll = str(u.roll); p.heal = u.heal as boolean | undefined; p.label = str(u.label); p.spends = str(u.resource)
    if (p.roll === undefined) kept.useWithoutRoll = true
  } else if (u !== undefined) kept.use = u
  if (ft.tempHp !== undefined) p.tempHp = String(ft.tempHp)
  if (typeof ft.applies === 'string') p.applies = ft.applies
  if (Array.isArray(ft.takes) && ft.takes.every((x) => typeof x === 'string')) p.takes = [...ft.takes]
  else if (ft.takes !== undefined) kept.takes = ft.takes
  const t = ft.target === undefined ? [] : [ft.target].flat()
  if (t.every((x) => x && typeof x === 'object' && only(x, TARGET_KEYS))) { p.target = t.map((x) => ({ ...x })); p.oneTarget = !!ft.target && !Array.isArray(ft.target) }
  else kept.target = ft.target
  // its uses and its attack, each where it was
  const effects: Effect[] = []
  ;(ft.effects ?? []).forEach((e, at) => {
    const r = e.resource as Record<string, unknown> | undefined
    if (!p.uses && r && only(e, ['resource']) && only(r, ['name', 'max', 'reset']) && typeof r.name === 'string' && (typeof r.max === 'string' || typeof r.max === 'number')) p.uses = { name: r.name, max: String(r.max), ...(r.reset !== undefined ? { reset: String(r.reset) } : {}), at }
    else if (!p.attack && e.attack && only(e, ['attack']) && only(e.attack, ATTACK_KEYS)) p.attack = { def: { ...e.attack }, at }
    else effects.push(e)
  })
  return { parts: p, effects, kept }
}

/** The feature's keys and effects for these parts, with the other effects put back around them. */
export function writeParts(p: ActionParts, name: string, others: Effect[], kept: Record<string, unknown> = {}): { fields: Record<string, unknown>; effects: Effect[] } {
  const fields: Record<string, unknown> = {}
  if (p.action) fields.action = p.action
  else if (kept.action !== undefined) fields.action = kept.action
  if (p.roll?.trim() || kept.useWithoutRoll || p.spends) {
    fields.use = { ...(p.roll?.trim() ? { roll: p.roll.trim() } : {}), ...(p.heal ? { heal: true } : {}), ...(p.spends ? { resource: p.spends } : {}), ...(p.label?.trim() ? { label: p.label.trim() } : {}) }
  } else if (kept.use !== undefined) fields.use = kept.use
  if (p.tempHp?.trim()) fields.tempHp = num(p.tempHp)
  if (p.applies) fields.applies = p.applies
  if (p.takes.length) fields.takes = p.takes
  else if (kept.takes !== undefined) fields.takes = kept.takes
  const t = p.target.map((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined && v !== '' && v !== false).map(([k, v]) => [k, typeof v === 'string' && k !== 'label' ? num(v) : v])) as TargetUse)
  if (t.length) fields.target = t.length === 1 && p.oneTarget !== false ? t[0] : t
  else if (kept.target !== undefined) fields.target = kept.target
  const effects = [...others]
  const put = (e: Effect, at?: number) => effects.splice(at === undefined ? effects.length : Math.min(at, effects.length), 0, e)
  const placed = [p.uses && { at: p.uses.at, e: { resource: { name: p.uses.name.trim() || name, max: num(p.uses.max || '1'), ...(p.uses.reset ? { reset: p.uses.reset } : {}) } } as Effect },
    p.attack && { at: p.attack.at, e: { attack: clean(p.attack.def, name) } as Effect }].filter(Boolean) as { at?: number; e: Effect }[]
  for (const x of placed.sort((a, b) => (a.at ?? 1e9) - (b.at ?? 1e9))) put(x.e, x.at)
  return { fields, effects }
}

const clean = (a: AttackDef, name: string): AttackDef => {
  const out = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && v !== '')) as unknown as AttackDef
  if (!out.name) out.name = name
  if (typeof out.toHit === 'string') out.toHit = num(out.toHit)
  return out
}

const ACTION_KEYS = ['name', 'description', 'short', 'effects', 'choices', ...PART_KEYS]

/** A feature as an action. */
export function actionOf(ft: Feature): ActionForm {
  const { parts, effects, kept } = readParts(ft)
  return {
    ...parts, name: ft.name ?? '', description: ft.description ?? '', short: ft.short ?? '',
    gives: givesOf(effects, ft.choices ?? []),
    rest: { ...Object.fromEntries(Object.entries(ft).filter(([k]) => !ACTION_KEYS.includes(k))), ...(Object.keys(kept).length ? { __kept: kept } : {}) },
  }
}

/** The feature an action makes. */
export function featureOf(a: ActionForm): Feature {
  const { __kept, ...rest } = a.rest as { __kept?: Record<string, unknown> }
  const p = partsOf(a.gives), w = writeParts(a, a.name.trim(), p.effects, __kept)
  return {
    name: a.name.trim(), ...(a.description.trim() ? { description: a.description.trim() } : {}), ...(a.short.trim() ? { short: a.short.trim() } : {}),
    ...w.fields, ...(w.effects.length ? { effects: w.effects } : {}), ...(p.choices.length ? { choices: p.choices } : {}), ...rest,
  } as Feature
}
