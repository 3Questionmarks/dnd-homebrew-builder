// What a character's hotbar holds and where: a grid cut into parts by dividers. It's kept with the character
// (settings.hotbarSlots). A part is a window onto its own squares, from `start` and `w` wide, so a divider dragged
// over squares only covers them, and dragged back shows them again. The same goes for rows below `rows`.

/** Something put on a square, by its id in the book. The rest is for when it isn't there any more. */
export interface Placed { id: string; name: string; /** the item it's from, so another of the same takes its place */ item?: string; /** the player's own choice of icon */ icon?: string; /** and of its colour */ color?: string; /** the key that presses it */ key?: string }
export interface Folder { folder: string; icon?: string; color?: string; key?: string; holds: Placed[] }
export type Cell = Placed | Folder
export interface Part { name?: string; start: number; w: number; /** by "row,column" */ cells: Record<string, Cell> }
export interface HotbarSlots {
  rows: number
  parts: Part[]
  /** ids the player has seen in the book, so a new one stands out */
  known?: string[]
  /** limited uses shown above the bar, in order; missing = all of them. Spell slots have their own box */
  resources?: string[]
  /** the box of spell slots isn't wanted */
  noSlots?: true
  /** nor the save DC and to hit of spells */
  noCast?: true
  /** the player's keys are on it, even if that's none. Without it, the first ten things have 1 to 0 */
  keyed?: true
}
/** Where a square is: which part, its row, and its column in that part. */
export interface Spot { part: number; r: number; c: number; /** inside the folder there */ at?: number }

export const MOST = { rows: 12, cols: 60 }
export const isFolder = (x?: Cell): x is Folder => !!x && 'folder' in x
export const keyOf = (r: number, c: number) => `${r},${c}`
const placeOf = (key: string) => key.split(',').map(Number) as [number, number]
export const width = (bar: HotbarSlots) => bar.parts.reduce((n, p) => n + p.w, 0)
const limit = (n: number, least: number, most: number) => Math.max(least, Math.min(most, Math.round(n)))
const swapPart = (bar: HotbarSlots, i: number, p: Part): HotbarSlots => ({ ...bar, parts: bar.parts.map((x, k) => (k === i ? p : x)) })
const shift = (cells: Part['cells'], by: number) => Object.fromEntries(Object.entries(cells).map(([k, v]) => { const [r, c] = placeOf(k); return [keyOf(r, c + by), v] }))

export const cellAt = (bar: HotbarSlots, s: Spot): Cell | undefined => bar.parts[s.part]?.cells[keyOf(s.r, s.c)]
export function setCell(bar: HotbarSlots, s: Spot, cell: Cell | undefined): HotbarSlots {
  const p = bar.parts[s.part]
  if (!p) return bar
  const cells = { ...p.cells }
  if (cell) cells[keyOf(s.r, s.c)] = cell; else delete cells[keyOf(s.r, s.c)]
  return swapPart(bar, s.part, { ...p, cells })
}
const same = (a: Spot, b: Spot) => a.part === b.part && a.r === b.r && a.c === b.c

/** What's at a spot, looking into a folder when it says so. */
export const itemAt = (bar: HotbarSlots, s: Spot): Cell | undefined => { const x = cellAt(bar, s); return s.at === undefined ? x : isFolder(x) ? x.holds[s.at] : undefined }
/** Take it off the bar. A folder left empty stays, as its name was the player's. */
export function take(bar: HotbarSlots, s: Spot): HotbarSlots {
  const x = cellAt(bar, s)
  return s.at === undefined ? setCell(bar, s, undefined) : isFolder(x) ? setCell(bar, s, { ...x, holds: x.holds.filter((_, i) => i !== s.at) }) : bar
}

/**
 * Put something on a square, from the book or (`from`) from another square. What was there swaps with it, or is
 * dropped when it came from the book. Onto a folder it goes in; with `join` two things make a new one.
 */
export function drop(bar: HotbarSlots, to: Spot, cell: Cell, from?: Spot, join = false): HotbarSlots {
  if (from && same(from, to) && (from.at === undefined || to.at !== undefined)) return bar
  const at = { part: to.part, r: to.r, c: to.c }, there = cellAt(bar, at)
  const into = (f: Folder, x: Cell): Folder => ({ ...f, holds: [...f.holds, ...(isFolder(x) ? x.holds : [x])] })
  const rest = from ? take(bar, from) : bar
  // something from the book takes over the key of what it replaces
  if (!from && there?.key && !join && !isFolder(there)) cell = { ...cell, key: there.key }
  if (isFolder(there) && !(from && same(from, to))) {
    if (isFolder(cell) && !join) return from ? setCell(setCell(rest, at, cell), from, there) : setCell(rest, at, cell)
    return setCell(rest, at, into(there, cell))
  }
  // out of a folder, onto that folder's own square: it stays in
  if (from && same(from, to)) return bar
  if (there && join) return setCell(rest, at, isFolder(cell) ? into(cell, there) : { folder: '', holds: [there as Placed, cell] })
  const next = setCell(rest, at, cell)
  if (!there || !from) return next
  return from.at === undefined ? setCell(next, from, there) : (() => { const f = cellAt(next, from) as Folder; return setCell(next, from, { ...f, holds: [...f.holds.slice(0, from.at), there as Placed, ...f.holds.slice(from.at)] }) })()
}

