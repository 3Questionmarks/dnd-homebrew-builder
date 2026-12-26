import { itemOf, requiresAttunement, sameName } from './compute'
import { settingsOf } from './settings'
import { endNotices, restLength } from './timed'
import type { Attuning, Character, ItemDef, Registry } from './types'

// Attuning to magic items. It takes a Short Rest's time in the book: what's being attuned to is a list with the
// character's own settings, as Hit Dice spent are, worked through in order as the clock moves (advanceClock), one item at a time.

/** Everything the character is attuned to, in inventory order. */
export const attunedTo = (c: Character, reg: Registry) => c.inventory.filter((e) => e.attuned && requiresAttunement(itemOf(reg, e)))
/** What it's attuning to, leaving out what it no longer has. */
export const attuningTo = (c: Character): Attuning[] => (c.settings?.attuning ?? []).filter((a) => c.inventory.some((e) => e.uid === a.uid && !e.attuned))
/** How long it takes to attune to an item, in seconds: the item's own time, the rule's, or a Short Rest. */
export function attuneTime(c: Character, reg: Registry, it?: ItemDef): number {
  const o = settingsOf(c, reg).options, h = it?.attuneHours ?? (typeof o.attuneHours === 'number' ? o.attuneHours : restLength('short', o))
  return Math.max(0, Math.round(h * 3600)) || 0
}
/** Why it can't attune to this (in place of `instead`), or ''. What it's attuning to already has its slot. */
export function attuneStop(c: Character, reg: Registry, slots: number, uid: string, instead?: string): string {
  const busy = new Set([...attunedTo(c, reg), ...attuningTo(c)].map((e) => e.uid))
  if (busy.has(uid)) return ''
  if (instead) busy.delete(instead)
  const e = c.inventory.find((x) => x.uid === uid), others = c.inventory.filter((x) => busy.has(x.uid))
  if (!e) return "You don't have it"
  const stacks = (x: typeof e) => itemOf(reg, x)?.stacks ?? settingsOf(c, reg).options.sameNameItems === true
  if (!stacks(e) && others.some((x) => !stacks(x) && sameName(reg, x) === sameName(reg, e))) return "You can't attune to two of the same item"
  return others.length >= slots ? `All ${slots} attunement slots are in use` : ''
}
const mark = (c: Character, uid: string, attuned: boolean): Character => ({ ...c, inventory: c.inventory.map((e) => (e.uid === uid ? { ...e, attuned: attuned || undefined } : e)) })
const setList = (c: Character, list: Attuning[]): Character => ({ ...c, settings: { ...c.settings, attuning: list.length ? list : undefined } })
/** End attunement, or stop attuning. */
export const endAttunement = (c: Character, uid: string): Character => setList(mark(c, uid, false), attuningTo(c).filter((a) => a.uid !== uid))
/** Attuned at once, whatever time it takes. */
export const attuneNow = (c: Character, uid: string): Character => mark(setList(c, attuningTo(c).filter((a) => a.uid !== uid)), uid, true)
/** Start attuning to this item, in place of `instead` where given. Null when it can't. */
export function attune(c0: Character, reg: Registry, slots: number, uid: string, instead?: string): Character | null {
  if (attuneStop(c0, reg, slots, uid, instead)) return null
  const c = instead ? endAttunement(c0, instead) : c0, e = c.inventory.find((x) => x.uid === uid)!, it = itemOf(reg, e), need = attuneTime(c, reg, it)
  if (!need) return attuneNow(c, uid)
  return e.attuned || attuningTo(c).some((a) => a.uid === uid) ? c : setList(c, [...attuningTo(c), { uid, name: it?.name ?? 'an item', done: 0, need }])
}
/** Attend to this one before the others. */
export const attuneFirst = (c: Character, uid: string): Character => { const l = attuningTo(c); return setList(c, [...l.filter((a) => a.uid === uid), ...l.filter((a) => a.uid !== uid)]) }
/** Time goes by: into the first, and what's left over into the next. */
export function tickAttuning(c: Character, seconds: number): Character {
  if (!c.settings?.attuning?.length || seconds <= 0) return c
  let left = seconds, next = c
  const list: Attuning[] = []
  for (const a of attuningTo(c)) {
    const by = Math.min(left, a.need - a.done)
    left -= by
    if (a.done + by < a.need) { list.push(by ? { ...a, done: a.done + by } : a); continue }
    next = mark(next, a.uid, true)
    endNotices.say.add(`You're now attuned to ${a.name}`)
  }
  return setList(next, list)
}
/** What was picked for a rest: started in that order, before what was waiting already. `slots` were checked when it was picked. */
export function attuneInRest(c: Character, uids: string[] | undefined, reg: Registry): Character {
  if (!uids?.length) return c
  const next = uids.reduce((x, u) => (x.inventory.some((e) => e.uid === u) ? attune(x, reg, Infinity, u) ?? x : x), c)
  return [...uids].reverse().reduce((x, u) => (attuningTo(x).some((a) => a.uid === u) ? attuneFirst(x, u) : x), next)
}
