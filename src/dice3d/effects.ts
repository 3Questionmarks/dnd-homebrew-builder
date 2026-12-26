import { AdditiveBlending, BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, NormalBlending, NotEqualStencilFunc, PlaneGeometry, Points, PointsMaterial, RingGeometry, type Texture } from 'three'
import { ON_TABLE, type DiceEffect } from '../engine/diceLook'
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

/** A picture drawn once and kept. */
function drawn(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  let made: Texture | undefined
  return () => { if (!made) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!); made = new CanvasTexture(c) } return made }
}
/** Light that's strongest along the middle and fades towards the top. */
const ray = drawn(64, 128, (g) => {
  const r = g.createLinearGradient(0, 0, 64, 0)
  r.addColorStop(0, '#fff0'); r.addColorStop(0.35, '#fff8'); r.addColorStop(0.5, '#ffff'); r.addColorStop(0.65, '#fff8'); r.addColorStop(1, '#fff0')
  g.fillStyle = r; g.fillRect(0, 0, 64, 128)
  const d = g.createLinearGradient(0, 0, 0, 128); d.addColorStop(0, '#0000'); d.addColorStop(0.7, '#000c'); d.addColorStop(0.94, '#000f'); d.addColorStop(1, '#0000')
  g.globalCompositeOperation = 'destination-in'; g.fillStyle = d; g.fillRect(0, 0, 64, 128)
})
const bubble = drawn(96, 96, (g) => {
  const r = g.createRadialGradient(48, 48, 20, 48, 48, 45)
  r.addColorStop(0, '#ffffff30'); r.addColorStop(0.75, '#ffffff70'); r.addColorStop(0.93, '#ffff'); r.addColorStop(1, '#fff0')
  g.fillStyle = r; g.fillRect(0, 0, 96, 96)
  g.fillStyle = '#ffff'; g.beginPath(); g.ellipse(33, 31, 9, 6, -0.7, 0, 7); g.fill()
})

/** From one point to another, how wide, and when it appears (0 to 1). */
interface Line { a: [number, number]; b: [number, number]; wide: number; born: number }
/** Lines on the table that appear one after another. `grown`: how many of them have, from 0 to 1. */
function lines(all: Line[], colour: Color, z: number, bright = true) {
  const sorted = [...all].sort((x, y) => x.born - y.born), v: number[] = []
  for (const { a: [ax, ay], b: [bx, by], wide } of sorted) {
    const d = Math.hypot(bx - ax, by - ay) || 1, nx = (-(by - ay) / d) * wide / 2, ny = ((bx - ax) / d) * wide / 2
    v.push(ax + nx, ay + ny, z, ax - nx, ay - ny, z, bx + nx, by + ny, z, bx + nx, by + ny, z, ax - nx, ay - ny, z, bx - nx, by - ny, z)
  }
  const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(v, 3))
  const mesh = new Mesh(g, new MeshBasicMaterial({ color: colour, transparent: true, depthWrite: false, side: DoubleSide, blending: bright ? AdditiveBlending : NormalBlending }))
  mesh.frustumCulled = false
  return { mesh, show: (grown: number, alpha: number) => { let n = sorted.findIndex((l) => l.born > grown); if (n < 0) n = sorted.length; g.setDrawRange(0, n * 6); mesh.material.opacity = alpha } }
}
const circle = (r: number, wide: number): Line[] => Array.from({ length: 72 }, (_, i) => { const p = (k: number): [number, number] => [Math.cos(k * Math.PI / 36) * r, Math.sin(k * Math.PI / 36) * r]; return { a: p(i), b: p(i + 1), wide, born: i / 72 } })
/** Letters of the oldest runic alphabet as straight strokes, in a box 2 wide and 4 high. */
const RUNES = ['0004 0422 0321', '0004 0424 2420', '0004 0322 2201', '1014 1422 1402', '2002 0224', '0004 2024 0223', '1014 0321', '1014 1304 1121', '0004 0413 1324 2420', '1014 1402 1422 1002 1022', '0004 0413 1304 1120 0211', '0024 0420 0004 2420'].map((r) => r.split(' ').map((s) => [...s].map(Number)))

