import { CanvasTexture, SRGBColorSpace } from 'three'
import { getImage } from '../engine/images'
import { markOn, type DiceFinish, type DieFace, type TableDie } from '../engine/diceLook'
import { iconPath } from '../ui/Icon'
import { add, cross, dot, shapeOf, sub, times, type Face, type Shape, type V3 } from './shapes'
import { grainOf, patternAt } from './pattern'
import type { Skin } from './skin'

// What's written on a die: one picture holding every face side by side, which is wrapped around the die.

/** A point on a face, flat: how far right of and above its middle. */
export const onFace = (f: Face, p: V3): [number, number] => { const v = sub(p, f.centre); return [dot(v, cross(f.up, f.normal)), dot(v, f.up)] }
const CELL = 256
/** Where each face is in the picture; the last square is plain, for the edges. */
export function cells(shape: Shape) {
  const n = shape.faces.length + 1, across = Math.ceil(Math.sqrt(n)), down = Math.ceil(n / across)
  const reach = Math.max(...shape.faces[0].at.map((i) => Math.hypot(...onFace(shape.faces[0], shape.corners[i]))))
  return { across, down, scale: (CELL / 2 - 4) / reach, middle: (i: number): [number, number] => [((i % across) + 0.5) * CELL, (Math.floor(i / across) + 0.5) * CELL], width: across * CELL, height: down * CELL }
}

const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]], 2: [[-1, 1], [1, -1]], 3: [[-1, 1], [0, 0], [1, -1]], 4: [[-1, 1], [1, 1], [-1, -1], [1, -1]],
  5: [[-1, 1], [1, 1], [0, 0], [-1, -1], [1, -1]], 6: [[-1, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [1, -1]],
}
/** How big a number is on each die, against the biggest circle that fits the face. */
const TEXT: Record<number, number> = { 4: 1.15, 6: 1.25, 8: 1.05, 10: 0.95, 12: 1.05, 20: 1.02 }

export interface Paint { die: Pick<TableDie, 'sides' | 'labels' | 'values'>; skin: Skin; marks?: DieFace[]; pips?: boolean }

/** `bump`: how high the surface is, for materials that aren't smooth. */
export interface Painted { map: CanvasTexture; bump?: CanvasTexture }

export async function paint({ die, skin, marks, pips }: Paint): Promise<Painted> {
  const shape = shapeOf(die.sides), grid = cells(shape), c = document.createElement('canvas'), pics = await pictures(marks)
  c.width = grid.width; c.height = grid.height
  const g = c.getContext('2d')!
  const solid = SOLID[skin.finish] ?? 1, rough = grainOf(skin.finish) && skin.finish !== 'glitter' ? document.createElement('canvas') : null, relief = rough?.getContext('2d')
  if (rough) { rough.width = c.width / 2; rough.height = c.height / 2; relief!.fillStyle = '#999'; relief!.fillRect(0, 0, rough.width, rough.height); relief!.scale(0.5, 0.5) }
  g.globalAlpha = Math.min(1, solid * 1.3); g.fillStyle = skin.edge; g.fillRect(0, 0, c.width, c.height); g.globalAlpha = 1
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'

  /** A number, or what's there instead, around a point. `r`: the room it has. */
  const write = (n: number, r: number, outline?: Path2D) => {
    const label = die.labels[n - 1], mark = die.values && markOn(marks, die.values[n - 1]), pic = mark?.img ? pics.get(mark.img) : undefined, icon = mark?.icon && iconPath(mark.icon)
    if (pic) {
      g.save()
      if (outline) g.clip(outline)
      const b = outline ? box : { x: -r, y: -r, w: 2 * r, h: 2 * r }, k = Math.max(b.w / pic.width, b.h / pic.height)
      g.drawImage(pic, b.x + (b.w - pic.width * k) / 2, b.y + (b.h - pic.height * k) / 2, pic.width * k, pic.height * k)
      g.restore()
    } else if (icon) {
      const size = r * (mark!.number ? 1.1 : 1.45)
      g.save(); g.translate(-size / 2, -size / 2 - (mark!.number ? r * 0.3 : 0)); g.scale(size / 512, size / 512)
      g.fillStyle = skin.ink; g.fill(new Path2D(icon)); g.restore()
    } else if (pips && die.sides === 6 && die.values) {
      g.fillStyle = skin.ink
      for (const [x, y] of PIPS[n]) { g.beginPath(); g.arc(x * r * 0.52, -y * r * 0.52, r * 0.17, 0, 7); g.fill() }
      return
    }
    const over = !!(pic || icon)
    if (over && !mark!.number) return
    let size = r * TEXT[die.sides] * (over ? 0.62 : 1)
    const font = () => { g.font = skin.letters === 'serif' ? `700 ${size * 1.08}px Georgia, "Times New Roman", "Liberation Serif", serif` : `700 ${size}px system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif` }
    font()
    const wide = g.measureText(label).width, room = r * (over ? 1.2 : 1.5)
    if (wide > room) { size *= room / wide; font() }
    const y = (over ? r * 0.62 : 0) + size * 0.36
    if (over) { g.strokeStyle = skin.body; g.lineWidth = size * 0.3; g.strokeText(label, 0, y) }
    g.fillStyle = skin.ink; g.fillText(label, 0, y)
    // which way up a 6 or a 9 is
    if (die.sides > 8 && /^[69]$/.test(label)) g.fillRect(-size * 0.27, y + size * 0.1, size * 0.54, size * 0.09)
  }

  let box = { x: 0, y: 0, w: 0, h: 0 }
  let since = performance.now()
  for (const [i, f] of shape.faces.entries()) {
    // a grain takes a while the first time, so let the page carry on in between
    if (performance.now() - since > 12) { await new Promise((go) => setTimeout(go)); since = performance.now() }
    const [cx, cy] = grid.middle(i), pts = f.at.map((k) => onFace(f, shape.corners[k])).map(([x, y]) => [x * grid.scale, -y * grid.scale])
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
    box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
    const outline = new Path2D(`M${pts.map((p) => p.join(' ')).join('L')}Z`)
    g.save(); g.translate(cx, cy)
    g.save(); g.clip(outline); g.clearRect(-CELL / 2, -CELL / 2, CELL, CELL); g.globalAlpha = solid
    if (skin.pattern !== 'plain' || grainOf(skin.finish)) {
      const { look, bumps } = surface(die.sides, i, f, skin, grid.scale)
      g.drawImage(look, -CELL / 2, -CELL / 2, CELL, CELL)
      if (relief && bumps) relief.drawImage(bumps, cx - CELL / 2, cy - CELL / 2, CELL, CELL)
    } else { g.fillStyle = skin.body; g.fill(outline) }
    g.restore()
    if (die.sides !== 4) write(shape.numbers[i], f.inner * grid.scale, outline)
    // a d4 has the number of each corner beside it
    else f.at.forEach((spot, k) => {
      const [x, y] = pts[k]
      g.save(); g.translate(x * 0.45, y * 0.45); g.rotate(Math.atan2(x, -y)); write(shape.numbers[spot], f.inner * grid.scale * 0.7); g.restore()
    })
    g.restore()
  }
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace; t.anisotropy = 8
  return { map: t, bump: rough ? new CanvasTexture(rough) : undefined }
}

