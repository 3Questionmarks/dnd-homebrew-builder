// Where each section of the sheet goes. A layout is a list of sections, each with its columns and maybe a height.
// The order of the list is what sits above what: every section rises until it meets one listed before it that
// shares some of its columns. So sections never overlap, and what's underneath moves when one grows.

export const COLS = 24
/** Space between sections side by side, and one above another (more, as the ability scores hang into it). */
export const GAP = 12
export const ROW_GAP = 16
/** One row of boxes: they're all this tall unless they're given more, so rows line up. */
export const ROW_H = 104
/** Narrower screens stack the sections instead of using the layout. */
export const LAYOUT_MIN = 1100

export interface SectionPlace { id: string; /** first column, from 0 */ x: number; /** columns wide */ w: number; /** height in pixels; as tall as its content when missing */ h?: number }
export interface Arrangement { items: SectionPlace[]; hidden: string[] }
export interface SheetLayout extends Arrangement { /** the player's own layouts from before they picked a template, newest first, to go back to */ mine?: Arrangement[] }

/**
 * How a section takes a height: `box` is never shorter than its content, `list` always has a height and scrolls,
 * `card` is as tall as its content until it's given a height, then scrolls.
 */
export type SectionKind = 'box' | 'list' | 'card'
export interface SheetSection { id: string; name: string; kind: SectionKind; x: number; w: number; minW: number; minH: number; /** roughly how tall it is, for the little picture in Settings */ about: number }

/** Every section, in the order and places the sheet starts with. */
export const SHEET_SECTIONS: SheetSection[] = [
  { id: 'head', name: 'Name and rests', kind: 'box', x: 0, w: 24, minW: 6, minH: 80, about: ROW_H },
  { id: 'abilities', name: 'Ability scores', kind: 'box', x: 0, w: 12, minW: 2, minH: 104, about: ROW_H },
  { id: 'prof', name: 'Proficiency bonus', kind: 'box', x: 12, w: 2, minW: 2, minH: 80, about: ROW_H },
  { id: 'speed', name: 'Speed', kind: 'box', x: 14, w: 2, minW: 2, minH: 80, about: ROW_H },
  { id: 'inspiration', name: 'Heroic Inspiration', kind: 'box', x: 16, w: 2, minW: 2, minH: 80, about: ROW_H },
  { id: 'hp', name: 'Hit points', kind: 'box', x: 18, w: 6, minW: 4, minH: 104, about: ROW_H },
  { id: 'saves', name: 'Saving throws', kind: 'card', x: 0, w: 5, minW: 4, minH: 80, about: 190 },
  { id: 'skills', name: 'Skills and tools', kind: 'card', x: 5, w: 6, minW: 5, minH: 120, about: 640 },
  { id: 'initiative', name: 'Initiative', kind: 'box', x: 11, w: 2, minW: 2, minH: 96, about: ROW_H },
  { id: 'ac', name: 'Armor Class', kind: 'box', x: 13, w: 2, minW: 2, minH: 96, about: ROW_H },
  { id: 'defenses', name: 'Defenses', kind: 'list', x: 15, w: 4, minW: 3, minH: 64, about: ROW_H },
  { id: 'conditions', name: 'Conditions', kind: 'list', x: 19, w: 5, minW: 3, minH: 64, about: ROW_H },
  { id: 'tabs', name: 'Actions, inventory and other tabs', kind: 'card', x: 11, w: 13, minW: 11, minH: 200, about: 700 },
  { id: 'senses', name: 'Senses', kind: 'card', x: 0, w: 5, minW: 4, minH: 80, about: 200 },
  { id: 'profs', name: 'Proficiencies and training', kind: 'card', x: 0, w: 5, minW: 4, minH: 80, about: 300 },
]
/** An ability score's narrowest, in pixels. */
export const ABILITY_W = 86
/** The height a `list` section has until it's given another. */
export const LIST_H = ROW_H
const byId = new Map(SHEET_SECTIONS.map((s) => [s.id, s]))
export const sectionInfo = (id: string) => byId.get(id)!

export const DEFAULT_LAYOUT: SheetLayout = { items: SHEET_SECTIONS.map(({ id, x, w }) => ({ id, x, w })), hidden: [] }

type Row = [id: string, x: number, w: number, h?: number]
const made = (rows: Row[]): Arrangement => ({ items: rows.map(([id, x, w, h]) => ({ id, x, w, ...(h ? { h } : {}) })), hidden: [] })

