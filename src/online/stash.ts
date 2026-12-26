import type { InventoryEntry } from '../engine/types'
import type { RealItem } from '../engine/unidentified'
import type { Campaign } from './campaigns'

// The party's shared items and gold, the bases they're kept at, and the roles that say who may do what. The database
// decides (private.may and private.place); this is the same thing for the pages, so they only offer what will work.

export type Perm = 'gold_add' | 'gold_take' | 'gold_manage' | 'items_add' | 'items_take' | 'items_move' | 'items_remove' | 'custom_add' | 'custom_edit' | 'food' | 'storage'
  | 'time_pass' | 'time_set' | 'rest_start' | 'downtime_start' | 'split' | 'turns_start' | 'fights_run' | 'quests_add' | 'quests_complete' | 'quests_edit' | 'rewards' | 'casts' | 'homebrew' | 'roles'
  | 'music_play' | 'music_skip' | 'music_queue' | 'music_pick' | 'music_edit'
export const PERM_GROUPS: { name: string; perms: { id: Perm; name: string; what: string }[] }[] = [
  { name: 'Gold', perms: [
    { id: 'gold_add', name: 'Add', what: "Put their own or found gold in the party's" },
    { id: 'gold_take', name: 'Take', what: 'Move party gold to themselves, or to another player who accepts it' },
    { id: 'gold_manage', name: 'Manage', what: 'Share out and spend party gold, and move it between carriers and storage' }] },
  { name: 'Items', perms: [
    { id: 'items_add', name: 'Add', what: 'Add items to the party inventory' },
    { id: 'custom_add', name: 'Add custom items', what: 'Add made-up items to the party inventory' },
    { id: 'custom_edit', name: 'Edit custom items', what: 'Change made-up items already in the party inventory' },
    { id: 'items_take', name: 'Take', what: 'Take party items into their own inventory' },
    { id: 'items_move', name: 'Move', what: "Change who carries an item or where it's kept" },
    { id: 'food', name: 'Eat party food', what: "Eat the party's food in rests and downtime" },
    { id: 'items_remove', name: 'Remove', what: 'Mark items as used up, sold or lost' },
    { id: 'storage', name: 'Manage storage', what: 'Add, change and remove storage, and say what is within reach' }] },
  { name: 'Time', perms: [
    { id: 'time_pass', name: 'Pass', what: 'Move party time forward' },
    { id: 'time_set', name: 'Set', what: 'Put the party clock right' },
    { id: 'rest_start', name: 'Start rests', what: 'Start a party rest' },
    { id: 'downtime_start', name: 'Start downtime', what: 'Start days of downtime for the party' },
    { id: 'split', name: 'Split off', what: 'Leave the main party for a while, alone or with others who agree' }] },
  { name: 'Combat', perms: [
    { id: 'turns_start', name: 'Start turn-based mode', what: 'Start it for the main party. Anyone can join once it has started' },
    { id: 'fights_run', name: 'Run the tracker', what: "Use the initiative tracker, and end other creatures' turns" }] },
  { name: 'Quests', perms: [
    { id: 'quests_add', name: 'Add', what: 'Add party quests, and change the ones they added' },
    { id: 'quests_complete', name: 'Complete', what: 'Tick off objectives, and complete, fail or reopen party quests' },
    { id: 'quests_edit', name: 'Edit', what: 'Change or remove any party quest' },
    { id: 'rewards', name: 'Hand out rewards', what: 'Set shares, pick items, and hand rewards out' }] },
  { name: 'Music', perms: [
    { id: 'music_play', name: 'Play and pause', what: 'Pause the music for everyone, and move to another point in the song' },
    { id: 'music_skip', name: 'Skip', what: 'Go to the next or previous song' },
    { id: 'music_queue', name: 'Manage the queue', what: 'See the playlists, and add, move and remove songs in the queue' },
    { id: 'music_pick', name: 'Choose what plays', what: 'See the playlists and play any of them, stop the music, shuffle and repeat' },
    { id: 'music_edit', name: 'Edit playlists', what: 'Add, change and delete playlists, and upload songs' }] },
  { name: 'Other', perms: [
    { id: 'casts', name: 'Cast on others', what: 'Offer effects and healing to other characters' },
    { id: 'homebrew', name: 'Send in homebrew', what: 'Send homebrew to the DM for approval' },
    { id: 'roles', name: 'Hand out roles', what: 'Give and take away the other roles' }] },
]
/** Carried by a character, kept in storage (`base`), or neither: with nobody. */
export interface Place { carrier?: string | null; base?: string | null }
export interface PartyItem extends Place { id: string; /** the thing itself, then what's inside it */ items: InventoryEntry[]; by: string }
export interface Purse extends Place { coins: Record<string, number> }
export type StorageKind = 'place' | 'vehicle' | 'mount' | 'magic' | 'container' | 'other'
export interface StorageData {
  kind: StorageKind; /** the player's own name for the kind, with `other` */ label?: string
  /** in lb. Over it is refused with `block`, and otherwise only warned about */ limit?: number; block?: boolean
  /** there: only while it's marked within reach. with: goes where the main party goes */ reach: 'there' | 'with' | 'anywhere'
  text?: string
  pic?: Picture
  sheet?: StorageSheet
}
/** `file`: where it's kept online, in full */
export interface Picture { img: string; file: string }
/** A vehicle or animal's statistics, or what there is to know about a place. */
export interface StorageSheet {
  type: 'creature' | 'location'; /** such as Large beast, or a tavern */ what?: string
  ac?: number; hp?: number; max?: number; speed?: string; abilities?: Record<string, number>
  html?: string; /** pictures in the text: id → where it's kept */ pictures?: Record<string, string>
  /** who is there: an online id for the party's own characters */ who?: { id: string; name: string; character?: string; note?: string }[]
}
export interface Base { id: string; name: string; reachable: boolean; /** missing until the database has storage */ data?: StorageData }
/** What the DM has prepared to give out. Players only get the lists that are shown. */
export interface LootList { id: string; name: string; /** each thing, then what's inside it */ items: InventoryEntry[][]; coins: Record<string, number>; shown: boolean }
export interface Role { id: string; name: string; perms: Perm[]; holders: string[]; /** the one every character always has */ everyone?: boolean; /** null for none, and missing until the database has them */ icon?: RoleIcon | null }
/** One of the app's icons by name, or a picture. */
export type RoleIcon = { icon: string } | Picture
export interface Stash { version: number; items: PartyItem[]; purses: Purse[]; bases: Base[]; roles: Role[]; /** missing until the database has loot */ loot?: LootList[]
  /** the DM only: what unidentified items really are, by their `unid.id`. Missing until the database has them */ unidentified?: Record<string, { item: RealItem; name: string }> }

