import { itemOf } from './compute'
import { fitsIn, isContainer, stacks } from './items'
import { joinStack, splitStack } from './odd'
import type { InventoryEntry, Registry } from './types'

// Moving things about in one character's inventory. Moving them to the party or to someone else is online/party.ts.

/** An entry with everything inside it, at any depth. */
export function withInside(inv: InventoryEntry[], e: InventoryEntry, seen = new Set<string>()): InventoryEntry[] {
  if (seen.has(e.uid)) return []
  seen.add(e.uid)
  return [e, ...inv.filter((x) => x.in === e.uid).flatMap((x) => withInside(inv, x, seen))]
}

/** The containers something can go in, and the one it's in. Not itself, or anything inside it. */
export function containersFor(inv: InventoryEntry[], e: InventoryEntry, reg: Registry): InventoryEntry[] {
  const own = new Set(withInside(inv, e).map((x) => x.uid)), it = itemOf(reg, e)
  return inv.filter((c) => c.uid === e.in || (!own.has(c.uid) && isContainer(itemOf(reg, c)) && fitsIn(itemOf(reg, c), it)))
}

/** Something with an extradimensional space about to go into another one: the one it would go into, however deep. */
export function clash(inv: InventoryEntry[], e: InventoryEntry, to: string | undefined, reg: Registry): InventoryEntry | undefined {
  const deep = (x: InventoryEntry) => !!itemOf(reg, x)?.extradimensional
  if (!to || !withInside(inv, e).some(deep)) return undefined
  const seen = new Set<string>()
  for (let at = inv.find((x) => x.uid === to); at && !seen.has(at.uid); at = inv.find((x) => x.uid === at!.in)) { if (deep(at)) return at; seen.add(at.uid) }
  return undefined
}
/** Both are destroyed, with everything in them. */
export function destroyBoth(inv: InventoryEntry[], e: InventoryEntry, into: InventoryEntry): InventoryEntry[] {
  const gone = new Set([...withInside(inv, e), ...withInside(inv, into)].map((x) => x.uid)), left = inv.filter((x) => !gone.has(x.uid))
  // of a stack, only the one that went in
  return e.qty > 1 && !inv.some((x) => x.in === e.uid) ? [...left, { ...splitStack(e, 1)[1], in: e.in && gone.has(e.in) ? undefined : e.in }] : left
}

/** The same but for how many there are and where. */
export function sameThing(a: InventoryEntry, b: InventoryEntry) {
  const key = (e: InventoryEntry) => JSON.stringify(Object.entries({ ...e, uid: undefined, qty: undefined, odd: undefined, equipped: undefined, slot: undefined, sheathed: undefined, oneHand: undefined, attuned: undefined, in: undefined })
    .filter(([, v]) => v !== undefined && v !== '').sort(([x], [y]) => (x < y ? -1 : 1)))
  return key(a) === key(b)
}

/**
 * Put `qty` of something in a container, or on the character with `to` undefined. It joins a stack of the same thing
 * there. Something with things in it goes whole. `newUid` is for the part of a stack that's split off.
 */
export function store(inv: InventoryEntry[], uid: string, qty: number, to: string | undefined, reg: Registry, newUid: string): InventoryEntry[] {
  const e = inv.find((x) => x.uid === uid)
  if (!e || (e.in ?? undefined) === to || qty < 1) return inv
  if (to && !containersFor(inv, e, reg).some((c) => c.uid === to)) return inv
  const it = itemOf(reg, e), full = (x: InventoryEntry) => inv.some((y) => y.in === x.uid), n = full(e) ? e.qty : Math.min(qty, e.qty)
  const there = stacks(it) && !isContainer(it) ? inv.find((x) => x.uid !== uid && (x.in ?? undefined) === to && sameThing(x, e)) : undefined
  const left = e.qty - n, [part, rest] = left ? splitStack(e, n) : [e, e]
  const out = inv.flatMap((x) => {
    if (x === there) return [joinStack(x, part)]
    if (x !== e) return [x]
    const moved = { ...part, in: to, ...(to ? { equipped: false, slot: undefined } : {}) }
    return [...(left ? [rest] : []), ...(there ? [] : [left ? { ...moved, uid: newUid, equipped: false, slot: undefined, sheathed: undefined, oneHand: undefined, attuned: undefined } : moved])]
  })
  return out
}