const MAKE: Record<DiceEffect, (at: V3, colour: Color, over: boolean) => Effect> = {
  sparks: (at, c) => bits(many(170, () => { const a = rnd(0, 7), out = rnd(3, 17); return { p: at, v: [Math.cos(a) * out, Math.sin(a) * out, rnd(4, 15)], born: rnd(0, 0.1), life: rnd(0.6, 1.5), colour: tint(c, rnd(0, 0.7)) } }), 0.55, 16, 1.9, true, (k) => 1 - k * k),
  confetti: (at, c) => {
    const add = new Group(), hues = [c, tint(c, 0.6), ...['#e5484d', '#4a90e2', '#46b36b', '#f0c84a', '#b26be0'].map((x) => new Color(x))], shape = new PlaneGeometry(0.34, 0.2)
    const all = many(110, (i) => { const a = rnd(0, 7), out = rnd(2, 13); return { p: at, v: [Math.cos(a) * out, Math.sin(a) * out, rnd(8, 18)], born: rnd(0, 0.12), life: rnd(1.6, 2.3), colour: hues[i % hues.length] } })
    const papers = all.map((b) => { const m = new Mesh(shape, new MeshBasicMaterial({ color: b.colour, side: DoubleSide, transparent: true, depthWrite: false })); m.userData = { x: rnd(-9, 9), y: rnd(-9, 9), z: rnd(-4, 4) }; add.add(m); return m })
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
  frost: (at, c) => {
    const all: Line[] = [], turn = rnd(0, 1)
    // six arms, each with smaller ones at the same angle, as a snowflake has
    const arm = (x: number, y: number, way: number, long: number, wide: number, born: number, deep: number) => {
      const n = Math.max(3, Math.round(long * 4)), step = long / n
      for (let i = 0; i < n; i++) {
        const nx = x + Math.cos(way) * step, ny = y + Math.sin(way) * step
        all.push({ a: [x, y], b: [nx, ny], wide: wide * (1 - (i / n) * 0.75), born: born + (i * step) / 5 })
        x = nx; y = ny
        if (deep && i > n * 0.25 && i % 2 === 0) for (const side of [1, -1]) arm(x, y, way + side * (Math.PI / 3), (long - i * step) * rnd(0.35, 0.55), wide * 0.55, born + (i * step) / 5, deep - 1)
      }
    }
    for (let i = 0; i < 6; i++) arm(at[0], at[1], turn + (i * Math.PI) / 3, rnd(3.5, 4.4), 0.16, 0, 2)
    const ice = lines(all, tint(c, 0.35), 0.06), cold = flat(9, c), add = new Group()
    cold.position.set(at[0], at[1], 0.04)
    const snow = bits(many(60, () => { const a = rnd(0, 7), out = rnd(1, 7); return { p: at, v: [Math.cos(a) * out, Math.sin(a) * out, rnd(1, 5)], born: rnd(0, 0.5), life: rnd(1, 1.8), colour: tint(c, 0.8) } }), 0.3, 3, 1.6, true, (k) => Math.sin(Math.PI * Math.min(1, k + 0.2)))
    add.add(cold, ice.mesh, snow.add)
    return { add, at: (t) => { const out = fade((EFFECT_TIME - t) / 0.6); ice.show(t / 0.75, out * 0.95); cold.material.opacity = fade(t / 0.5) * out * 0.45; snow.at(t) } }
  },
  stars: (at, c) => {
    const add = new Group(), way = [0.55, 0.83] as const, points: number[] = []
    for (let i = 0; i < 5; i++) { const p = (k: number, r: number) => [Math.sin(k * Math.PI / 5) * r, Math.cos(k * Math.PI / 5) * r, 0]; points.push(0, 0, 0, ...p(2 * i, 1), ...p(2 * i - 1, 0.42), 0, 0, 0, ...p(2 * i + 1, 0.42), ...p(2 * i, 1)) }
    const shape = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3))
    const all = Array.from({ length: 16 }, (_, i) => {
      const a = rnd(0, 7), r = i ? rnd(1.8, 7) : 0, land = [at[0] + Math.cos(a) * r, at[1] + Math.sin(a) * r * 0.75] as const, size = rnd(0.28, 0.55), hue = tint(c, rnd(0.1, 0.6))
      // a tail that narrows and fades behind it
      const tail = new Mesh(new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-way[1] * size * 0.5, way[0] * size * 0.5, 0, way[1] * size * 0.5, -way[0] * size * 0.5, 0, way[0] * 4.5, way[1] * 4.5, 0], 3)), new MeshBasicMaterial({ color: hue, vertexColors: true, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending }))
      tail.geometry.setAttribute('color', new Float32BufferAttribute([1, 1, 1, 0.8, 1, 1, 1, 0.8, 1, 1, 1, 0], 4))
      const star = new Mesh(shape, new MeshBasicMaterial({ color: hue, transparent: true, depthWrite: false, side: DoubleSide })), halo = flat(size * 5, hue)
      tail.frustumCulled = false; add.add(tail, halo, star)
      return { tail, star, halo, land, size, born: i ? rnd(0.05, 1.2) : 0, spin: rnd(-4, 4) }
    })
    return { add, at: (t) => { for (const { tail, star, halo, land, size, born, spin } of all) {
      const s = (t - born) / 0.4, off = Math.max(0, 1 - s) * 13, after = Math.max(0, t - born - 0.4), x = land[0] + way[0] * off, y = land[1] + way[1] * off
      for (const m of [tail, star, halo]) { m.visible = s >= 0; m.position.set(x, y, 2.4) }
      star.rotation.z = spin * Math.min(t - born, 0.7); star.scale.setScalar(size * (1 + 0.7 * Math.sin(Math.PI * fade(after / 0.3))))
      const left = fade(1 - after / 0.75)
      tail.material.opacity = fade(1 - after / 0.18); star.material.opacity = left; halo.material.opacity = left * 0.7
    } } }
  },
  runes: (at, c) => {
    const add = new Group(), outer = new Group(), inner = new Group(), IN = 2.15, OUT = 3.1, n = RUNES.length
    const write = RUNES.flatMap((rune, i): Line[] => {
      const a = (i / n) * Math.PI * 2, size = 0.15, mid = (IN + OUT) / 2
      // upright when seen from the middle
      const p = (x: number, y: number): [number, number] => { const u = (x - 1) * size, v = mid + (y - 2) * size; return [Math.sin(a) * v + Math.cos(a) * u, Math.cos(a) * v - Math.sin(a) * u] }
      return rune.map(([ax, ay, bx, by]) => ({ a: p(ax, ay), b: p(bx, by), wide: 0.075, born: i / n }))
    })
    const star = Array.from({ length: 6 }, (_, i): Line => { const p = (k: number): [number, number] => [Math.cos((k * Math.PI) / 3) * IN, Math.sin((k * Math.PI) / 3) * IN]; return { a: p(i), b: p(i + 2), wide: 0.05, born: i / 6 } })
    const parts = [lines([...circle(OUT, 0.08), ...write], tint(c, 0.45), 0.07), lines([...circle(IN, 0.06), ...star], tint(c, 0.25), 0.07)], light = flat(9.5, c)
    outer.add(parts[0].mesh); inner.add(parts[1].mesh); add.add(light, outer, inner)
    for (const g of [outer, inner]) g.position.set(at[0], at[1], 0)
    light.position.set(at[0], at[1], 0.04)
    return { add, at: (t) => {
      const a = fade((EFFECT_TIME - t) / 0.5), flash = 0.75 + 0.25 * Math.cos(Math.max(0, t - 0.7) * 5)
      for (const p of parts) p.show(t / 0.7, a * flash)
      outer.rotation.z = -t * 0.35; inner.rotation.z = t * 0.6; light.material.opacity = fade(t / 0.7) * a * flash * 0.5
    } }
  },
  beam: (at, c, over) => {
    const add = new Group(), high = 15, base = flat(6.5, c)
    // its pool of light stays around the dice, and the beam lets the result show through
    base.userData.around = true
    const thin = over ? 0.45 : 1
    const beams = [[3.6, 0, 0.45], [2, 0.35, 0.6], [1, 0, 0.9]].map(([wide, white, strong]) => {
      const m = new Mesh(new PlaneGeometry(wide, high), new MeshBasicMaterial({ color: tint(c, white), map: ray(), transparent: true, depthWrite: false, blending: AdditiveBlending }))
      m.position.set(at[0], at[1] + high / 2 - 1.1, 0.08); add.add(m)
      return { m, strong }
    })
    base.scale.y = 0.6; base.position.set(at[0], at[1] - 0.3, 0.05)
    const motes = bits(many(70, () => ({ p: [at[0] + rnd(-1.3, 1.3), at[1] + rnd(-1, 1), rnd(0.2, 2)], v: [rnd(-0.2, 0.2), rnd(1.5, 4.5), 0], born: rnd(0.1, 1.5), life: rnd(0.6, 1.1), colour: tint(c, rnd(0.3, 0.9)) })), 0.28, 0, 0.3, true, (k) => Math.sin(Math.PI * k))
    add.add(base, motes.add)
    return { add, at: (t) => {
      const open = 1 - (1 - fade(t / 0.35)) ** 3, a = fade((EFFECT_TIME - t) / 0.6)
      beams.forEach(({ m, strong }, i) => { m.scale.x = Math.max(0.01, open * (0.94 + 0.06 * Math.sin(t * (5 + i * 2) + i))); m.material.opacity = a * strong * open * thin })
      base.material.opacity = open * a * 0.9; motes.at(t)
    } }
  },
  bubbles: (at, c) => {
    const add = new Group(), shape = new PlaneGeometry(1, 1)
    const all = Array.from({ length: 46 }, () => {
      const a = rnd(0, 7), r = rnd(0.5, 1.9), m = new Mesh(shape, new MeshBasicMaterial({ color: tint(c, rnd(0, 0.4)), map: bubble(), transparent: true, depthWrite: false }))
      add.add(m)
      return { m, x: at[0] + Math.cos(a) * r, y: at[1] + Math.sin(a) * r - 0.4, z: rnd(0.2, 2.5), size: rnd(0.2, 0.75), born: rnd(0, 1.4), life: rnd(0.55, 1), up: rnd(1.5, 3.8), sway: rnd(0, 7) }
    })
    const mist = flat(6, c); mist.position.set(at[0], at[1], 0.05); add.add(mist)
    return { add, at: (t) => {
      mist.material.opacity = fade(t / 0.4) * fade((EFFECT_TIME - t) / 0.6) * 0.4
      for (const b of all) {
        const k = (t - b.born) / b.life, pop = fade((k - 0.88) / 0.12)
        b.m.visible = k >= 0 && k <= 1; b.m.position.set(b.x + Math.sin(k * 6 + b.sway) * 0.18, b.y + b.up * k * b.life, b.z)
        b.m.scale.setScalar(b.size * (fade(k * 4) + pop * 0.6)); b.m.material.opacity = 0.9 * (1 - pop)
      }
    } }
  },
  cracks: (at, c) => {
    const all: Line[] = [], n = 11, arms: [number, number][][] = []
    for (let i = 0; i < n; i++) {
      let way = ((i + rnd(-0.3, 0.3)) / n) * Math.PI * 2, x = at[0], y = at[1]
      const long = rnd(4, 9), steps = Math.round(long * 1.6), pts: [number, number][] = [[x, y]], straight = way
      for (let j = 0; j < steps; j++) {
        way = straight + rnd(-0.45, 0.45); const d = long / steps, nx = x + Math.cos(way) * d, ny = y + Math.sin(way) * d
        all.push({ a: [x, y], b: [nx, ny], wide: 0.13 * (1 - j / steps) + 0.025, born: (j * d) / 9 })
        x = nx; y = ny; pts.push([x, y])
        if (j > 1 && Math.random() < 0.28) { const w = straight + (Math.random() < 0.5 ? 1 : -1) * rnd(0.5, 1), l = rnd(0.5, 1.6); all.push({ a: [x, y], b: [x + Math.cos(w) * l, y + Math.sin(w) * l], wide: 0.04, born: (j * d) / 9 + 0.1 }) }
      }
      arms.push(pts)
    }
    // pieces broken off between one crack and the next
    arms.forEach((p, i) => { const q = arms[(i + 1) % n]; for (const j of [2, 4, 7]) if (p[j] && q[j] && Math.random() < 0.8) all.push({ a: p[j], b: q[j], wide: 0.045, born: j / 14 + 0.1 }) })
    const dark = lines(all.map((l) => ({ ...l, wide: l.wide * 2.2 })), new Color('#000000'), 0.05, false), light = lines(all, c, 0.07, false), add = new Group()
    dark.mesh.position.set(0.04, -0.05, 0); add.add(dark.mesh, light.mesh)
    const dust = bits(many(50, () => { const a = rnd(0, 7), out = rnd(3, 11); return { p: at, v: [Math.cos(a) * out, Math.sin(a) * out, rnd(2, 8)], born: 0, life: rnd(0.4, 0.9), colour: tint(c, 0.2) } }), 0.3, 18, 2.4, false, (k) => 1 - k)
    add.add(dust.add)
    return { add, at: (t) => { const a = fade((EFFECT_TIME - t) / 0.7); dark.show(t / 0.16, a * 0.6); light.show(t / 0.16, a); dust.at(t) } }
  },
}