/** Move the divider after part `i` by so many columns, to the right when above 0. It covers squares or uncovers them; where there were none it makes new ones. */
export function moveDivider(bar: HotbarSlots, i: number, by: number): HotbarSlots {
  const a = bar.parts[i], b = bar.parts[i + 1]
  if (!a || !b) return bar
  const n = limit(by, 1 - a.w, b.w - 1)
  if (!n) return bar
  let start = b.start + n, cells = b.cells
  if (start < 0) { cells = shift(cells, -start); start = 0 }
  return swapPart(swapPart(bar, i, { ...a, w: a.w + n }), i + 1, { ...b, start, w: b.w - n, cells })
}
/** Make the whole bar this many squares across and down. The last part takes the difference, then the one before it. */
export function resize(bar: HotbarSlots, cols: number, rows: number): HotbarSlots {
  let left = limit(cols, bar.parts.length, MOST.cols) - width(bar)
  const parts = [...bar.parts]
  for (let i = parts.length - 1; i >= 0 && left; i--) {
    const w = Math.max(1, parts[i].w + left)
    left -= w - parts[i].w
    parts[i] = { ...parts[i], w }
  }
  return { ...bar, rows: limit(rows, 1, MOST.rows), parts }
}
/** Cut a part in two with a divider in its middle. */
export function addDivider(bar: HotbarSlots, i = bar.parts.reduce((m, p, k) => (p.w > bar.parts[m].w ? k : m), 0)): HotbarSlots {
  const p = bar.parts[i]
  if (!p || p.w < 2) return bar
  const w = Math.ceil(p.w / 2), at = p.start + w, one: Part['cells'] = {}, two: Part['cells'] = {}
  for (const [k, v] of Object.entries(p.cells)) { const [r, c] = placeOf(k); if (c < at) one[k] = v; else two[keyOf(r, c - at)] = v }
  return { ...bar, parts: [...bar.parts.slice(0, i), { ...p, w, cells: one }, { start: 0, w: p.w - w, cells: two }, ...bar.parts.slice(i + 1)] }
}
/** Take away the divider after part `i`. What it covered goes on free squares, or past the end when there are none. */
export function removeDivider(bar: HotbarSlots, i: number): HotbarSlots {
  const a = bar.parts[i], b = bar.parts[i + 1]
  if (!a || !b) return bar
  const end = a.start + a.w, cells: Part['cells'] = {}, covered: Cell[] = []
  for (const [k, v] of Object.entries(a.cells)) { if (placeOf(k)[1] < end) cells[k] = v; else covered.push(v) }
  for (const [k, v] of Object.entries(b.cells)) { const [r, c] = placeOf(k); if (c >= b.start) cells[keyOf(r, c - b.start + end)] = v; else covered.push(v) }
  const next: Part = { ...a, name: a.name || b.name, w: a.w + b.w, cells }
  for (const v of covered) cells[freeIn(next, bar.rows) ?? pastEnd(next)] = v
  return { ...bar, parts: [...bar.parts.slice(0, i), next, ...bar.parts.slice(i + 2)] }
}
function freeIn(p: Part, rows: number): string | undefined {
  for (let r = 0; r < rows; r++) for (let c = p.start; c < p.start + p.w; c++) if (!p.cells[keyOf(r, c)]) return keyOf(r, c)
  return undefined
}
const pastEnd = (p: Part) => { let c = p.start + p.w; while (p.cells[keyOf(0, c)]) c++; return keyOf(0, c) }

/** How many things are out of sight in part `i`: under the divider on its left and its right, and below. */
export function hidden(bar: HotbarSlots, i: number): { left: number; right: number; below: number } {
  const p = bar.parts[i], out = { left: 0, right: 0, below: 0 }
  for (const k of Object.keys(p.cells)) { const [r, c] = placeOf(k); if (c < p.start) out.left++; else if (c >= p.start + p.w) out.right++; else if (r >= bar.rows) out.below++ }
  return out
}
export const allPlaced = (bar: HotbarSlots): Placed[] => bar.parts.flatMap((p) => Object.values(p.cells).flatMap((x) => (isFolder(x) ? x.holds : [x])))

