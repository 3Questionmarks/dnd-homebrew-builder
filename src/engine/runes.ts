// Spell writing: a spell's symbol drawn from what it is, by The Gorilla of Destiny's system ("How to Write Spells",
// https://www.youtube.com/watch?v=67ho6Ehxshc; free to use with credit). Points sit around a shape; each part of the
// spell (level, school, damage type, area, range) is a binary number that says which points join to the point k
// steps on, k being the part's place. Only numbers that no turning of the shape makes from another are used, so a
// symbol reads the same whichever way up it's found.

import { DAMAGE_TYPES } from './dice'

/** How the symbols are drawn: a settings choice, with templates (`RUNE_TEMPLATES`). */
export interface RuneStyle {
  /** the shape the points sit on */
  base: 'circle' | 'semicircle' | 'quarter' | 'chalice' | 'spiral' | 'custom'
  /** with a custom layout: where each point is, first to last, in -1…1 */
  points?: [number, number][]
  /** 0 straight lines, up to 1 half circles */
  curve: number
  /** curves bow towards the middle or away from it */
  bow: 'in' | 'out'
  /** the spell's own colour, a colour for each part, or one colour */
  colour: 'spell' | 'parts' | 'one'
  color?: string
  /** each part's own colour, in place of `RUNE_PARTS` */
  partColors?: string[]
  /** the points' colour, instead of the lines' */
  dotColor?: string
  /** faint lines joining every point, and the points themselves */
  guides: boolean
  dots: boolean
  /** line thickness in pixels */
  width: number
}

export const RUNE_DEFAULT: RuneStyle = { base: 'circle', curve: 0, bow: 'in', colour: 'spell', guides: true, dots: true, width: 1.4 }
export const RUNE_TEMPLATES: { id: string; name: string; style: RuneStyle }[] = [
  { id: 'dictionary', name: 'Dictionary', style: RUNE_DEFAULT },
  { id: 'clean', name: 'Clean', style: { ...RUNE_DEFAULT, guides: false, dots: false, width: 1.6 } },
  { id: 'rings', name: 'Rings', style: { base: 'circle', curve: 1, bow: 'in', colour: 'parts', guides: false, dots: true, width: 1.3 } },
  { id: 'crescent', name: 'Crescent', style: { base: 'semicircle', curve: 0.55, bow: 'out', colour: 'parts', guides: false, dots: true, width: 1.3 } },
  { id: 'chalice', name: 'Chalice', style: { base: 'chalice', curve: 0.35, bow: 'in', colour: 'parts', guides: false, dots: true, width: 1.3 } },
  { id: 'sweep', name: 'Sweep', style: { base: 'quarter', curve: 0.6, bow: 'out', colour: 'parts', guides: false, dots: true, width: 1.3 } },
  { id: 'spiral', name: 'Spiral', style: { base: 'spiral', curve: 0.7, bow: 'out', colour: 'spell', guides: false, dots: true, width: 1.3 } },
]
/** A colour for each part, in order, as the guide's pictures have them. */
export const RUNE_PARTS = ['#8e5bd6', '#4f7fd8', '#2fa6a0', '#5cc46a', '#c9d64a']
export const RUNE_PART_NAMES = ['Level', 'School', 'Damage type', 'Area', 'Range']

/** Points: twice the parts and one more, so no k reaches half way round. */
export const RUNE_N = 11

/** The n-bit numbers that no turning makes from a smaller one, smallest first: 0…0 is "none". */
export function uniques(n: number): number[] {
  const all = (1 << n) - 1, out: number[] = []
  for (let v = 0; v <= all; v++) {
    let least = v, r = v
    for (let i = 1; i < n; i++) { r = ((r << 1) | (r >> (n - 1))) & all; if (r < least) least = r }
    if (least === v) out.push(v)
  }
  return out
}
let known: number[] | undefined
const list = () => (known ??= uniques(RUNE_N))

const SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment', 'evocation', 'illusion', 'necromancy', 'transmutation']
const SHAPES = ['cone', 'cube', 'cylinder', 'emanation', 'line', 'sphere', 'wall']
const SIZES = [5, 10, 15, 20, 30, 40, 60, 100, 120]
const RANGES = ['self', 'touch', '5 feet', '10 feet', '15 feet', '30 feet', '60 feet', '90 feet', '100 feet', '120 feet', '150 feet', '300 feet', '500 feet', '1 mile', '500 miles', 'sight', 'unlimited', 'special']
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

export interface RuneSpell { level: number; school?: string; damageType?: string; area?: string; range?: string }

