import { AdditiveBlending, BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, NormalBlending, PlaneGeometry, Points, PointsMaterial, RingGeometry, type Texture } from 'three'
import type { DiceEffect } from '../engine/diceLook'
import type { V3 } from './shapes'

// What goes off around a d20 on a critical hit or a natural 1. Each is worked out from how long ago it started, so a
// slow computer skips frames instead of falling behind.

interface Effect { add: Group; at: (seconds: number) => void }
/** How long the longest lasts, in seconds. */
export const EFFECT_TIME = 2.4
/** Those that don't move, for people who have asked for less of that. */
export const CALM: DiceEffect[] = ['glow']

let dot: Texture | undefined
/** A soft round spot. */
function spot() {
  if (dot) return dot
  const c = document.createElement('canvas'); c.width = c.height = 64
  const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, '#ffff'); r.addColorStop(0.35, '#ffffffb0'); r.addColorStop(1, '#fff0')
  g.fillStyle = r; g.fillRect(0, 0, 64, 64)
  return (dot = new CanvasTexture(c))
}
/** three sizes points as if the camera saw 90°, so they're made larger by as much as this one sees less. */
let zoom = 1
const rnd = (lo: number, hi: number) => lo + Math.random() * (hi - lo)
const fade = (t: number) => Math.max(0, Math.min(1, t))

interface Bit { p: V3; v: V3; born: number; life: number; colour: Color }
/** Many small spots, each thrown its own way, slowing down and falling. `rise`: how alpha goes over a life, from 0 to 1. */
function bits(all: Bit[], size: number, fall: number, drag: number, bright: boolean, alpha: (life: number) => number): Effect {
  const g = new BufferGeometry(), pos = new Float32BufferAttribute(new Float32Array(all.length * 3), 3), col = new Float32BufferAttribute(new Float32Array(all.length * 4), 4)
  g.setAttribute('position', pos); g.setAttribute('color', col)
  const points = new Points(g, new PointsMaterial({ size: size * zoom, map: spot(), vertexColors: true, transparent: true, depthWrite: false, blending: bright ? AdditiveBlending : NormalBlending })), add = new Group()
  points.frustumCulled = false; add.add(points)
  return { add, at: (t) => {
    all.forEach((b, i) => {
      const s = t - b.born, k = s / b.life, far = (1 - Math.exp(-drag * Math.max(0, s))) / drag
      pos.setXYZ(i, b.p[0] + b.v[0] * far, b.p[1] + b.v[1] * far, Math.max(0.06, b.p[2] + b.v[2] * far - (fall * s * s) / 2))
      col.setXYZW(i, b.colour.r, b.colour.g, b.colour.b, s < 0 || k > 1 ? 0 : alpha(k))
    })
    pos.needsUpdate = col.needsUpdate = true
  } }
}
const many = (n: number, f: (i: number) => Bit) => Array.from({ length: n }, (_, i) => f(i))
const tint = (c: Color, white: number) => c.clone().lerp(new Color('#ffffff'), white)
const flat = (size: number, colour: Color, bright = true) => new Mesh(new PlaneGeometry(size, size), new MeshBasicMaterial({ color: colour, map: spot(), transparent: true, depthWrite: false, blending: bright ? AdditiveBlending : NormalBlending }))

