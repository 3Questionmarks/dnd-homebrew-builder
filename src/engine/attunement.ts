import { finish, stillOn } from './busy'
import { canAttune, itemOf, requiresAttunement, sameName } from './compute'
import { settingsOf } from './settings'
import { endNotices, restLength } from './timed'
import type { Attuning, Character, InventoryEntry, ItemDef, Registry } from './types'
import { identified, type RealItem } from './unidentified'

// Attuning to magic items. It takes a Short Rest's time in the book: what's being attuned to is a list with the
// character's own settings, as Hit Dice spent are, worked through in order as the clock moves (advanceClock), one item at a time.
// Studying an unidentified item to find out what it is takes the same kind of time, so it waits its turn in the same list,
// and so does everything else a character needs time for (busy.ts).

/** Everything the character is attuned to, in inventory order. */
export const attunedTo = (c: Character, reg: Registry) => c.inventory.filter((e) => e.attuned && canAttune(itemOf(reg, e)))
/** Everything it gives its time to, in order, leaving out what it no longer has or needs to. */
export const queueOf = (c: Character): Attuning[] => (c.settings?.attuning ?? []).filter((a) => (a.task ? stillOn(c, a.task) : c.inventory.some((e) => e.uid === a.uid && (a.identify ? e.unid && !e.unid.done : !e.attuned))))
/** Just the items: attuning and identifying. */
export const busyWith = (c: Character): Attuning[] => queueOf(c).filter((a) => !a.task)
/** What it's attuning to: each has its slot already. */
export const attuningTo = (c: Character): Attuning[] => busyWith(c).filter((a) => !a.identify)
/** Whether the rules have unidentified items. Off, one there already is can be identified straight away. */
export const mysteries = (c: Character, reg: Registry) => settingsOf(c, reg).options.unidentified !== false
/** Whether to offer attuning to it: what needs it, and what nobody has identified, in case it does. */
export const offersAttunement = (c: Character, reg: Registry, e: InventoryEntry) => requiresAttunement(itemOf(reg, e)) || (!!e.unid && (!!e.attuned || (!e.unid.done && mysteries(c, reg))))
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
  if (!e.unid && !stacks(e) && others.some((x) => !x.unid && !stacks(x) && sameName(reg, x) === sameName(reg, e))) return "You can't attune to two of the same item"
  return others.length >= slots ? `All ${slots} attunement slots are in use` : ''
}
const change = (c: Character, uid: string, fn: (e: InventoryEntry) => InventoryEntry): Character => ({ ...c, inventory: c.inventory.map((e) => (e.uid === uid ? fn(e) : e)) })
/** It's known, or can be, what this is: the DM says so (online/identify.ts), or it's picked on the sheet. */
const known = (e: InventoryEntry): InventoryEntry => (e.unid ? { ...e, unid: { ...e.unid, done: true } } : e)
// attuning to something tells you what it is
const mark = (c: Character, uid: string, attuned: boolean): Character => change(c, uid, (e) => ({ ...(attuned ? known(e) : e), attuned: attuned || undefined }))
export const setList = (c: Character, list: Attuning[]): Character => ({ ...c, settings: { ...c.settings, attuning: list.length ? list : undefined } })
/** End attunement, or stop attuning. */
export const endAttunement = (c: Character, uid: string): Character => setList(mark(c, uid, false), queueOf(c).filter((a) => a.uid !== uid))
/** Attuned at once, whatever time it takes. */
export const attuneNow = (c: Character, uid: string): Character => mark(setList(c, queueOf(c).filter((a) => a.uid !== uid)), uid, true)
/** Start attuning to this item, in place of `instead` where given. Null when it can't. */
export function attune(c0: Character, reg: Registry, slots: number, uid: string, instead?: string): Character | null {
  if (attuneStop(c0, reg, slots, uid, instead)) return null
  const c = instead ? endAttunement(c0, instead) : c0, e = c.inventory.find((x) => x.uid === uid)!, it = itemOf(reg, e), need = attuneTime(c, reg, it)
  if (!need) return attuneNow(c, uid)
  return e.attuned || attuningTo(c).some((a) => a.uid === uid) ? c : setList(c, [...queueOf(c).filter((a) => a.uid !== uid), { uid, name: it?.name ?? 'an item', done: 0, need }])
}
/** How long it takes to find out what an unidentified item is, in seconds: a Short Rest. */
export const identifyTime = (c: Character, reg: Registry) => Math.max(0, Math.round(restLength('short', settingsOf(c, reg).options) * 3600)) || 0
/** Start studying an unidentified item. */
export function identify(c: Character, reg: Registry, uid: string): Character {
  const e = c.inventory.find((x) => x.uid === uid), need = identifyTime(c, reg)
  if (!e?.unid || e.unid.done || queueOf(c).some((a) => a.uid === uid)) return c
  return need ? setList(c, [...queueOf(c), { uid, name: itemOf(reg, e)?.name ?? 'an item', done: 0, need, identify: true }]) : identifyNow(c, uid)
}
/** Found out at once, by a spell or because the DM says so. */
export const identifyNow = (c: Character, uid: string): Character => setList(change(c, uid, known), queueOf(c).filter((a) => a.uid !== uid || !a.identify))
export const stopIdentifying = (c: Character, uid: string): Character => setList(c, queueOf(c).filter((a) => a.uid !== uid || !a.identify))
/** It turns out to be this. */
export function becomes(c: Character, reg: Registry, uid: string, real: RealItem): Character {
  return stopIdentifying(change(c, uid, (e) => { const next = identified(e, real); return next.attuned && !requiresAttunement(itemOf(reg, next)) ? { ...next, attuned: undefined } : next }), uid)
}
/** Attend to this one before the others. */
export const attuneFirst = (c: Character, uid: string): Character => { const l = queueOf(c); return setList(c, [...l.filter((a) => a.uid === uid), ...l.filter((a) => a.uid !== uid)]) }
/** Time goes by: into the first, and what's left over into the next. */
export function tickAttuning(c: Character, seconds: number, reg?: Registry): Character {
  if (!c.settings?.attuning?.length || seconds <= 0) return c
  let left = seconds, next = c
  const list: Attuning[] = []
  for (const a of queueOf(c)) {
    if (a.task && !reg) { list.push(a); continue } // what comes of it can't be worked out without the content
    const by = Math.min(left, a.need - a.done)
    left -= by
    if (a.done + by < a.need) { list.push(by ? { ...a, done: a.done + by } : a); continue }
    if (a.task) { next = finish(next, a, reg!); continue }
    if (a.identify) { next = change(next, a.uid, known); endNotices.say.add(`You've finished studying ${a.name}`); continue }
    next = mark(next, a.uid, true)
    endNotices.say.add(`You're now attuned to ${a.name}`)
  }
  return setList(next, list)
}
/** Identifying goes with attuning in a rest's plan, told apart by this in front of the item. */
export const IDENTIFY = 'identify:'
export const pickOf = (a: Attuning) => (a.identify ? IDENTIFY + a.uid : a.uid)
/** What was picked for a rest: started in that order, before what was waiting already. `slots` were checked when it was picked. */
export function attuneInRest(c: Character, uids: string[] | undefined, reg: Registry): Character {
  if (!uids?.length) return c
  const of = (p: string) => (p.startsWith(IDENTIFY) ? p.slice(IDENTIFY.length) : p)
  const next = uids.reduce((x, p) => { const u = of(p); return !x.inventory.some((e) => e.uid === u) ? x : u === p ? attune(x, reg, Infinity, u) ?? x : identify(x, reg, u) }, c)
  return [...uids].reverse().map(of).reduce((x, u) => (queueOf(x).some((a) => a.uid === u) ? attuneFirst(x, u) : x), next)
}