/** The bar a character starts with: a part for each group that has anything, as wide as it needs up to 7. */
export function firstBar(groups: { name: string; list: Placed[] }[], rows = 2): HotbarSlots {
  const parts = groups.filter((g) => g.list.length).map(({ name, list }): Part => {
    const w = limit(Math.ceil(list.length / rows), 2, 7)
    return { name, start: 0, w, cells: Object.fromEntries(list.slice(0, w * rows).map((x, i) => [keyOf(Math.floor(i / w), i % w), x])) }
  })
  return { rows, parts: parts.length ? parts : [{ start: 0, w: 10, cells: {} }] }
}

/** Give what's at a spot another icon, or (without one) its own back. */
export function setLook(bar: HotbarSlots, s: Spot, what: 'icon' | 'color', to?: string): HotbarSlots {
  const x = cellAt(bar, s), put = <T extends Cell>({ [what]: _, ...rest }: T) => (to ? { ...rest, [what]: to } : rest) as T
  if (!x) return bar
  return setCell(bar, s, s.at !== undefined && isFolder(x) ? { ...x, holds: x.holds.map((y, i) => (i === s.at ? put(y) : y)) } : put(x))
}
/** Change every thing on the bar, in folders too. */
const eachCell = (bar: HotbarSlots, f: <T extends Cell>(x: T, s: Spot) => T): HotbarSlots => ({ ...bar, parts: bar.parts.map((p, part) => ({ ...p, cells: Object.fromEntries(Object.entries(p.cells).map(([k, v]) => {
  const [r, c] = placeOf(k), s = { part, r, c }, x = f(v, s)
  return [k, isFolder(x) ? { ...x, holds: x.holds.map((y, at) => f(y, { ...s, at })) } : x]
})) })) })
const same2 = (a: Spot, b: Spot) => same(a, b) && a.at === b.at
/** The bar with its keys: 1 to 9 and then 0 on the first ten squares in sight, until the player has chosen their own. */
export function withKeys(bar: HotbarSlots): HotbarSlots {
  if (bar.keyed) return bar
  const first: Spot[] = []
  for (let r = 0; r < bar.rows; r++) for (let part = 0; part < bar.parts.length; part++) for (let c = bar.parts[part].start; c < bar.parts[part].start + bar.parts[part].w; c++) if (first.length < 10) first.push({ part, r, c })
  return { ...eachCell(bar, (x, s) => { const i = s.at === undefined ? first.findIndex((y) => same(y, s)) : -1; return i < 0 ? x : { ...x, key: String((i + 1) % 10) } }), keyed: true }
}
/** Press this with that key from now on, and nothing else with it. Without a key, with none. */
export const setKey = (bar: HotbarSlots, at: Spot, key?: string): HotbarSlots => ({ ...eachCell(bar, (x, s) => {
  if (!same2(s, at) && !(key && x.key === key)) return x
  const { key: _, ...rest } = x
  return (same2(s, at) && key ? { ...rest, key } : rest) as typeof x
}), keyed: true })
export function spotOf(bar: HotbarSlots, key: string): Spot | undefined {
  let out: Spot | undefined
  eachCell(bar, (x, s) => { if (x.key === key) out ??= s; return x })
  return out
}
/** What a key press is called, or undefined for one that can't be used: those that move about the page or belong to the browser. */
export function keyName(e: { key: string; code: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }): string | undefined {
  if (e.ctrlKey || e.metaKey) return undefined
  const digit = /^(Digit|Numpad)(\d)$/.exec(e.code), letter = /^Key([A-Z])$/.exec(e.code)
  // a letter is the one the keyboard types, wherever it is
  const name = digit ? `${digit[1] === 'Numpad' ? 'Num ' : ''}${digit[2]}` : /^[a-z]$/i.test(e.key) ? e.key.toUpperCase() : letter ? letter[1] : /^F([1-4]|[6-9]|10)$/.test(e.key) ? e.key : e.key.length === 1 && e.key !== ' ' ? e.key : undefined
  return name && `${e.altKey ? 'Alt+' : ''}${e.shiftKey && (digit || name.length === 1 && /[A-Z]/.test(name)) ? 'Shift+' : ''}${name}`
}

/** Which of what's in the book a square stands for now: itself, or another of the same item once that one is gone. */
export function findEntry<T extends { id: string; item?: string; name: string }>(book: T[], x: Placed): T | undefined {
  return book.find((e) => e.id === x.id) ?? (x.item ? book.find((e) => e.item === x.item && e.name === x.name) : undefined)
}
