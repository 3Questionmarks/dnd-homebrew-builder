import { useSyncExternalStore } from 'react'
import type { PartyEvent } from './online/campaigns'
import { alertSound } from './sound'

// Every pop-up notice, whatever it's about: what others in the party did, gifts just taken, and what the sheet changed
// by itself. ui/Notices.tsx draws them, and puts several about the same thing in one card.

/** 'party': bottom left on every page. 'sheet': top right, on a character's sheet. */
export type Tray = 'party' | 'sheet'
export interface Notice {
  id: string; tray: Tray
  /** gives it its icon, colour and name: a kind of news (online/party.ts), 'gift', 'on' or 'off' */ kind: string
  /** who it's about, when it's someone */ who?: string
  text: string; /** something to do about it */ act?: { name: string; title?: string; run: () => void }; /** shown large, such as a roll's total */ result?: string | number
  /** what it came from, for kinds that draw their own line */ event?: PartyEvent
  /** notices with the same one share a card; the kind unless given */ group: string
}
type New = Omit<Notice, 'id' | 'group'> & { id?: string; group?: string }

/** The kinds that are heard as well. The rest would go off all through a fight, or are the player's own doing. */
const HEARD = new Set(['gift', 'items', 'time', 'quest', 'dm', 'party'])
const MOST = 30, SHORTEST = 2500
let list: Notice[] = [], next = 0
const subs = new Set<() => void>(), set = (l: Notice[]) => { list = l; subs.forEach((f) => f()) }
/** When each one goes, and the trays being read, where nothing goes. */
const ends = new Map<string, number>(), timers = new Map<string, ReturnType<typeof setTimeout>>(), held = new Map<Tray, number>()

const wait = (id: string, ms: number) => { clearTimeout(timers.get(id)); ends.set(id, Date.now() + ms); timers.set(id, setTimeout(() => dismiss([id]), ms)) }

/** Newest first. */
export const useNotices = (tray: Tray) => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => list).filter((n) => n.tray === tray)
export const notices = () => list

/** Pop some up, newest first. They go by themselves after `ms`, but not while the player is reading them. */
export function notify(some: New[], ms = 8000) {
  const fresh = some.map((n): Notice => ({ ...n, id: n.id ?? `n${++next}`, group: n.group ?? n.kind })).filter((n) => !list.some((x) => x.id === n.id))
  if (!fresh.length) return
  if (fresh.some((n) => HEARD.has(n.kind))) alertSound('notice')
  // only the latest of its kind can still be acted on
  const all = [...fresh, ...list.map((n) => (n.act && fresh.some((x) => x.act && x.group === n.group) ? { ...n, act: undefined } : n))]
  for (const n of all.slice(MOST)) forget(n.id)
  set(all.slice(0, MOST))
  for (const n of fresh.slice(0, MOST)) if (held.has(n.tray)) ends.set(n.id, held.get(n.tray)! + ms); else wait(n.id, ms)
}
const forget = (id: string) => { clearTimeout(timers.get(id)); timers.delete(id); ends.delete(id) }
export function dismiss(ids: string[]) { ids.forEach(forget); if (list.some((n) => ids.includes(n.id))) set(list.filter((n) => !ids.includes(n.id))) }

/** The pointer or focus is on a tray, or has left it. */
export function hold(tray: Tray, on: boolean) {
  if (on === held.has(tray)) return
  const since = held.get(tray) ?? Date.now()
  if (on) held.set(tray, Date.now()); else held.delete(tray)
  for (const n of list) if (n.tray === tray) { if (on) clearTimeout(timers.get(n.id)); else wait(n.id, Math.max(SHORTEST, (ends.get(n.id) ?? 0) - since)) }
}

/** The cards to draw: each group once, where its newest notice is. */
export function grouped(ns: Notice[]) {
  const by = new Map<string, Notice[]>()
  for (const n of ns) by.set(n.group, [...(by.get(n.group) ?? []), n])
  return [...by.values()]
}
