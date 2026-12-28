import { bestOf, recover, spentAmmo } from './ammo'
import { queueOf, setList } from './attunement'
import { itemOf } from './compute'
import { openProjects, workOn } from './projects'
import { endNotices } from './timed'
import type { Attuning, Character, Registry, TimeTask } from './types'

// What a character needs time for besides attuning and identifying: recovering ammunition, working on a project, or
// whatever the player says. It waits in the same list (attunement.ts) and happens once enough time has gone by. In a
// campaign with party time, the list is what the player asks the party for (online/timeAsks.ts).

export const AMMO_TASK = 'task-ammo'
const workTask = (project: string) => `task-work-${project}`
export const RECOVER_TIME = 60

/** Whether there's still something to do. */
export const stillOn = (c: Character, t: TimeTask) => (t.kind === 'ammo' ? spentAmmo(c).length > 0 : t.kind === 'work' ? openProjects(c).some((p) => p.id === t.project) : t.kind === 'cast' ? !!c.settings?.longCast : true)
/** What it's doing, in words. */
export const askText = (a: Attuning) => (a.task ? a.name : `${a.identify ? 'Identifying' : 'Attuning to'} ${a.name}`)
export const taskOf = (c: Character, uid: string) => queueOf(c).find((a) => a.uid === uid)
export const ammoTask = (c: Character) => taskOf(c, AMMO_TASK)
export const workOf = (c: Character, project: string) => taskOf(c, workTask(project))

/** Put it in the list, before the first thing that takes longer: nobody picks up their arrows after an hour of attuning. */
function add(c: Character, a: Attuning): Character {
  const list = queueOf(c).filter((x) => x.uid !== a.uid), at = list.findIndex((x) => x.need - x.done > a.need - a.done)
  return setList(c, at < 0 ? [...list, a] : [...list.slice(0, at), a, ...list.slice(at)])
}
const pieces = (c: Character) => spentAmmo(c).reduce((n, x) => n + x.qty, 0)
export const askAmmo = (c: Character, take?: number[]) => add(c, { uid: AMMO_TASK, name: 'Recovering ammunition', done: 0, need: RECOVER_TIME, task: { kind: 'ammo', ...(take ? { take, of: pieces(c) } : {}) } })
/** More hours for a project that already waits for some are added to those. */
export function askWork(c: Character, project: string, name: string, hours: number): Character {
  const had = workOf(c, project)
  return add(c, { uid: workTask(project), name: `Working on ${name || 'a project'}`, done: had?.done ?? 0, need: (had?.need ?? 0) + Math.round(hours * 3600), task: { kind: 'work', project } })
}
export const askOther = (c: Character, uid: string, name: string, seconds: number) => add(c, { uid, name, done: 0, need: seconds, task: { kind: 'other' } })

const work = (c: Character, project: string, seconds: number, reg: Registry) => workOn(c, [{ id: project, hours: seconds / 3600 }], reg)
/** The time for it has gone by. */
export function finish(c: Character, a: Attuning, reg: Registry): Character {
  const t = a.task!
  if (t.kind === 'work') return work(c, t.project, a.need, reg)
  if (t.kind === 'other') { endNotices.say.add(`Done: ${a.name}`); return c }
  // a spell that took long to cast: it's ready, and cast from Active spells (longCast.ts)
  if (t.kind === 'cast') { const l = c.settings?.longCast; if (l?.id !== a.uid) return c; endNotices.say.add(`Done: ${a.name}. It's ready to cast`); return { ...c, settings: { ...c.settings, longCast: { ...l, done: l.rounds } } } }
  // more may have been fired since it was picked
  const list = spentAmmo(c), take = t.take?.length === list.length && t.of === pieces(c) ? t.take : bestOf(c, reg), used = new Set(c.inventory.map((e) => e.uid))
  const fresh = () => { let n = 1; while (used.has(`ammo-${n}`)) n++; used.add(`ammo-${n}`); return `ammo-${n}` }
  const got = list.flatMap((x, i) => (take[i] ? [`${itemOf(reg, x)?.name ?? 'Ammunition'} ×${take[i]}`] : []))
  endNotices.say.add(got.length ? `Recovered: ${got.join(', ')}` : 'No ammunition could be recovered')
  return recover(c, take, fresh)
}
/** Stop. Work done so far counts. */
export function dropTask(c: Character, uid: string, reg: Registry): Character {
  const a = taskOf(c, uid), next = setList(c, queueOf(c).filter((x) => x.uid !== uid))
  // a spell's time that's let go: it's stopped where it was, and can be asked for again
  if (a?.task?.kind === 'cast') return next
  return a?.task?.kind === 'work' && a.done > 0 ? work(next, a.task.project, a.done, reg) : next
}
/** Seconds until all of it is done, one thing after the other. */
export const timeNeeded = (c: Character) => queueOf(c).reduce((n, a) => n + a.need - a.done, 0)