const MAKE: Record<DiceEffect, (at: V3, colour: Color) => Effect> = {
  sparks: (at, c) => bits(many(170, () => { const a = rnd(0, 7), out = rnd(3, 17); return { p: at, v: [Math.cos(a) * out, Math.sin(a) * out, rnd(4, 15)], born: rnd(0, 0.1), life: rnd(0.6, 1.5), colour: tint(c, rnd(0, 0.7)) } }), 0.55, 16, 1.9, true, (k) => 1 - k * k),
  confetti: (at, c) => {
    const add = new Group(), hues = [c, tint(c, 0.6), ...['#e5484d', '#4a90e2', '#46b36b', '#f0c84a', '#b26be0'].map((x) => new Color(x))], shape = new PlaneGeometry(0.34, 0.2)
    const all = many(110, (i) => { const a = rnd(0, 7), out = rnd(2, 13); return { p: at, v: [Math.cos(a) * out, Math.sin(a) * out, rnd(8, 18)], born: rnd(0, 0.12), life: rnd(1.6, 2.3), colour: hues[i % hues.length] } })
    const papers = all.map((b) => { const m = new Mesh(shape, new MeshBasicMaterial({ color: b.colour, side: DoubleSide, transparent: true })); m.userData = { x: rnd(-9, 9), y: rnd(-9, 9), z: rnd(-4, 4) }; add.add(m); return m })
    return { add, at: (t) => all.forEach((b, i) => {
      const s = Math.max(0, t - b.born), far = (1 - Math.exp(-2.2 * s)) / 2.2, z = b.p[2] + b.v[2] * far - 3.2 * s * s, down = z <= 0.05, m = papers[i]
      m.position.set(b.p[0] + b.v[0] * far, b.p[1] + b.v[1] * far, Math.max(0.05, z))
      if (!down) m.rotation.set(m.userData.x * s, m.userData.y * s, m.userData.z * s); else m.rotation.set(0, 0, m.rotation.z)
      m.visible = t >= b.born; m.material.opacity = fade((b.life - s) * 3)
    }) }
  },
  shockwave: (at, c) => {
    const add = new Group(), rings = [0, 0.16, 0.34].map((late) => { const m = new Mesh(new RingGeometry(0.93, 1, 96), new MeshBasicMaterial({ color: tint(c, late ? 0.1 : 0.5), transparent: true, depthWrite: false, side: DoubleSide })); m.position.set(at[0], at[1], 0.06 + late * 0.1); add.add(m); return { m, late } })
    return { add, at: (t) => rings.forEach(({ m, late }) => { const s = fade((t - late) / 0.95), out = 1 - (1 - s) ** 3; m.scale.setScalar(0.8 + out * (9 - late * 8)); m.material.opacity = t < late ? 0 : (1 - s) ** 1.5 * 0.85 }) }
  },
  lightning: (at, c) => {
    const add = new Group()
    const bolt = (late: number) => {
      // from the top of the screen down to the die, thinner towards the end
      let x = at[0] + rnd(-5, 5), y = at[1] + 11
      const pts: [number, number][] = [[x, y]], n = 11, sx = x, sy = y
      for (let i = 1; i <= n; i++) { const k = i / n, off = i === n ? 0 : 0.9; x = sx + (at[0] - sx) * k + rnd(-off, off); y = sy + (at[1] - sy) * k + rnd(-off, off) * 0.4; pts.push([x, y]) }
      const strip = (wide: number) => {
        const v: number[] = []
        for (let i = 0; i < n; i++) {
          const [ax, ay] = pts[i], [bx, by] = pts[i + 1], d = Math.hypot(bx - ax, by - ay) || 1, w = wide * (1 - (i / n) * 0.5), nx = (-(by - ay) / d) * w, ny = ((bx - ax) / d) * w
          v.push(ax + nx, ay + ny, 3, ax - nx, ay - ny, 3, bx + nx, by + ny, 3, bx + nx, by + ny, 3, ax - nx, ay - ny, 3, bx - nx, by - ny, 3)
        }
        return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(v, 3))
      }
      const made = [[0.3, 0.35, 0], [0.12, 0.8, 0.35], [0.05, 1, 1]].map(([w, strong, white]) => { const m = new Mesh(strip(w), new MeshBasicMaterial({ color: tint(c, white), transparent: true, depthWrite: false, side: DoubleSide })); m.frustumCulled = false; add.add(m); return { m, strong } })
      return { late, made }
    }
    const bolts = [0, 0.07, 0.3, 0.38, 0.72].map(bolt), flash = flat(11, c); flash.position.set(at[0], at[1], 2.6); add.add(flash)
    return { add, at: (t) => {
      let lit = 0
      for (const { late, made } of bolts) { const s = t - late, a = s < 0 ? 0 : fade(1 - s / 0.26); lit = Math.max(lit, a); for (const { m, strong } of made) m.material.opacity = a * strong }
      flash.material.opacity = lit * 0.7
    } }
  },
  flames: (at, c) => bits(many(260, () => { const a = rnd(0, 7), r = rnd(0.6, 1.6); return { p: [at[0] + Math.cos(a) * r, at[1] + Math.sin(a) * r * 0.9 - 0.2, rnd(0.2, 1.4)], v: [rnd(-0.6, 0.6), rnd(2.5, 7), rnd(0.5, 2)], born: rnd(0, 1.5), life: rnd(0.45, 0.95), colour: tint(c, rnd(0, 0.35)) } }), 1.15, 0, 0.6, true, (k) => 0.55 * Math.sin(Math.PI * Math.min(1, k * 1.6 + 0.15)) * (1 - k) + 0.05 * (1 - k)),
  smoke: (at, c) => bits(many(70, () => { const a = rnd(0, 7), out = rnd(0.4, 2.4); return { p: [at[0] + Math.cos(a) * 0.8, at[1] + Math.sin(a) * 0.8, rnd(0.3, 1.2)], v: [Math.cos(a) * out, Math.sin(a) * out + 1, 0.6], born: rnd(0, 0.9), life: rnd(0.9, 1.5), colour: c.clone().multiplyScalar(rnd(0.55, 1)) } }), 2.1, 0, 0.9, false, (k) => 0.3 * Math.sin(Math.PI * k)),
  glow: (at, c) => {
    const add = new Group(), wide = flat(9, c), near = flat(5, tint(c, 0.5)); wide.position.set(at[0], at[1], 0.05); near.position.set(at[0], at[1], 0.07); add.add(wide, near)
    return { add, at: (t) => { const a = fade(t / 0.2) * (0.75 + 0.25 * Math.sin(t * 7)); wide.material.opacity = a * 0.8; near.material.opacity = a } }
  },
}

/** Set some off around a die that has landed at `at`. */
export function setOff(kinds: DiceEffect[], at: V3, colour: string, fov: number): Effect & { close: () => void } {
  zoom = 1 / Math.tan((fov * Math.PI) / 360)
  const all = kinds.map((k) => MAKE[k](at, new Color(colour))), add = new Group()
  for (const e of all) { add.add(e.add); e.at(0) }
  return { add, at: (t) => all.forEach((e) => e.at(t)), close: () => add.traverse((o) => { if (o instanceof Mesh || o instanceof Points) { o.geometry.dispose(); o.material.dispose() } }) }
}