export const NO_STASH: Stash = { version: 0, items: [], purses: [], bases: [], roles: [] }
export const stashOf = (c: Campaign) => c.things ?? NO_STASH

/** Whether this player may do something: the DM always, and otherwise by what Everyone and their characters' roles allow. */
export const may = (c: Campaign, perm: Perm): boolean =>
  c.is_dm || stashOf(c).roles.some((r) => r.perms.includes(perm) && (r.everyone || r.holders.some((h) => isMine(c, h)))) || (c.members.some((m) => m.mine && !m.group) && holdersAway(c, perm))
/** Whether everyone who holds a role for this has split off. The whole main party may do it meanwhile, except handing out roles. */
const holdersAway = (c: Campaign, perm: Perm) => {
  const held = perm === 'roles' ? [] : c.members.filter((m) => stashOf(c).roles.some((r) => r.perms.includes(perm) && r.holders.includes(m.character)))
  return held.length > 0 && held.every((m) => m.group)
}
/** Whether this player may move a group's clock or start its rests. Roles only matter in the main party (null). */
export const mayTime = (c: Campaign, group: string | null, perm: 'time_pass' | 'time_set' | 'rest_start' | 'downtime_start') =>
  c.is_dm || (c.members.some((m) => m.mine && (m.group ?? null) === group) && (!!group || may(c, perm)))
/** Whether what this character carries for the party is this player's to use: it's theirs, or split off with theirs. */
export const isOurs = (c: Campaign, character?: string | null) => { const g = c.members.find((m) => m.character === character)?.group; return !!g && c.members.some((m) => m.mine && m.group === g) }
/** The group a character is in, when none of the player's characters are with it. The DM is with nobody. */
export function elsewhere(c: Campaign, character?: string | null): string | undefined {
  const m = c.members.find((x) => x.character === character), mine = c.members.filter((x) => x.mine)
  if (!m || !mine.length || mine.some((x) => (x.group ?? null) === (m.group ?? null))) return
  return c.time?.groups?.find((g) => g.id === m.group)?.name ?? 'the main party'
}
/** Whose character it is. What one carries for the party can always be taken back or put down, whatever the roles say. */
export const isMine = (c: Campaign, character?: string | null) => !!character && c.members.some((m) => m.mine && m.character === character)
/** Who may do something, in words. */
export function whoMay(c: Campaign, perm: Perm): string {
  const rs = stashOf(c).roles.filter((r) => r.perms.includes(perm)), dm = c.is_dm ? 'you' : c.dm
  if (rs.some((r) => r.everyone)) return 'everyone'
  const names = c.members.filter((m) => rs.some((r) => r.holders.includes(m.character))).map((m) => m.name)
  if (holdersAway(c, perm)) return `the main party, while ${names.join(' and ')} ${names.length > 1 ? 'are' : 'is'} split off`
  return names.length ? `${names.join(', ')} and ${dm}` : dm
}