/** What the dice leave in the stencil wherever they're drawn. */
export const DIE_MARK = 1
/** Set some off around a die that has landed at `at`, each drawn over the ones before it, and over the dice or only around them. */
export function setOff(layers: (DiceEffect | 'die')[], at: V3, colour: (effect: DiceEffect) => string, fov: number): Effect & { close: () => void } {
  zoom = 1 / Math.tan((fov * Math.PI) / 360)
  const die = layers.indexOf('die'), kinds = layers.filter((k) => k !== 'die')
  const all = kinds.map((k, i) => MAKE[k](at, new Color(colour(k)), i >= die)), add = new Group()
  // three goes by the nearest group's order, so every group in an effect needs it
  all.forEach((e, i) => {
    e.add.traverse((o) => {
      if (o instanceof Group) { o.renderOrder = i + 1; return }
      if (!(o instanceof Mesh || o instanceof Points)) return
      // what flies about goes behind the dice as well as in front, but the rest is all drawn over them, or not at all
      const under = i < die || o.userData.around === true
      if (under || kinds[i] === 'beam' || ON_TABLE.includes(kinds[i])) o.material.depthTest = false
      if (under) { o.material.stencilWrite = true; o.material.stencilFunc = NotEqualStencilFunc; o.material.stencilRef = DIE_MARK }
    })
    add.add(e.add); e.at(0)
  })
  return { add, at: (t) => all.forEach((e) => e.at(t)), close: () => add.traverse((o) => { if (o instanceof Mesh || o instanceof Points) { o.geometry.dispose(); o.material.dispose() } }) }
}
