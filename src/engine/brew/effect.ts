// The effect form's model: an effect of your own (a rules file with that one effect), read and written back.
import { stringify } from 'yaml'
import { slug } from '../compute'
import type { Effect, Lasting } from '../types'
import { effectIn } from '../effectDoc'
import { givesOf, partsOf, type Gives } from './mods'

export interface EffectForm {
  id?: string
  name: string
  icon?: string
  description: string
  duration?: number
  untilTurn?: boolean
  rest?: 'ends' | 'outlasts'
  lasts?: Lasting
  stacks: boolean
  ends: string[]
  conditions: string[]
  gives: Gives
  book?: string
  /** what the form doesn't show, kept as it was */
  rest2: Record<string, unknown>
}
const KEYS = ['id', 'name', 'icon', 'description', 'duration', 'lasts', 'untilTurn', 'rest', 'stacks', 'ends', 'conditions', 'effects']

export const emptyEffect = (): EffectForm => ({ name: '', description: '', stacks: false, ends: [], conditions: [], gives: { mods: [], groups: [] }, rest2: {} })

export { effectIn }

export function effectForm(d: Record<string, unknown>): EffectForm {
  const e = effectIn(d)!
  return {
    // the id stays when it's renamed, as what puts it on names it by that
    ...(e.id ? { id: e.id } : {}), name: e.name, ...(e.icon ? { icon: e.icon } : {}), description: String(e.description ?? ''),
    ...(e.duration ? { duration: e.duration } : {}), ...(e.untilTurn ? { untilTurn: true } : {}), ...(e.lasts ? { lasts: e.lasts } : {}), ...(e.rest ? { rest: e.rest } : {}),
    stacks: !!e.stacks, ends: [...(e.ends ?? [])], conditions: [...(e.conditions ?? [])], gives: givesOf((e.effects ?? []) as Effect[], []),
    ...(d.book ? { book: String(d.book) } : {}),
    rest2: Object.fromEntries(Object.entries(e).filter(([k]) => !KEYS.includes(k))),
  }
}

/** The rules document the form makes. */
export function effectDoc(f: EffectForm): Record<string, unknown> {
  const fx = partsOf(f.gives).effects
  const e = {
    id: f.id || slug(f.name.trim()), name: f.name.trim(), group: 'General', ...(f.icon ? { icon: f.icon } : {}), ...(f.description.trim() ? { description: f.description.trim() } : {}),
    ...(f.untilTurn ? { untilTurn: true } : f.duration ? { duration: f.duration } : f.lasts ? { lasts: f.lasts } : {}), ...(f.rest ? { rest: f.rest } : {}), ...(f.stacks ? { stacks: true } : {}),
    ...(f.ends.length ? { ends: f.ends } : {}), ...(f.conditions.length ? { conditions: f.conditions } : {}), ...(fx.length ? { effects: fx } : {}), ...f.rest2,
  }
  return { kind: 'rules', ...(f.book ? { book: f.book } : {}), effects: [e] }
}

export const effectFile = (f: EffectForm) => stringify(effectDoc(f), { lineWidth: 0 })
