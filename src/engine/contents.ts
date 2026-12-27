// What's inside an item that holds a number of different things: the beans of a Bag of Beans, the cards of a Deck of
// Illusions, the patches of a Robe of Useful Items. How many there are is the item's charges. `holds` on the entry says
// which they are, as far as anyone has decided; the rest are random and rolled when they come out. What there is to
// roll is read from the table in the item's description.
import { chargesOf } from './items'
import { chargesLeft } from './powers'
import type { Character, ContentGift, InventoryEntry, ItemDef, Registry } from './types'

export interface TableRow { id: string; from: number; to: number; text: string }
/** Rolls 1 to `n`. */
export type Die = (n: number) => number

const ROW = /^\| *(\d+)(?: ?[–-] ?(\d+))? *\| *(.+?) *\|?$/
/** The first table to roll on in a text ("| 1d100 | Effect"), and its rows. */
export function tableOf(text?: string): { die: string; rows: TableRow[] } | undefined {
  let die = ''
  const rows: TableRow[] = []
  for (const line of (text ?? '').split('\n')) {
    const head = line.match(/^\| *(1d\d+) *\|/)
    if (head) { if (die) break; die = head[1]; continue }
    const m = die ? line.match(ROW) : null
    if (m) { const n = (s: string) => (/^0+$/.test(s) ? +die.slice(2) : +s), from = n(m[1]); rows.push({ id: String(from), from, to: m[2] ? n(m[2]) : from, text: m[3] }) }
    else if (rows.length) break
  }
  return rows.length ? { die, rows } : undefined
}
export const rowAt = (text: string | undefined, die: string, n: number) => { const t = tableOf(text); return t?.die === die.replace(/\s/g, '') ? t.rows.find((r) => n >= r.from && n <= r.to) : undefined }

