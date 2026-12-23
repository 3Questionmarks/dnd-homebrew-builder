import type { InventoryEntry } from '../engine/types'
import type { Campaign } from './campaigns'

// The party's shared items and gold, the bases they're kept at, and the roles that say who may do what. The database
// decides (private.may and private.place); this is the same thing for the pages, so they only offer what will work.

export type Perm = 'gold' | 'items' | 'time' | 'quests' | 'roles'
export const PERMS: { id: Perm; name: string; what: string }[] = [
  { id: 'gold', name: 'Party gold', what: 'Take, move, spend and share out party gold' },
  { id: 'items', name: 'Party items', what: 'Take, move and remove party items' },
  { id: 'time', name: 'Party time', what: 'Move party time on and start party rests' },
  { id: 'quests', name: 'Party quests', what: 'Add and change party quests' },
  { id: 'roles', name: 'Handing out roles', what: 'Give and take away the other roles' },
]
/** Carried by a character, kept at a base, or neither: with nobody. */
export interface Place { carrier?: string | null; base?: string | null }
export interface PartyItem extends Place { id: string; /** the thing itself, then what's inside it */ items: InventoryEntry[]; by: string }
export interface Purse extends Place { coins: Record<string, number> }
export interface Base { id: string; name: string; reachable: boolean }
export interface Role { id: string; name: string; perms: Perm[]; holders: string[] }
export interface Stash { version: number; dm_only: Perm[]; items: PartyItem[]; purses: Purse[]; bases: Base[]; roles: Role[] }

export const NO_STASH: Stash = { version: 0, dm_only: [], items: [], purses: [], bases: [], roles: [] }
export const stashOf = (c: Campaign) => c.things ?? NO_STASH

/** Who may do something, besides the DM: everyone, nobody, or the characters holding a role for it. */
export function whoMay(s: Stash, perm: Perm): 'all' | 'dm' | string[] {
  if (s.dm_only.includes(perm)) return 'dm'
  const holders = [...new Set(s.roles.filter((r) => r.perms.includes(perm)).flatMap((r) => r.holders))]
  return holders.length ? holders : perm === 'roles' ? 'dm' : 'all'
}
export function may(c: Campaign, perm: Perm): boolean {
  if (c.is_dm) return true
  const who = whoMay(stashOf(c), perm)
  return who === 'all' || (who !== 'dm' && c.members.some((m) => m.mine && who.includes(m.character)))
}

export const samePlace = (a: Place, b: Place) => (a.carrier ?? null) === (b.carrier ?? null) && (a.base ?? null) === (b.base ?? null)
/** Places as a select's values. */
export const placeKey = (p: Place) => (p.carrier ? `c:${p.carrier}` : p.base ? `b:${p.base}` : '')
export const placeFrom = (k: string): Place => (k.startsWith('c:') ? { carrier: k.slice(2) } : k.startsWith('b:') ? { base: k.slice(2) } : {})
export function placeName(c: Campaign, p: Place): string {
  if (p.carrier) return c.members.find((m) => m.character === p.carrier)?.name ?? 'Someone'
  if (p.base) return stashOf(c).bases.find((b) => b.id === p.base)?.name ?? 'A base'
  return 'With nobody'
}
/** Whether someone else would have to agree to carry it (the database decides, in private.asks_first). One without the party screen's update doesn't ask, nor send coins. */
export const asksFirst = (c: Campaign, p: Place) => !c.is_dm && !!p.carrier && c.members.some((m) => m.coins !== undefined) && !c.members.some((m) => m.mine && m.character === p.carrier)
export const inReach = (c: Campaign, p: Place) => c.is_dm || !p.base || !!stashOf(c).bases.find((b) => b.id === p.base)?.reachable

export const addCoins = (list: Record<string, number>[]) => list.reduce<Record<string, number>>((sum, x) => { for (const [k, v] of Object.entries(x)) sum[k] = (sum[k] ?? 0) + v; return sum }, {})
export const coinsAt = (s: Stash, p: Place) => addCoins(s.purses.filter((x) => samePlace(x, p)).map((x) => x.coins))
/** An equal share of each coin, and what's left over. */
export function splitCoins(coins: Record<string, number>, n: number) {
  const each: Record<string, number> = {}, left: Record<string, number> = {}
  for (const [k, v] of Object.entries(coins)) { const x = Math.floor(v / n); if (x) each[k] = x; if (v - x * n) left[k] = v - x * n }
  return { each, left }
}