/** How solid a die's body is; what's written on it always is. */
const SOLID: Partial<Record<DiceFinish, number>> = { gem: 0.84, glass: 0.55 }

/** Where the pattern and grain are on a face: for each point how much of the pattern's colour, how much lighter or darker, and how high. */
interface Marks { n: number; k: Float32Array; shade: Float32Array; height: Float32Array }
/** These take far longer to work out than to colour in, and stay the same while colours change. */
const known = new Map<string, Marks>()
const FACES_KEPT = 210 // three looks for every die
function marksOn(sides: number, i: number, f: Face, skin: Skin, scale: number): Marks {
  const key = [sides, i, skin.pattern, skin.finish].join(), had = known.get(key)
  if (had) { known.delete(key); known.set(key, had); return had }
  const grain = grainOf(skin.finish), n = grain ? 160 : 112, right = cross(f.up, f.normal), blank = () => new Float32Array(n * n)
  const m: Marks = { n, k: blank(), shade: blank(), height: blank() }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = ((x + 0.5) / n - 0.5) * CELL / scale, v = (0.5 - (y + 0.5) / n) * CELL / scale, p = add(f.centre, add(times(right, u), times(f.up, v))), o = y * n + x
    m.k[o] = patternAt(skin.pattern, p); [m.shade[o], m.height[o]] = grain?.(p) ?? [0, 0]
  }
  known.set(key, m)
  if (known.size > FACES_KEPT) known.delete(known.keys().next().value!)
  return m
}

/** One face's share of the pattern and the material's grain, a little coarser than the numbers, and how high its surface is. */
function surface(sides: number, i: number, f: Face, skin: Skin, scale: number) {
  const grain = grainOf(skin.finish), { n, ...at } = marksOn(sides, i, f, skin, scale), rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const sheet = () => { const c = document.createElement('canvas'); c.width = c.height = n; return c }
  const look = sheet(), bumps = grain ? sheet() : null, g = look.getContext('2d')!, h = bumps?.getContext('2d'), px = g.createImageData(n, n), up = h?.createImageData(n, n), a = rgb(skin.body), b = rgb(skin.second)
  for (let j = 0; j < n * n; j++) {
    const k = at.k[j], shade = at.shade[j], height = at.height[j], o = j * 4
    for (let i = 0; i < 3; i++) {
      const c = a[i] + (b[i] - a[i]) * k
      px.data[o + i] = shade > 0 ? c + (255 - c) * Math.min(1, shade) : c * (1 + shade)
      if (up) up.data[o + i] = height * 255
    }
    px.data[o + 3] = 255; if (up) up.data[o + 3] = 255
  }
  g.putImageData(px, 0, 0); if (up) h!.putImageData(up, 0, 0)
  return { look, bumps }
}

async function pictures(marks: DieFace[] | undefined) {
  const out = new Map<string, HTMLImageElement>()
  await Promise.all([...new Set((marks ?? []).flatMap((m) => (m.img ? [m.img] : [])))].map(async (id) => {
    const url = await getImage(id)
    if (!url) return
    const img = new Image(); img.src = url
    try { await img.decode(); out.set(id, img) } catch { /* a picture that can't be read leaves the number */ }
  }))
  return out
}
