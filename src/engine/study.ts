// Books that do something once they've been read for long enough (Manual of Bodily Health). Reading one is a project, so
// downtime and rests can go into it; it counts as light activity, which a Long Rest has room for.
import { dayOf } from './calendar'
import { nowOf } from './clock'
import { compute, itemOf } from './compute'
import { splitStack } from './odd'
import type { Character, InventoryEntry, ItemDef, Project, Registry } from './types'

/** Whether this character has read it. A book that's spent is spent for everyone. */
export const hasStudied = (c: Pick<Character, 'id'>, it: ItemDef | undefined, e: InventoryEntry) => !!it?.study && !!e.studied && (!!it.study.spent || e.studied === c.id)
export const studying = (c: Character, uid: string) => c.projects?.find((p) => p.kind === 'study' && !p.finished && p.book === uid)
/** Start reading it. */
export function study(c: Character, reg: Registry, uid: string, id: string): Character {
  const e = c.inventory.find((x) => x.uid === uid), it = e && itemOf(reg, e)
  if (!it?.study || hasStudied(c, it, e!) || studying(c, uid)) return c
  const p: Project = { id, name: `Study ${it.name}`, kind: 'study', hours: it.study.hours, done: 0, book: uid, study: it.study, log: [] }
  return { ...c, projects: [p, ...(c.projects ?? [])] }
}
/** Why it can't be read now, or ''. */
export function studyStop(c: Character, reg: Registry, p: Project): string {
  const e = c.inventory.find((x) => x.uid === p.book), it = e && itemOf(reg, e)
  if (!it) return "You don't have the book"
  return it.study?.attuned && !e!.attuned && compute(c, reg).attunement ? 'You have to be attuned to it' : ''
}
/** The hours that still count: where it has to be done within so many days, older ones don't. */
export function counted(c: Character, p: Project): Project {
  if (p.kind !== 'study' || !p.study?.within || p.finished || p.done >= p.hours - 1e-6) return p
  const from = nowOf(c) - p.study.within * dayOf(c), log = (p.log ?? []).filter((x) => x.at > from)
  return log.length === p.log?.length ? p : { ...p, log, done: log.reduce((n, x) => n + x.hours, 0) }
}

/** How far an ability score can go up (or down) by this much, as far as `limit`, and what that adds to its maximum. */
export function raiseBy(c: Character, reg: Registry, ability: string, by: number, limit: number): { by: number; max: number } {
  // the score itself, without what items and effects make of it for now
  const bare = compute({ ...c, inventory: [], activeEffects: [], conditions: [], exhaustion: 0 }, reg), now = bare.stat(`score.${ability}`), next = raised(now, by, limit)
  return { by: next - now, max: Math.max(0, next - bare.stat(`max.${ability}`)) }
}
const raised = (now: number, by: number, limit: number) => (by > 0 ? Math.max(now, Math.min(limit, now + by)) : Math.min(now, Math.max(limit, now + by)))
/** An ability score goes up (or down) for good, as far as `limit`. Shown with its calculation under the book's name. */
export function raise(c: Character, reg: Registry, ability: string, by: number, limit: number, note: string): Character {
  const adj = c.abilityAdjust ?? {}, set = adj.override?.[ability]
  if (set != null) return { ...c, abilityAdjust: { ...adj, override: { ...adj.override, [ability]: raised(set, by, limit) } } }
  const up = raiseBy(c, reg, ability, by, limit)
  if (!up.by) return c
  const add = (rec: NonNullable<Character['abilityAdjust']>['others'], amount: number) => ({ ...rec, [ability]: [...(rec?.[ability] ?? []), { amount, note }] })
  return { ...c, abilityAdjust: { ...adj, others: add(adj.others, up.by), ...(up.max ? { maxOthers: add(adj.maxOthers, up.max) } : {}) } }
}
/** Read to the end: the scores change, and the book remembers. `up` and `down`: the scores picked, for one that leaves that open. */
export function studied(c: Character, reg: Registry, p: Project, up?: string, down?: string, newUid = `${p.id}b`): Character {
  const s = p.study, e = c.inventory.find((x) => x.uid === p.book), name = p.name.replace(/^Study /, '')
  if (!s) return c
  let next = c
  for (const [a, n] of Object.entries(s.raises ?? {})) next = raise(next, reg, a, n, s.max ?? 20, name)
  if (s.choose && up) next = raise(next, reg, up, s.choose.raises, s.choose.max, name)
  if (s.choose && down) next = raise(next, reg, down, -s.choose.lowers, s.choose.min, name)
  if (!e) return next
  if (e.qty <= 1) return { ...next, inventory: next.inventory.map((x) => (x === e ? { ...x, studied: c.id } : x)) }
  const [one, rest] = splitStack(e, 1)
  return { ...next, inventory: next.inventory.flatMap((x) => (x === e ? [rest, { ...one, uid: newUid, studied: c.id }] : [x])) }
}
