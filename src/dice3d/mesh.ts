import { BackSide, BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, type MeshPhysicalMaterialParameters, PMREMGenerator, Scene, SphereGeometry, type Texture, type WebGLRenderer } from 'three'
import type { DiceEdges, DiceFinish, DiceLook, TableDie } from '../engine/diceLook'
import { cells, onFace, paint, type Painted } from './paint'
import { add, dot, cross, shapeOf, sub, times, type Sides, type V3 } from './shapes'
import { skinOf } from './skin'

/** How much of a face is flat before its edge starts to round off. */
const FLAT: Record<DiceEdges, number> = { sharp: 0.965, rounded: 0.9, soft: 0.8 }
const shapes = new Map<string, BufferGeometry>()

/** A die's shape with its edges and corners rounded off. */
function geometry(sides: Sides, edges: DiceEdges) {
  const had = shapes.get(sides + edges)
  if (had) return had
  const shape = shapeOf(sides), grid = cells(shape), pos: number[] = [], normal: number[] = [], uv: number[] = []
  const plain = grid.middle(shape.faces.length)
  const put = (p: V3, n: V3, at: [number, number]) => { pos.push(...p); normal.push(...n); uv.push(at[0] / grid.width, 1 - at[1] / grid.height) }
  /** A flat piece, given its corners in order, facing away from the middle of the die. */
  const piece = (l: { p: V3; n: V3; at: [number, number] }[]) => {
    const out = dot(cross(sub(l[1].p, l[0].p), sub(l[2].p, l[0].p)), l[0].p) > 0 ? l : [...l].reverse()
    for (let i = 1; i < out.length - 1; i++) for (const c of [out[0], out[i], out[i + 1]]) put(c.p, c.n, c.at)
  }
  const inset = shape.faces.map((f) => new Map(f.at.map((c) => [c, add(f.centre, times(sub(shape.corners[c], f.centre), FLAT[edges]))])))
  shape.faces.forEach((f, i) => {
    const [cx, cy] = grid.middle(i)
    piece(f.at.map((c) => { const p = inset[i].get(c)!, [x, y] = onFace(f, p); return { p, n: f.normal, at: [cx + x * grid.scale, cy - y * grid.scale] } }))
    // the strip to each face beside it
    f.at.forEach((a, k) => {
      const b = f.at[(k + 1) % f.at.length], j = shape.faces.findIndex((o, x) => x > i && o.at.includes(a) && o.at.includes(b))
      if (j < 0) return
      const n = shape.faces[j].normal
      piece([{ p: inset[i].get(a)!, n: f.normal, at: plain }, { p: inset[i].get(b)!, n: f.normal, at: plain }, { p: inset[j].get(b)!, n, at: plain }, { p: inset[j].get(a)!, n, at: plain }])
    })
  })
  // and the bit at each corner, between all the faces that meet there
  shape.corners.forEach((c, i) => {
    const x = Math.abs(c[0]) < Math.abs(c[2]) ? cross(c, [1, 0, 0]) : cross(c, [0, 0, 1]), y = cross(c, x)
    piece(shape.faces.flatMap((f, k) => (f.at.includes(i) ? [{ p: inset[k].get(i)!, n: f.normal, at: plain, turn: Math.atan2(dot(f.normal, y), dot(f.normal, x)) }] : [])).sort((a, b) => a.turn - b.turn))
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new Float32BufferAttribute(normal, 3)); g.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  shapes.set(sides + edges, g)
  return g
}

const FINISH: Record<DiceFinish, MeshPhysicalMaterialParameters> = {
  matte: { roughness: 0.9, envMapIntensity: 0.6 },
  glossy: { roughness: 0.22, envMapIntensity: 0.8 },
  metal: { roughness: 0.3, metalness: 0.8, envMapIntensity: 1.7 },
  hammered: { roughness: 0.34, metalness: 0.8, envMapIntensity: 1.8, bumpScale: 9 },
  wood: { roughness: 0.62, envMapIntensity: 0.7, bumpScale: 1.2 },
  stone: { roughness: 0.95, envMapIntensity: 0.6, bumpScale: 3 },
  gem: { roughness: 0.06, metalness: 0.1, envMapIntensity: 1.5, transparent: true },
  glass: { roughness: 0.03, envMapIntensity: 2.2, transparent: true },
  pearl: { roughness: 0.35, envMapIntensity: 0.7, iridescence: 0.7, iridescenceIOR: 1.9, iridescenceThicknessRange: [250, 420], clearcoat: 0.8, clearcoatRoughness: 0.15 },
  glitter: { roughness: 0.25, metalness: 0.35, envMapIntensity: 1.3 },
}

/** Light from all around, so that dice shine: brighter above the table, with a few lamps off to the sides, where they don't glare off the number on top. */
export function surroundings(renderer: WebGLRenderer): Texture {
  const make = new PMREMGenerator(renderer), room = new Scene(), sky = new SphereGeometry(20, 24, 16), at = sky.getAttribute('position'), shade: number[] = []
  for (let i = 0; i < at.count; i++) { const v = 0.12 + 0.5 * Math.max(0, at.getZ(i) / 20 + 0.25); shade.push(v, v, v) }
  sky.setAttribute('color', new Float32BufferAttribute(shade, 3))
  room.add(new Mesh(sky, new MeshBasicMaterial({ vertexColors: true, side: BackSide })))
  const bulb = new SphereGeometry(1, 16, 12)
  for (const [x, y, z, size, bright] of [[-11, 9, 8, 3.2, 9], [12, 5, 6, 2.4, 5], [2, -13, 5, 2.6, 3]]) {
    const m = new Mesh(bulb, new MeshBasicMaterial({ color: new Color(bright, bright, bright) })); m.position.set(x, y, z); m.scale.setScalar(size); room.add(m)
  }
  const t = make.fromScene(room, 0.03).texture
  room.traverse((o) => { if (o instanceof Mesh) { o.geometry.dispose(); o.material.dispose() } }); make.dispose()
  return t
}

/** Makes dice, keeping what's written on them for the next ones that look the same. */
export class DiceMaker {
  private kept = new Map<string, Promise<Painted>>()

  async make(die: TableDie, look: DiceLook, theme: Record<string, string>): Promise<Mesh<BufferGeometry, MeshPhysicalMaterial>> {
    const skin = skinOf(look, die.kind, theme), { edges, ...written } = skin, marks = die.values ? look.faces[die.kind] : undefined
    const key = JSON.stringify([die.sides, die.labels, !!die.values, written, marks, look.pips])
    let made = this.kept.get(key)
    if (!made) {
      if (this.kept.size > 24) this.clear()
      this.kept.set(key, (made = paint({ die, skin, marks, pips: look.pips })))
    }
    const { map, bump } = await made, m = new MeshPhysicalMaterial({ map, ...FINISH[skin.finish], ...(bump && { bumpMap: bump }) })
    if (die.dropped) m.transparent = true
    return new Mesh(geometry(die.sides, edges), m)
  }

  clear() {
    for (const t of this.kept.values()) void t.then((x) => { x.map.dispose(); x.bump?.dispose() })
    this.kept.clear()
  }
}
