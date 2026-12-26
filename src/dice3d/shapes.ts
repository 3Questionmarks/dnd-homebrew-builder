// The shapes of dice, worked out from their corners: which face is where, and every way a die can be turned that looks
// the same. No drawing or physics here.

export type V3 = [number, number, number]
/** A turn as a quaternion: x, y, z, w. */
export type Q4 = [number, number, number, number]

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
export const times = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k]
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
export const unit = (a: V3): V3 => times(a, 1 / Math.hypot(...a))
export const mid = (l: V3[]): V3 => times(l.reduce(add, [0, 0, 0]), 1 / l.length)

export const qMul = (a: Q4, b: Q4): Q4 => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
export const qTurn = (q: Q4, v: V3): V3 => {
  const u: V3 = [q[0], q[1], q[2]], t = times(cross(u, v), 2)
  return add(add(v, times(t, q[3])), cross(u, t))
}
export const qAxis = (axis: V3, angle: number): Q4 => { const s = Math.sin(angle / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)] }
/** The shortest turn that takes one direction to another. */
export function qBetween(a: V3, b: V3): Q4 {
  const d = dot(a, b)
  if (d < -0.999999) return qAxis(unit(cross(Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], a)), Math.PI)
  const c = cross(a, b), n = Math.hypot(...c, 1 + d)
  return [c[0] / n, c[1] / n, c[2] / n, (1 + d) / n]
}
/** The turn that takes the x axis to `x` and the y axis to `y`, which are at right angles. */
function qFrame(x: V3, y: V3): Q4 {
  const first = qBetween([1, 0, 0], x), y1 = qTurn(first, [0, 1, 0])
  return qMul(qAxis(x, Math.atan2(dot(cross(y1, y), x), dot(y1, y))), first)
}

export const SHAPES = [4, 6, 8, 10, 12, 20] as const
export type Sides = (typeof SHAPES)[number]

export interface Face {
  /** its corners, by number, anticlockwise from outside */
  at: number[]
  normal: V3; centre: V3
  /** which way is up for what's written on it */
  up: V3
  /** the biggest circle around its centre that fits */
  inner: number
}
export interface Shape {
  sides: Sides
  corners: V3[]
  faces: Face[]
  /** where each result is, by index: the direction that points up when it's rolled (a d4's corners, otherwise a face) */
  spots: V3[]
  /** what's written by each spot, 1 to `sides` */
  numbers: number[]
  /** every turn that leaves the die looking the same */
  turns: Q4[]
}

const G = (1 + Math.sqrt(5)) / 2
function corners(sides: Sides): V3[] {
  const pm = [-1, 1]
  const spin = (f: (a: number, b: number) => V3) => pm.flatMap((a) => pm.flatMap((b) => { const [x, y, z] = f(a, b); return [[x, y, z], [y, z, x], [z, x, y]] as V3[] }))
  const cube = pm.flatMap((x) => pm.flatMap((y) => pm.map((z): V3 => [x, y, z])))
  switch (sides) {
    case 4: return [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]]
    case 6: return cube
    case 8: return [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
    case 10: {
      // a ring of ten that zigzags just enough for each kite to be flat
      const zig = 0.105, c = Math.cos(Math.PI / 5), tip = zig * (1 + (2 * c) / (1 - c))
      return [[0, 0, tip], [0, 0, -tip], ...Array.from({ length: 10 }, (_, i): V3 => [Math.cos((i * Math.PI) / 5), Math.sin((i * Math.PI) / 5), i % 2 ? -zig : zig])]
    }
    case 12: return [...cube, ...spin((a, b) => [0, a / G, b * G])]
    case 20: return spin((a, b) => [0, a, b * G])
  }
}
/** How big each is, from its centre to its furthest corner, so that they look like a set. */
const RADIUS: Record<Sides, number> = { 4: 1.3, 6: 1.22, 8: 1.2, 10: 1.2, 12: 1.2, 20: 1.25 }