/** Which number each part is: its place in that part's list, 0 for none. */
export function runeParts(s: RuneSpell): number[] {
  const school = SCHOOLS.indexOf((s.school ?? '').toLowerCase()) + 1
  const types = [...DAMAGE_TYPES].sort(), damage = s.damageType ? types.indexOf(s.damageType.toLowerCase()) + 1 : 0
  const a = (s.area ?? '').toLowerCase(), shape = SHAPES.findIndex((x) => a.includes(x)), size = +(a.match(/(\d+)/)?.[1] ?? NaN)
  const area = !a ? 0 : shape < 0 ? 72 + (hash(a) % 20) : 1 + shape * 10 + (SIZES.includes(size) ? SIZES.indexOf(size) : 9)
  const r = (s.range ?? '').toLowerCase().trim(), known = RANGES.findIndex((x) => r === x || r.startsWith(`${x} (`) || (x === 'self' && r.startsWith('self')))
  const range = !r ? 0 : known >= 0 ? known + 1 : 20 + (hash(r) % 60)
  return [Math.max(0, Math.min(9, s.level)) + 1, school, Math.max(0, damage), area, range]
}

/** The points of a shape, from the first (top right) on round, fitted into -1…1. */
export function runePoints(base: RuneStyle['base'], n = RUNE_N, custom?: [number, number][]): [number, number][] {
  if (base === 'custom') return custom?.length === n ? custom.map(([x, y]) => [Math.max(-1, Math.min(1, x)), Math.max(-1, Math.min(1, y))]) : runePoints('circle', n)
  const deg = Math.PI / 180
  const raw: [number, number][] = Array.from({ length: n }, (_, j) => {
    const t = j / (n - 1)
    switch (base) {
      case 'semicircle': { const a = t * 180 * deg; return [Math.cos(a), Math.sin(a)] }
      case 'quarter': { const a = (90 - t * 90) * deg; return [-1 + 2 * Math.cos(a), -1 + 2 * Math.sin(a)] }
      case 'chalice': { const u = 1 - 2 * t; return [0.55 * u, -(1 - 2 * u * u)] }
      case 'spiral': { const a = (-70 + j * 52) * deg, r = 0.25 + 0.75 * (1 - t); return [r * Math.cos(a), r * Math.sin(a)] }
      default: { const a = (-90 + 180 / n + (360 * j) / n) * deg; return [Math.cos(a), Math.sin(a)] }
    }
  })
  const xs = raw.map((p) => p[0]), ys = raw.map((p) => p[1]), cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2
  const half = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 || 1
  return raw.map(([x, y]) => [(x - cx) / half, (y - cy) / half])
}

const fix = (v: number) => Math.round(v * 1000) / 1000
/** A line from one point to another, straight or as part of a circle, bowing towards the middle (0, 0) or away. */
export function runeLine(p: [number, number], q: [number, number], curve: number, bow: RuneStyle['bow']): string {
  const start = `M${fix(p[0])} ${fix(p[1])}`
  if (curve <= 0.01) return `${start}L${fix(q[0])} ${fix(q[1])}`
  const d = Math.hypot(q[0] - p[0], q[1] - p[1]), r = d / 2 / Math.min(1, curve)
  // which side the middle is on: the arc bows that way, or the other
  const side = (q[0] - p[0]) * (0 - p[1]) - (q[1] - p[1]) * (0 - p[0]), sweep = (side > 0) === (bow === 'in') ? 0 : 1
  return `${start}A${fix(r)} ${fix(r)} 0 0 ${sweep} ${fix(q[0])} ${fix(q[1])}`
}

export interface RuneDrawing { points: [number, number][]; lines: { part: number; d: string }[]; guides: string[] }
/** Everything a symbol draws, in -1…1. */
export function drawRune(s: RuneSpell, style: RuneStyle): RuneDrawing {
  const n = RUNE_N, pts = runePoints(style.base, n, style.points), nums = list()
  const lines = runeParts(s).flatMap((at, i) => {
    const v = nums[Math.min(at, nums.length - 1)], k = i + 1
    return Array.from({ length: n }, (_, j) => ((v >> (n - 1 - j)) & 1 ? { part: i, d: runeLine(pts[j], pts[(j + k) % n], style.curve, style.bow) } : null)).filter((x): x is { part: number; d: string } => !!x)
  })
  const guides = style.guides ? Array.from({ length: n }, (_, j) => Array.from({ length: (n - 1) / 2 }, (_, m) => runeLine(pts[j], pts[(j + m + 1) % n], style.curve, style.bow))).flat() : []
  return { points: pts, lines, guides }
}
