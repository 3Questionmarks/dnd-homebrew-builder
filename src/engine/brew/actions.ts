// The homebrew editor's actions: what using a feature does (its kind of action, uses, a roll, an attack, an effect it
// switches on, what it does to others), and the features a feat has besides its own, each as an action. Anything the
// form doesn't know is kept.
import type { AttackDef, Effect, Feature, Lasting, ReactionOn, TargetUse } from '../types'
import { REACTION_ONS } from '../triggers'
import { givesOf, partsOf, type Gives } from './mods'

export type ActionKind = 'action' | 'bonus' | 'reaction' | 'other'

/** What using it does. */
export interface ActionParts {
  action?: ActionKind
  /** it adds to another feature's action instead: what it does happens when that one is used (Tactical Shift with Second Wind) */
  with?: string
  /** a Reaction offered when this happens, to damage of these types or magic */
  trigger?: { on: ReactionOn | 'drop-to-0'; types?: string[]; magic?: 'magical' | 'nonmagical'; setHp?: number }
  /** what it does to the damage, for one offered when you take damage: offered in the damage menu before it's taken */
  less?: { halve?: boolean; reduce?: string; at?: number }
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
  /** offered in the attack menu instead: before rolling, after a hit or after a miss, adding dice to the damage or the attack roll */
  rider?: { when: 'before' | 'hit' | 'miss'; add?: string; type?: string; to?: 'damage' | 'attack'; oncePerTurn?: boolean; weapons?: string[]; at?: number }
  /** its own effect, which using it switches on: how long it lasts, and its modifiers */
  own?: { name?: string; duration?: number; rest?: 'ends' | 'outlasts'; untilTurn?: boolean; lasts?: Lasting; gives: Gives; kept: Record<string, unknown> }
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

const ATTACK_KEYS = ['magical', 'name', 'ability', 'toHit', 'proficient', 'damage', 'damageType', 'damageOnly', 'addAbilityToDamage', 'range', 'notes', 'natural', 'kind', 'save', 'onHit', 'onMiss', 'onFail', 'onSave', 'conditions', 'longRange', 'area', 'martialArts', 'more', 'after']
const RIDER_KEYS = ['name', 'when', 'add', 'type', 'to', 'resource', 'oncePerTurn', 'weapons', 'takes']
const OWN_KEYS = ['name', 'duration', 'rest', 'untilTurn', 'lasts', 'effects']
const SAVE_NOTE = /^DC \{8 \+ prof \+ (\w+)\} (\w+) saving throw(?:, (.*))?$/
const TARGET_KEYS = ['label', 'applies', 'effect', 'condition', 'proficient', 'heal', 'temp', 'targets', 'self', 'concentration', 'rounds', 'die']
const USE_KEYS = ['roll', 'heal', 'resource', 'label']
/** the feature's keys an action is made of */
export const PART_KEYS = ['action', 'use', 'tempHp', 'applies', 'takes', 'target', 'effect', 'trigger']

const str = (v: unknown) => (v === undefined ? undefined : String(v))
const num = (v: string) => (/^-?\d+$/.test(v.trim()) ? +v : v.trim())
const only = (o: object, keys: string[]) => Object.keys(o).every((k) => keys.includes(k))

/** Takes what using it does out of a feature: the parts, the effects left, and the keys it couldn't read (kept as they are). */
export function readParts(ft: Feature): { parts: ActionParts; effects: Effect[]; kept: Record<string, unknown> } {
  const p = emptyParts(), kept: Record<string, unknown> = {}
  if (['action', 'bonus', 'reaction', 'other'].includes(String(ft.action))) p.action = ft.action
  else if (ft.action !== undefined) kept.action = ft.action
  const tr = ft.trigger as Record<string, unknown> | undefined
  if (tr && tr.on === 'use' && typeof tr.of === 'string' && only(tr, ['on', 'of'])) p.with = tr.of
  else if (tr && REACTION_ONS.some(([k]) => k === tr.on) && only(tr, ['on', 'types', 'magic', 'setHp'])) p.trigger = structuredClone(tr) as ActionParts['trigger']
  else if (tr !== undefined) kept.trigger = tr
  const u = ft.use as Record<string, unknown> | undefined
  if (u && typeof u === 'object' && only(u, USE_KEYS) && ['string', 'undefined'].includes(typeof u.roll) && ['boolean', 'undefined'].includes(typeof u.heal)) {
    p.roll = str(u.roll); p.heal = u.heal as boolean | undefined; p.label = str(u.label); p.spends = str(u.resource)
    if (p.roll === undefined) kept.useWithoutRoll = true
  } else if (u !== undefined) kept.use = u
  if (ft.tempHp !== undefined) p.tempHp = String(ft.tempHp)
  if (ft.effect && typeof ft.effect === 'object' && only(ft.effect, OWN_KEYS)) {
    const { effects: fx, name: n, duration, rest, untilTurn, lasts } = ft.effect
    p.own = { ...(n ? { name: n } : {}), ...(duration !== undefined ? { duration } : {}), ...(lasts ? { lasts } : {}), ...(rest ? { rest } : {}), ...(untilTurn ? { untilTurn } : {}), gives: givesOf(fx ?? [], []), kept: {} }
  } else if (ft.effect !== undefined) kept.effect = ft.effect
  if (typeof ft.applies === 'string' && !p.own) p.applies = ft.applies
  else if (typeof ft.applies === 'string' && !ft.applies.startsWith('own_')) kept.applies = ft.applies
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
    else if (!p.attack && e.attack && only(e, ['attack']) && only(e.attack, ATTACK_KEYS)) p.attack = { def: modern({ ...e.attack, ...(e.attack.name === ft.name ? { name: '' } : {}) }), at }
    else if (!p.less && p.trigger?.on === 'damaged' && e.lessDamage && only(e, ['lessDamage']) && e.lessDamage.reaction && only(e.lessDamage, ['name', 'halve', 'reduce', 'reaction', 'types', 'magic', 'resource'])
      && (!e.lessDamage.name || e.lessDamage.name === ft.name) && JSON.stringify(e.lessDamage.types ?? []) === JSON.stringify(p.trigger.types ?? []) && e.lessDamage.magic === p.trigger.magic
      && (!e.lessDamage.resource || e.lessDamage.resource === p.uses?.name || e.lessDamage.resource === p.spends))
      p.less = { ...(e.lessDamage.halve ? { halve: true } : {}), ...(e.lessDamage.reduce !== undefined ? { reduce: String(e.lessDamage.reduce) } : {}), at }
    else if (!p.rider && e.rider && only(e, ['rider']) && only(e.rider, RIDER_KEYS) && (!e.rider.name || e.rider.name === ft.name) && (!e.rider.resource || e.rider.resource === p.uses?.name || e.rider.resource === p.spends)) {
      const { when, add, type, to, oncePerTurn, weapons, takes } = e.rider
      if (takes && !p.action) p.action = takes
      p.rider = { when, ...(add !== undefined ? { add } : {}), ...(type ? { type } : {}), ...(to ? { to } : {}), ...(oncePerTurn ? { oncePerTurn } : {}), ...(weapons ? { weapons: [...weapons] } : {}), at }
    }
    else effects.push(e)
  })
  return { parts: p, effects, kept }
}