function build(sides: Sides): Shape {
  const raw = corners(sides), far = Math.max(...raw.map((c) => Math.hypot(...c)))
  const pts = raw.map((c) => times(c, RADIUS[sides] / far))
  // every flat side: a plane through three corners with all the others behind it
  const faces: Face[] = []
  for (let a = 0; a < pts.length; a++) for (let b = a + 1; b < pts.length; b++) for (let c = b + 1; c < pts.length; c++) {
    let n = cross(sub(pts[b], pts[a]), sub(pts[c], pts[a]))
    if (Math.hypot(...n) < 1e-6) continue
    n = unit(n); if (dot(n, pts[a]) < 0) n = times(n, -1)
    const d = dot(n, pts[a])
    if (pts.some((p) => dot(n, p) > d + 1e-4) || faces.some((f) => dot(f.normal, n) > 0.9999)) continue
    const on = pts.flatMap((p, i) => (dot(n, p) > d - 1e-4 ? [i] : [])), centre = mid(on.map((i) => pts[i]))
    const x = unit(sub(pts[on[0]], centre)), y = cross(n, x), angle = (i: number) => { const v = sub(pts[i], centre); return Math.atan2(dot(v, y), dot(v, x)) }
    const at = on.sort((i, j) => angle(i) - angle(j))
    const first = sides === 10 ? at.find((i) => i < 2)! : at[0]
    const up = unit(sub(sides === 6 ? mid([pts[at[0]], pts[at[1]]]) : pts[first], centre))
    const inner = Math.min(...at.map((i, k) => { const p = pts[i], q = pts[at[(k + 1) % at.length]], e = unit(sub(q, p)); return Math.hypot(...sub(sub(centre, p), times(e, dot(sub(centre, p), e)))) }))
    faces.push({ at, normal: n, centre, up, inner })
  }
  const spots = sides === 4 ? pts.map(unit) : faces.map((f) => f.normal)

  // opposite sides add up as on real dice, and each number is put far from the one before it
  const numbers: number[] = spots.map(() => 0)
  if (sides === 4) numbers.forEach((_, i) => { numbers[i] = i + 1 })
  else for (let n = 1, last = 0; n <= sides / 2; n++) {
    const free = numbers.flatMap((v, i) => (v ? [] : [i]))
    const i = n === 1 ? 0 : free.reduce((best, x) => (Math.abs(dot(spots[x], spots[last]) + 0.35) < Math.abs(dot(spots[best], spots[last]) + 0.35) ? x : best))
    numbers[i] = n; numbers[spots.findIndex((s) => dot(s, spots[i]) < -0.999)] = sides + 1 - n; last = i
  }

  // a turn that takes one face onto another, corner to corner, and leaves every corner on a corner
  const turns: Q4[] = [], frame = (f: Face, k: number) => { const x = unit(sub(pts[f.at[k]], f.centre)); return qFrame(f.normal, x) }
  const back = frame(faces[0], 0), undo: Q4 = [-back[0], -back[1], -back[2], back[3]]
  for (const f of faces) for (let k = 0; k < f.at.length; k++) {
    const q = qMul(frame(f, k), undo)
    if (pts.every((p) => { const t = qTurn(q, p); return pts.some((o) => Math.hypot(...sub(o, t)) < 1e-3) })) turns.push(q)
  }
  return { sides, corners: pts, faces, spots, numbers, turns }
}
const made = new Map<Sides, Shape>()
export function shapeOf(sides: Sides): Shape {
  let s = made.get(sides)
  if (!s) made.set(sides, (s = build(sides)))
  return s
}

/** Which spot points up most when a die is turned like this, and how far off straight up it is. */
export function upSpot(shape: Shape, q: Q4): { spot: number; tilt: number } {
  let spot = 0, best = -2
  shape.spots.forEach((s, i) => { const z = qTurn(q, s)[2]; if (z > best) { best = z; spot = i } })
  return { spot, tilt: Math.acos(Math.min(1, best)) }
}
/** The turns that put one spot where another is. */
export const turnsOnto = (shape: Shape, from: number, to: number) => shape.turns.filter((t) => dot(qTurn(t, shape.spots[from]), shape.spots[to]) > 0.999)
/** Which way is up, on the table, for what's read off a spot: a d4 shows its number on the side nearest you. */
export function readUp(shape: Shape, spot: number): V3 {
  if (shape.sides !== 4) return shape.faces[spot].up
  const f = shape.faces.find((x) => x.at.includes(spot))!
  return times(f.normal, -1)
}