export interface Kind { id: string; name: string; text: string; /** how many it always has */ n?: number; gives?: ContentGift }
const plain = (s: string) => s.replace(/\[\/?\w[^\]]*\]/g, '').replace(/\*+/g, '')
const short = (s: string) => { const t = plain(s).split(/[.;,](?: |$)| \(/)[0]; return t.length > 60 ? `${t.slice(0, 57).trimEnd()}…` : t }
const known = new WeakMap<ItemDef, Kind[]>()
/** Everything that can be in it. */
export function kindsOf(it: ItemDef): Kind[] {
  const c = it.inside
  if (!c) return []
  let out = known.get(it)
  if (!out) {
    out = [
      ...(c.fixed ?? []).map((f) => ({ id: f.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'), name: f.name, text: f.name, n: f.n, gives: f.gives })),
      ...(tableOf(it.description)?.rows ?? []).map((r) => ({ id: r.id, name: short(r.text), text: r.text, gives: c.gives?.[r.id] })),
    ]
    known.set(it, out)
  }
  return out
}
const sum = (h?: Record<string, number>) => Object.values(h ?? {}).reduce((a, b) => a + b, 0)
/** How many of what's in it nobody has decided on. */
export const randomIn = (it: ItemDef, e: InventoryEntry) => Math.max(0, (chargesLeft(it, e) ?? 0) - sum(e.holds))
const withHolds = (e: InventoryEntry, holds: Record<string, number>, random: number): InventoryEntry => {
  const left = Object.fromEntries(Object.entries(holds).filter(([, n]) => n > 0)), total = sum(left) + random
  return { ...e, holds: left, order: undefined, chargesMax: total, chargesUsed: undefined }
}
/** Set how many of a kind are in it, or of those left to chance (no id). */
export const setCount = (it: ItemDef, e: InventoryEntry, id: string | undefined, n: number): InventoryEntry =>
  id === undefined ? withHolds(e, e.holds ?? {}, Math.max(0, n)) : withHolds(e, { ...e.holds, [id]: Math.max(0, n) }, randomIn(it, e))

const rollRow = (it: ItemDef, d: Die) => { const t = tableOf(it.description); if (!t) return undefined; const n = d(+t.die.slice(2)); return t.rows.find((r) => n >= r.from && n <= r.to) ?? t.rows[0] }
/** Decide all of it by chance. `dice`: rolls how many there are, for one where that isn't known yet. */
export function fillContents(it: ItemDef, e: InventoryEntry, d: Die, dice: (expr: string) => number): InventoryEntry {
  const c = it.inside, amount = chargesOf(it), left = chargesLeft(it, e) ?? (amount?.max ?? dice(amount?.dice ?? '1'))
  if (!c) return e
  const holds: Record<string, number> = {}
  if (c.each) {
    // a card of each, with some missing
    const cards = kindsOf(it).flatMap((k) => Array<string>(c.counts?.[k.id] ?? c.each!).fill(k.id))
    while (cards.length > left) cards.splice(d(cards.length) - 1, 1)
    for (const k of cards) holds[k] = (holds[k] ?? 0) + 1
    return withHolds(e, holds, 0)
  }
  let n = left
  for (const k of kindsOf(it)) if (k.n && n > 0) { holds[k.id] = Math.min(k.n, n); n -= holds[k.id] }
  for (; n > 0; n--) { const r = rollRow(it, d); if (!r) break; holds[r.id] = (holds[r.id] ?? 0) + 1 }
  return withHolds(e, holds, n)
}
/** Now that it's known how many there are: a deck has its cards, and what it always has is in it. The rest stays open. */
export function startContents(it: ItemDef, e: InventoryEntry, d: Die): InventoryEntry {
  if (it.inside?.each) return fillContents(it, e, d, () => 0)
  let n = chargesLeft(it, e) ?? 0
  const holds: Record<string, number> = {}
  for (const k of kindsOf(it)) if (k.n && n > 0) { holds[k.id] = Math.min(k.n, n); n -= holds[k.id] }
  return { ...e, holds }
}
/** What's in it, piece by piece; '?' for one left to chance. */
const pieces = (it: ItemDef, e: InventoryEntry) => [...Object.entries(e.holds ?? {}).flatMap(([id, n]) => Array<string>(n).fill(id)), ...Array<string>(randomIn(it, e)).fill('?')]
/** A new order for the cards. */
export function shuffle(it: ItemDef, e: InventoryEntry, d: Die): InventoryEntry {
  const order = pieces(it, e)
  for (let i = order.length - 1; i > 0; i--) { const j = d(i + 1) - 1; [order[i], order[j]] = [order[j], order[i]] }
  return { ...e, order }
}
export interface Pulled { kind: Kind; /** it was left to chance, and rolled now */ rolled: boolean; /** what the entry has in it after */ after: Pick<InventoryEntry, 'holds' | 'order'> }
/** Take one out: the top one of a shuffled deck, `id`, or any. How many are left is counted by the power that does it. */
export function pull(it: ItemDef, e: InventoryEntry, d: Die, id?: string): Pulled | undefined {
  if (!e.holds) e = startContents(it, e, d)
  const all = pieces(it, e), top = e.order?.length === all.length ? e.order : undefined, at = id ?? top?.[0] ?? (all.length ? all[d(all.length) - 1] : undefined)
  if (at === undefined) return undefined
  const is = at === '?' ? rollRow(it, d)?.id : at, kind = kindsOf(it).find((k) => k.id === is), rest = { ...e.holds }
  if (!kind) return undefined
  if (at !== '?') { rest[at] = (rest[at] ?? 1) - 1; if (rest[at] <= 0) delete rest[at] }
  return { kind, rolled: at === '?', after: { holds: rest, order: top && id === undefined && top.length > 1 ? top.slice(1) : undefined } }
}
/** This many come out at once, whatever they are. */
export function tipOut(it: ItemDef, e: InventoryEntry, n: number, d: Die): Pick<InventoryEntry, 'holds' | 'order'> {
  if (!e.holds) e = startContents(it, e, d)
  const all = pieces(it, e)
  for (let i = 0; i < n && all.length; i++) all.splice(d(all.length) - 1, 1)
  const holds: Record<string, number> = {}
  for (const p of all) if (p !== '?') holds[p] = (holds[p] ?? 0) + 1
  return { holds, order: undefined }
}

/** Put what something turned into in the inventory. */
export function receiveGift(c: Character, g: ContentGift | undefined, reg: Registry, newUid: () => string): Character {
  if (!g) return c
  const currency = { ...c.currency }
  for (const [k, n] of Object.entries(g.coins ?? {})) currency[k] = (currency[k] ?? 0) + n
  const add = (g.items ?? []).map((x): InventoryEntry => {
    if (x.custom) { const uid = newUid(); return { uid, custom: { id: `custom_${uid}`, type: 'gear', ...x.custom }, qty: x.qty ?? 1 } }
    return { uid: newUid(), ...(reg.itemAlias[x.item!] ?? { itemId: x.item! }), qty: x.qty ?? 1 }
  })
  return { ...c, currency, inventory: [...c.inventory, ...add] }
}