export interface Template { id: string; name: string; about: string; layout: Arrangement }
/** Ready-made layouts to start from. Each has every section. */
export const TEMPLATES: Template[] = [
  { id: 'usual', name: 'Usual', about: 'How the sheet starts.', layout: DEFAULT_LAYOUT },
  { id: 'combat', name: 'Combat', about: 'Hit points, Armor Class and conditions at the top, with your attacks on the left.', layout: made([
    ['head', 0, 12], ['hp', 12, 6], ['ac', 18, 2], ['initiative', 20, 2], ['speed', 22, 2],
    ['abilities', 0, 12], ['conditions', 12, 5], ['defenses', 17, 3], ['prof', 20, 2], ['inspiration', 22, 2],
    ['tabs', 0, 13], ['skills', 13, 6], ['saves', 19, 5], ['senses', 19, 5], ['profs', 19, 5]]) },
  { id: 'story', name: 'Exploration', about: 'Skills, senses and proficiencies up front, with combat numbers down the right.', layout: made([
    ['head', 0, 24], ['abilities', 0, 12], ['inspiration', 12, 2], ['prof', 14, 2], ['speed', 16, 2], ['hp', 18, 6],
    ['skills', 0, 7], ['senses', 7, 6, 260], ['profs', 13, 6, 260], ['saves', 19, 5], ['ac', 19, 2], ['initiative', 21, 3],
    ['tabs', 7, 12], ['conditions', 19, 5], ['defenses', 19, 5]]) },
  { id: 'sidebar', name: 'Sidebar', about: 'Every number in a column on the left, and a wide space for your actions and inventory.', layout: made([
    ['head', 0, 24], ['hp', 0, 6], ['conditions', 6, 9], ['defenses', 15, 7], ['inspiration', 22, 2],
    ['abilities', 0, 6], ['tabs', 6, 18], ['ac', 0, 2], ['initiative', 2, 2], ['speed', 4, 2],
    ['saves', 0, 6], ['skills', 0, 6], ['prof', 0, 6], ['senses', 0, 6], ['profs', 0, 6]]) },
  { id: 'paper', name: 'Paper sheet', about: 'Ability scores down the left edge, like the printed character sheet.', layout: made([
    ['head', 0, 24], ['abilities', 0, 2], ['prof', 2, 3], ['inspiration', 5, 3], ['ac', 8, 8 / 3], ['initiative', 32 / 3, 8 / 3], ['speed', 40 / 3, 8 / 3], ['hp', 16, 8],
    ['saves', 2, 6], ['conditions', 8, 8, 72], ['defenses', 16, 8, 72], ['skills', 2, 6], ['tabs', 8, 16], ['senses', 2, 6], ['profs', 2, 6]]) },
  { id: 'screen', name: 'One screen', about: 'Short sections that scroll on their own, so nearly everything stays in view.', layout: made([
    ['head', 0, 12], ['hp', 12, 6], ['ac', 18, 2], ['initiative', 20, 2], ['speed', 22, 2],
    ['abilities', 0, 12], ['prof', 12, 2], ['inspiration', 14, 2], ['conditions', 16, 4], ['defenses', 20, 4],
    ['saves', 0, 5, 146], ['skills', 5, 6, 560], ['tabs', 11, 13, 560], ['senses', 0, 5, 250], ['profs', 0, 5, 132]]) },
]
const sameItems = (a: Arrangement, b: Arrangement) => JSON.stringify([a.items, [...a.hidden].sort()]) === JSON.stringify([b.items, [...b.hidden].sort()])
/** The template a layout is, if it hasn't been changed since. */
export const templateOf = (l: Arrangement) => TEMPLATES.find((t) => sameItems(t.layout, l))
/** How many of the player's own layouts are kept. */
const KEEP = 3
/** Use a template, or one of the player's own layouts again. A layout of their own is kept, to go back to. */
export function switchTo(now: SheetLayout, next: Arrangement): SheetLayout {
  const own = [...(templateOf(now) ? [] : [{ items: now.items, hidden: now.hidden }]), ...(now.mine ?? [])]
  const mine = own.filter((l, i) => !sameItems(l, next) && own.findIndex((o) => sameItems(o, l)) === i).slice(0, KEEP)
  return { items: next.items, hidden: next.hidden, ...(mine.length ? { mine } : {}) }
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const MAX_H = 4000
/** Dragging moves by whole columns; templates can use thirds, to fit three boxes evenly over something wider. */
const third = (n: number) => Math.round(n * 3) / 3
/** A place kept inside the sheet and no smaller than its section can be. */
export function fit(p: SectionPlace): SectionPlace {
  const s = sectionInfo(p.id), w = clamp(third(p.w), s.minW, COLS), x = clamp(third(p.x), 0, COLS - w)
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
  const hidden = Array.isArray(saved.hidden) ? [...new Set(saved.hidden.filter((id) => byId.has(id)))] : []
  const mine = (Array.isArray(saved.mine) ? saved.mine : []).filter((l) => Array.isArray(l?.items)).slice(0, KEEP)
    .map((l) => { const c = cleanLayout({ items: l.items, hidden: l.hidden }); return { items: c.items, hidden: c.hidden } })
  return { items, hidden, ...(mine.length ? { mine } : {}) }
}

export const overlaps = (a: SectionPlace, b: SectionPlace) => a.x + .01 < b.x + b.w && b.x + .01 < a.x + a.w

/** How far down each section is, given how tall they are. Hidden sections keep a place but take no room. */
export function pack(layout: SheetLayout, height: (id: string) => number): { top: Record<string, number>; total: number } {
  const top: Record<string, number> = {}, shown: SectionPlace[] = []
  let total = 0
  for (const p of layout.items) {
    top[p.id] = shown.reduce((y, o) => (overlaps(o, p) ? Math.max(y, top[o.id] + height(o.id) + ROW_GAP) : y), 0)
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

/** Roughly how tall a section is when drawn small, without its content to measure. */
export function roughHeight(p: SectionPlace): number {
  const s = sectionInfo(p.id)
  if (p.id === 'abilities') return Math.ceil(6 / evenCols(6, p.w * 52 - GAP, ABILITY_W, 7)) * (ROW_H + ROW_GAP) - ROW_GAP
  return s.kind === 'box' ? Math.max(p.h ?? 0, s.about) : p.h ?? s.about
}
