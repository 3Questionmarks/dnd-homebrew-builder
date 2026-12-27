import type { InventoryEntry, ItemDef } from './types'

// Items that look like other items: a Potion of Poison that passes for a Potion of Healing. The entry is what it looks
// like. `odd` has a mark for each piece of the stack that may be something else, and what the DM says it is stays in the
// campaign's database under that mark. Every magic item the DM hands out gets marks, so having one gives nothing away, and
// pieces with and without them stack together. The database keeps marks with their pieces as these do (private.split_stack).

/** The marks of a stack, never more than it has pieces. */
export const oddOf = (e: InventoryEntry): string[] => (e.odd ?? []).slice(0, Math.max(0, Math.floor(e.qty)))
/** This many pieces, with these marks. */
export function withOdd(e: InventoryEntry, qty: number, odd: string[]): InventoryEntry {
  const { odd: _was, ...rest } = e
  return { ...rest, qty, ...(odd.length ? { odd } : {}) }
}
const newMark = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10)
/** Its pieces marked as one lot, and the mark. */
export const marked = (e: InventoryEntry): { entry: InventoryEntry; mark: string } => { const mark = newMark(); return { entry: withOdd(e, e.qty, Array<string>(e.qty).fill(mark)), mark } }
/** What the DM hands out, marked if it's magic. Not huge stacks: each piece has its own mark. */
export const markMagic = (e: InventoryEntry, it?: ItemDef): InventoryEntry => (!e.unid && !e.odd && e.qty <= 100 && Number.isInteger(e.qty) && (it?.rarity || it?.tags?.includes('magic')) ? marked(e).entry : e)

/** A number from 0 up to 1 that looks random but is the same every time for the same stack. */
function chance(e: InventoryEntry, i: number): number {
  let h = 2166136261
  for (const ch of `${e.uid}:${e.qty}:${i}:${e.odd?.[i] ?? ''}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296
}
/** `n` pieces of a stack, and the rest of it. */
export function splitStack(e: InventoryEntry, n: number): [part: InventoryEntry, left: InventoryEntry] {
  const go: string[] = [], stay: string[] = []
  oddOf(e).forEach((mark, i) => { if (chance(e, i) * (e.qty - i) < n - go.length) go.push(mark); else stay.push(mark) })
  return [withOdd(e, n, go), withOdd(e, e.qty - n, stay)]
}
export const joinStack = (e: InventoryEntry, add: InventoryEntry): InventoryEntry => withOdd(e, e.qty + add.qty, [...oddOf(e), ...oddOf(add)])
/** The mark on the piece that comes to hand, if it has one. */
export const drawn = (e: InventoryEntry): string | undefined => splitStack(e, 1)[0].odd?.[0]
/** Its marks with how many pieces have each. */
export const marksOf = (e: InventoryEntry): [mark: string, n: number][] => { const all = oddOf(e); return [...new Set(all)].map((m) => [m, all.filter((x) => x === m).length]) }