/** The feature's keys and effects for these parts, with the other effects put back around them. */
export function writeParts(p: ActionParts, name: string, others: Effect[], kept: Record<string, unknown> = {}): { fields: Record<string, unknown>; effects: Effect[] } {
  const fields: Record<string, unknown> = {}
  // used only from the attack menu, what it takes is the rider's: it isn't an action on its own
  const onlyRider = !!p.rider && p.action !== 'other' && p.roll === undefined && p.tempHp === undefined && !p.applies && !p.own && !p.takes.length && !p.attack && !p.target.length
  if (p.action && !onlyRider) fields.action = p.action
  else if (kept.action !== undefined) fields.action = kept.action
  if (p.with !== undefined) fields.trigger = { on: 'use', of: p.with }
  else if (p.trigger) fields.trigger = { on: p.trigger.on, ...(p.trigger.types?.length ? { types: p.trigger.types } : {}), ...(p.trigger.magic ? { magic: p.trigger.magic } : {}), ...(p.trigger.setHp !== undefined ? { setHp: p.trigger.setHp } : {}) }
  else if (kept.trigger !== undefined) fields.trigger = kept.trigger
  if (p.roll?.trim() || kept.useWithoutRoll || p.spends) {
    fields.use = { ...(p.roll?.trim() ? { roll: p.roll.trim() } : {}), ...(p.heal ? { heal: true } : {}), ...(p.spends ? { resource: p.spends } : {}), ...(p.label?.trim() ? { label: p.label.trim() } : {}) }
  } else if (kept.use !== undefined) fields.use = kept.use
  if (p.tempHp?.trim()) fields.tempHp = num(p.tempHp)
  if (p.own) {
    const fx = partsOf(p.own.gives).effects
    fields.effect = { ...(p.own.name?.trim() ? { name: p.own.name.trim() } : {}), ...(p.own.duration ? { duration: p.own.duration } : p.own.lasts ? { lasts: p.own.lasts } : {}), ...(p.own.rest ? { rest: p.own.rest } : {}), ...(p.own.untilTurn ? { untilTurn: true } : {}), ...(fx.length ? { effects: fx } : {}) }
  } else if (kept.effect !== undefined) fields.effect = kept.effect
  if (p.applies && !p.own) fields.applies = p.applies
  else if (kept.applies !== undefined) fields.applies = kept.applies
  if (p.takes.length) fields.takes = p.takes
  else if (kept.takes !== undefined) fields.takes = kept.takes
  const t = p.target.map((x) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined && v !== '' && v !== false).map(([k, v]) => [k, typeof v === 'string' && k !== 'label' ? num(v) : v])) as TargetUse)
  if (t.length) fields.target = t.length === 1 && p.oneTarget !== false ? t[0] : t
  else if (kept.target !== undefined) fields.target = kept.target
  const effects = [...others]
  const put = (e: Effect, at?: number) => effects.splice(at === undefined ? effects.length : Math.min(at, effects.length), 0, e)
  const placed = [p.uses && { at: p.uses.at, e: { resource: { name: p.uses.name.trim() || name, max: num(p.uses.max || '1'), ...(p.uses.reset ? { reset: p.uses.reset } : {}) } } as Effect },
    p.attack && { at: p.attack.at, e: { attack: clean(p.attack.def, name) } as Effect },
    p.less && p.trigger?.on === 'damaged' && { at: p.less.at, e: { lessDamage: { name, ...(p.less.halve ? { halve: true } : {}), ...(p.less.reduce?.trim() ? { reduce: num(p.less.reduce) } : {}), reaction: true,
      ...(p.trigger.types?.length ? { types: [...p.trigger.types] } : {}), ...(p.trigger.magic ? { magic: p.trigger.magic } : {}), ...(p.uses ? { resource: p.uses.name.trim() || name } : p.spends ? { resource: p.spends } : {}) } } as Effect },
    p.rider && { at: p.rider.at, e: { rider: { name, when: p.rider.when, ...(p.rider.add?.trim() ? { add: p.rider.add.trim() } : {}), ...(p.rider.type && p.rider.to !== 'attack' ? { type: p.rider.type } : {}), ...(p.rider.to ? { to: p.rider.to } : {}),
      ...(p.uses ? { resource: p.uses.name.trim() || name } : p.spends ? { resource: p.spends } : {}), ...(p.rider.oncePerTurn ? { oncePerTurn: true } : {}), ...(p.rider.weapons?.length ? { weapons: p.rider.weapons } : {}), ...(p.action && onlyRider ? { takes: p.action } : {}) } } as Effect }].filter(Boolean) as { at?: number; e: Effect }[]
  for (const x of placed.sort((a, b) => (a.at ?? 1e9) - (b.at ?? 1e9))) put(x.e, x.at)
  return { fields, effects }
}

/** the old way of writing a save, as notes, made into `save` */
const ABILITY_NAMES: Record<string, string> = { Strength: 'str', Dexterity: 'dex', Constitution: 'con', Intelligence: 'int', Wisdom: 'wis', Charisma: 'cha' }
function modern(a: AttackDef): AttackDef {
  const m = a.damageOnly && a.notes?.match(SAVE_NOTE), ab = m && ABILITY_NAMES[m[2]]
  if (!m || !ab) return a
  const { damageOnly: _d, notes: _n, ...rest } = a, half = /^half damage on a success$/.test(m[3] ?? '')
  return { ...rest, save: { ability: ab, dc: `8 + prof + ${m[1]}`, ...(half ? { half: true } : {}) }, ...(m[3] && !half ? { notes: m[3] } : {}) }
}

const clean = (a: AttackDef, name: string): AttackDef => {
  const out = Object.fromEntries(Object.entries(a).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length))) as unknown as AttackDef
  if (!out.name && name) out.name = name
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
