import { CanvasTexture, SRGBColorSpace } from 'three'
import { getImage } from '../engine/images'
import { markOn, type DieFace, type TableDie } from '../engine/diceLook'
import { iconPath } from '../ui/Icon'
import { cross, dot, shapeOf, sub, type Face, type Shape, type V3 } from './shapes'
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

export async function paint({ die, skin, marks, pips }: Paint): Promise<CanvasTexture> {
  const shape = shapeOf(die.sides), grid = cells(shape), c = document.createElement('canvas'), pics = await pictures(marks)
  c.width = grid.width; c.height = grid.height
  const g = c.getContext('2d')!
  g.fillStyle = skin.edge; g.fillRect(0, 0, c.width, c.height)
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
    const font = () => { g.font = `700 ${size}px system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif` }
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
  shape.faces.forEach((f, i) => {
    const [cx, cy] = grid.middle(i), pts = f.at.map((k) => onFace(f, shape.corners[k])).map(([x, y]) => [x * grid.scale, -y * grid.scale])
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1])
    box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }
    const outline = new Path2D(`M${pts.map((p) => p.join(' ')).join('L')}Z`)
    g.save(); g.translate(cx, cy)
    g.fillStyle = skin.body; g.fill(outline)
    if (die.sides !== 4) write(shape.numbers[i], f.inner * grid.scale, outline)
    // a d4 has the number of each corner beside it
    else f.at.forEach((spot, k) => {
      const [x, y] = pts[k]
      g.save(); g.translate(x * 0.45, y * 0.45); g.rotate(Math.atan2(x, -y)); write(shape.numbers[spot], f.inner * grid.scale * 0.7); g.restore()
    })
    g.restore()
  })
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace; t.anisotropy = 8
  return t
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