export const samePlace = (a: Place, b: Place) => (a.carrier ?? null) === (b.carrier ?? null) && (a.base ?? null) === (b.base ?? null)
/** The kinds of storage, with how each starts. `at`: how something is there. */
export const STORAGE: Record<StorageKind, { name: string; at: string; eg: string; reach: StorageData['reach']; limit?: number }> = {
  place: { name: 'Place', at: 'At', eg: "Bell's Keep", reach: 'there' },
  vehicle: { name: 'Vehicle', at: 'In', eg: 'Cart', reach: 'with' },
  mount: { name: 'Mount or pack animal', at: 'On', eg: 'Mule', reach: 'with' },
  magic: { name: 'Magic space', at: 'In', eg: 'Private dimension', reach: 'anywhere' },
  container: { name: 'Container', at: 'In', eg: 'Buried chest', reach: 'there' },
  other: { name: 'Other', at: 'In', eg: 'Name', reach: 'there' },
}
export const storageData = (b: Base): StorageData => b.data ?? { kind: 'place', reach: 'there' }
export const kindName = (b: Base) => { const d = storageData(b); return (d.kind === 'other' && d.label) || STORAGE[d.kind].name }
/** Places as a select's values. */
export const placeKey = (p: Place) => (p.carrier ? `c:${p.carrier}` : p.base ? `b:${p.base}` : '')
export const placeFrom = (k: string): Place => (k.startsWith('c:') ? { carrier: k.slice(2) } : k.startsWith('b:') ? { base: k.slice(2) } : {})
export function placeName(c: Campaign, p: Place): string {
  if (p.carrier) return c.members.find((m) => m.character === p.carrier)?.name ?? 'Someone'
  if (p.base) return stashOf(c).bases.find((b) => b.id === p.base)?.name ?? 'Storage'
  return 'With nobody'
}
/** "Carried by Vex", "At Bell's Keep", "In Cart". */
export function whereText(c: Campaign, p: Place): string {
  const b = p.base && stashOf(c).bases.find((x) => x.id === p.base)
  return p.carrier ? `Carried by ${placeName(c, p)}` : b ? `${STORAGE[storageData(b).kind].at} ${b.name}` : placeName(c, p)
}
/** Who a place is with, when none of the player's characters are: whoever carries it, or the main party for what travels with it. */
export function awayWith(c: Campaign, p: Place): string | undefined {
  if (p.carrier) return elsewhere(c, p.carrier)
  const b = p.base && stashOf(c).bases.find((x) => x.id === p.base), mine = c.members.filter((m) => m.mine)
  return b && storageData(b).reach === 'with' && mine.length && mine.every((m) => m.group) ? 'the main party' : undefined
}
/** Whether someone else would have to agree to carry it (the database decides, in private.asks_first). One without the party screen's update doesn't ask, nor send coins. */
export const asksFirst = (c: Campaign, p: Place) => !c.is_dm && !!p.carrier && c.members.some((m) => m.coins !== undefined) && !isMine(c, p.carrier)
export const inReach = (c: Campaign, p: Place) => c.is_dm || !p.base || !!stashOf(c).bases.find((b) => b.id === p.base)?.reachable

export const addCoins = (list: Record<string, number>[]) => list.reduce<Record<string, number>>((sum, x) => { for (const [k, v] of Object.entries(x)) sum[k] = (sum[k] ?? 0) + v; return sum }, {})
export const coinsAt = (s: Stash, p: Place) => addCoins(s.purses.filter((x) => samePlace(x, p)).map((x) => x.coins))
/** An equal share of each coin, and what's left over. */
export function splitCoins(coins: Record<string, number>, n: number) {
  const each: Record<string, number> = {}, left: Record<string, number> = {}
  for (const [k, v] of Object.entries(coins)) { const x = Math.floor(v / n); if (x) each[k] = x; if (v - x * n) left[k] = v - x * n }
  return { each, left }
}
