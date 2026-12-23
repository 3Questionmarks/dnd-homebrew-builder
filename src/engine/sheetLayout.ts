// Where each section of the sheet goes. A layout is a list of sections, each with its columns and maybe a height.
// The order of the list is what sits above what: every section rises until it meets one listed before it that
// shares some of its columns. So sections never overlap, and what's underneath moves when one grows.

export const COLS = 24
export const GAP = 12
/** Narrower screens stack the sections instead of using the layout. */
export const LAYOUT_MIN = 1100

export interface SectionPlace { id: string; /** first column, from 0 */ x: number; /** columns wide */ w: number; /** height in pixels; as tall as its content when missing */ h?: number }
export interface SheetLayout { items: SectionPlace[]; hidden: string[] }

/**
 * How a section takes a height: `box` is never shorter than its content, `list` always has a height and scrolls,
 * `card` is as tall as its content until it's given a height, then scrolls.
 */
export type SectionKind = 'box' | 'list' | 'card'
export interface SheetSection { id: string; name: string; kind: SectionKind; x: number; w: number; minW: number; minH: number; /** roughly how tall it is, for the little picture in Settings */ about: number }

/** Every section, in the order and places the sheet starts with. */
export const SHEET_SECTIONS: SheetSection[] = [
  { id: 'head', name: 'Name and rests', kind: 'box', x: 0, w: 24, minW: 6, minH: 80, about: 100 },
  { id: 'abilities', name: 'Ability scores', kind: 'box', x: 0, w: 12, minW: 2, minH: 104, about: 114 },
  { id: 'prof', name: 'Proficiency bonus', kind: 'box', x: 12, w: 2, minW: 2, minH: 80, about: 104 },
  { id: 'speed', name: 'Speed', kind: 'box', x: 14, w: 2, minW: 2, minH: 80, about: 104 },
  { id: 'inspiration', name: 'Heroic Inspiration', kind: 'box', x: 16, w: 2, minW: 2, minH: 80, about: 104 },
  { id: 'hp', name: 'Hit points', kind: 'box', x: 18, w: 6, minW: 4, minH: 104, about: 104 },
  { id: 'saves', name: 'Saving throws', kind: 'card', x: 0, w: 5, minW: 4, minH: 80, about: 190 },
  { id: 'skills', name: 'Skills and tools', kind: 'card', x: 5, w: 6, minW: 5, minH: 120, about: 640 },
  { id: 'initiative', name: 'Initiative', kind: 'box', x: 11, w: 2, minW: 2, minH: 96, about: 96 },
  { id: 'ac', name: 'Armor Class', kind: 'box', x: 13, w: 2, minW: 2, minH: 96, about: 96 },
  { id: 'defenses', name: 'Defenses', kind: 'list', x: 15, w: 4, minW: 3, minH: 64, about: 96 },
  { id: 'conditions', name: 'Conditions', kind: 'list', x: 19, w: 5, minW: 3, minH: 64, about: 96 },
  { id: 'tabs', name: 'Actions, inventory and other tabs', kind: 'card', x: 11, w: 13, minW: 11, minH: 200, about: 700 },
  { id: 'senses', name: 'Senses', kind: 'card', x: 0, w: 5, minW: 4, minH: 80, about: 200 },
  { id: 'profs', name: 'Proficiencies and training', kind: 'card', x: 0, w: 5, minW: 4, minH: 80, about: 300 },
]
/** The height a `list` section has until it's given another. */
export const LIST_H = 96
const byId = new Map(SHEET_SECTIONS.map((s) => [s.id, s]))
export const sectionInfo = (id: string) => byId.get(id)!

export const DEFAULT_LAYOUT: SheetLayout = { items: SHEET_SECTIONS.map(({ id, x, w }) => ({ id, x, w })), hidden: [] }

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const MAX_H = 4000
/** A place kept inside the sheet and no smaller than its section can be. */
export function fit(p: SectionPlace): SectionPlace {
  const s = sectionInfo(p.id), w = clamp(Math.round(p.w), s.minW, COLS), x = clamp(Math.round(p.x), 0, COLS - w)
  return { id: p.id, x, w, ...(p.h === undefined ? {} : { h: clamp(Math.round(p.h), s.minH, MAX_H) }) }
}

/** A saved layout made safe to use: sections it doesn't know about yet go at the end, and ones that no longer exist are dropped. */
export function cleanLayout(saved: SheetLayout | undefined | null): SheetLayout {
  if (!Array.isArray(saved?.items)) return DEFAULT_LAYOUT
  const num = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
  const items: SectionPlace[] = []
  for (const p of saved.items) {
    if (!p || !byId.has(p.id) || items.some((i) => i.id === p.id)) continue
    const s = sectionInfo(p.id)
    items.push(fit({ id: p.id, x: num(p.x) ? p.x : s.x, w: num(p.w) ? p.w : s.w, h: num(p.h) ? p.h : undefined }))
  }
  for (const p of DEFAULT_LAYOUT.items) if (!items.some((i) => i.id === p.id)) items.push(p)
  return { items, hidden: Array.isArray(saved.hidden) ? [...new Set(saved.hidden.filter((id) => byId.has(id)))] : [] }
}

export const overlaps = (a: SectionPlace, b: SectionPlace) => a.x < b.x + b.w && b.x < a.x + a.w

/** How far down each section is, given how tall they are. Hidden sections keep a place but take no room. */
export function pack(layout: SheetLayout, height: (id: string) => number): { top: Record<string, number>; total: number } {
  const top: Record<string, number> = {}, shown: SectionPlace[] = []
  let total = 0
  for (const p of layout.items) {
    top[p.id] = shown.reduce((y, o) => (overlaps(o, p) ? Math.max(y, top[o.id] + height(o.id) + GAP) : y), 0)
    if (layout.hidden.includes(p.id)) continue
    shown.push(p)
    total = Math.max(total, top[p.id] + height(p.id))
  }
  return { top, total }
}

/** Put a section somewhere with its top edge at `y`: above the sections whose middle is further down than that. */
export function place(layout: SheetLayout, p: SectionPlace, y: number, height: (id: string) => number): SheetLayout {
  const rest = { ...layout, items: layout.items.filter((i) => i.id !== p.id) }, { top } = pack(rest, height)
  const middle = (id: string) => top[id] + (layout.hidden.includes(id) ? 0 : height(id) / 2)
  return { ...layout, items: [...rest.items.filter((i) => middle(i.id) <= y), fit(p), ...rest.items.filter((i) => middle(i.id) > y)] }
}

/** Swap a section with the nearest one above (-1) or below (1) it that shares its columns. */
export function step(layout: SheetLayout, id: string, by: -1 | 1): SheetLayout {
  const items = [...layout.items], at = items.findIndex((i) => i.id === id), me = items[at]
  let to = at + by
  while (items[to] && (layout.hidden.includes(items[to].id) || !overlaps(items[to], me))) to += by
  if (!items[to]) return layout
  items.splice(at, 1); items.splice(to, 0, me)
  return { ...layout, items }
}

export const setHidden = (layout: SheetLayout, id: string, hide: boolean): SheetLayout =>
  ({ ...layout, hidden: hide ? [...layout.hidden.filter((x) => x !== id), id] : layout.hidden.filter((x) => x !== id) })

/** Columns for `n` equal boxes at least `min` wide, leaving no row part-filled where it can be helped. */
export function evenCols(n: number, width: number, min: number, gap: number): number {
  const most = clamp(Math.floor((width + gap) / (min + gap)), 1, Math.max(1, n))
  for (let k = most; k > 1; k--) if (n % k === 0) return k
  return most > 3 ? most : 1
}
