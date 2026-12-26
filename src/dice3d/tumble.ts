import { Body, type ContactEquation, ContactMaterial, ConvexPolyhedron, Material, Plane, Sphere, Vec3, World } from 'cannon-es'
import { between, LONGEST_STEPS, mostSteps, USUAL_PHYSICS, type DicePhysics } from '../engine/diceLook'
import { qAxis, qBetween, qMul, qTurn, readUp, shapeOf, turnsOnto, upSpot, type Q4, type Sides } from './shapes'

// Works out a whole throw before any of it is shown. The app has already decided every result, so each die is thrown for
// real, and then turned at the start by one of the turns that leave its shape looking the same, so that the right number
// ends up on top.

export interface Thrown {
  /** where the die is at each step: x, y, z and its turn (x, y, z, w) */
  path: Float32Array
  /** the step it has come to rest by */
  rest: number
}
/** A die hitting the table, its edge or another die. `force`: how fast it was going into it. */
export interface Hit { die: number; step: number; force: number }
export interface Throw { dice: Thrown[]; steps: number; hits: Hit[] }
export const STEP = 1 / 60
const /** how long before that they're brought down, and the highest they can fly */ ENDING = 50, HIGHEST = 9, FASTEST = 150, /** how much felt slows a rolling die, next to how hard it's pulled down */ GRIP = 0.12, SETTLED = 9, PERCHED = 20, USUAL_PULL = 55, SIZE = 7, ALL = 1, DIE = 2, EDGE = 4

const solids = new Map<Sides, ConvexPolyhedron>()
function solid(sides: Sides) {
  let s = solids.get(sides)
  if (!s) {
    const shape = shapeOf(sides)
    s = new ConvexPolyhedron({ vertices: shape.corners.map((c) => new Vec3(...c)), faces: shape.faces.map((f) => f.at) })
    s.collisionFilterGroup = DIE; s.collisionFilterMask = EDGE
    solids.set(sides, s)
  }
  return s
}

/** `half`: how far the table reaches each way from its middle. `spot`: which of the die's spots ends up on top.
 *  `physics`: the same for all of them, or one each. `natural`: they stop when they run out of speed, not after a set time. */
export function tumble(dice: { sides: Sides; spot: number }[], half: { x: number; y: number }, physics: DicePhysics | DicePhysics[] = USUAL_PHYSICS, natural = false, random = Math.random): Throw {
  const each = [physics].flat(), own = dice.map((_, i) => {
    const p = each[i % each.length], most = natural ? LONGEST_STEPS : mostSteps(p.time), ending = most - Math.min(ENDING, Math.round(most / 2))
    return {
      force: between(p.force, 0.15, 1, 3.5), spin: between(p.spin, 0, 1, 5), pull: between(p.weight, 9, USUAL_PULL, 250), most, ending,
      // when it starts to slow down, and how quickly
      free: natural ? Infinity : between(p.time, 5, 30, 110), slowing: between(p.time, 0.08, 0.016, 0.007),
      // for a longer roll than it'd have by itself, how long it's kept going
      going: !natural && p.time > 50 ? between(p.time, 0, 60, most - ENDING) : 0,
      onFelt: between(p.bounce, 0, 0.42, 0.95), onDice: between(p.bounce, 0, 0.6, 1),
      made: new Material(), touching: [] as ContactMaterial[],
    }
  })
  // each die is pulled down by its own weight below, and grips the felt by it
  const world = new World({ gravity: new Vec3(0, 0, 0), frictionGravity: new Vec3(0, 0, -USUAL_PULL) })
  world.allowSleep = false
  const felt = new Material('felt')
  own.forEach((a, i) => {
    const touch = (b: Material, friction: number, restitution: number) => { const c = new ContactMaterial(a.made, b, { friction, restitution }); world.addContactMaterial(c); return c }
    a.touching.push(touch(felt, (0.28 * a.pull) / USUAL_PULL, a.onFelt))
    for (const b of own.slice(i + 1)) { const c = touch(b.made, 0.05, (a.onDice + b.onDice) / 2); a.touching.push(c); b.touching.push(c) }
  })
  const wall = (x: number, y: number, turn: Q4) => {
    const b = new Body({ mass: 0, material: felt, position: new Vec3(x, y, 0) }), p = new Plane()
    p.collisionFilterGroup = EDGE; b.addShape(p); b.quaternion.set(...turn); world.addBody(b)
  }
  wall(0, 0, [0, 0, 0, 1])
  wall(-half.x, 0, qBetween([0, 0, 1], [1, 0, 0])); wall(half.x, 0, qBetween([0, 0, 1], [-1, 0, 0]))
  wall(0, -half.y, qBetween([0, 0, 1], [0, 1, 0])); wall(0, half.y, qBetween([0, 0, 1], [0, -1, 0]))

  // thrown as a handful from one side, towards the middle
  const from = random() < 0.5 ? -1 : 1, rows = Math.max(1, Math.min(dice.length, Math.floor((half.y * 2 - 1) / 2.7)))
  const spread = () => random() * 2 - 1
  const bodies = dice.map(({ sides }, i) => {
    const row = i % rows, line = Math.floor(i / rows)
    const x = from * (half.x - 1.5 - line * 2.6), y = (row - (rows - 1) / 2) * Math.min(2.7, (half.y * 2 - 3) / rows + 0.4)
    const b = new Body({ mass: 1, material: own[i].made, angularDamping: 0.12, linearDamping: 0.12 })
    b.addShape(solid(sides))
    // dice hit each other as balls: quick to work out, and none can come to rest leaning on another
    const ball = new Sphere(1.08); ball.collisionFilterGroup = ALL; ball.collisionFilterMask = ALL
    b.addShape(ball)
    b.position.set(Math.max(-half.x + 1.4, Math.min(half.x - 1.4, x)), y, 2.2 + random() * 2 + (line % 3) * 0.6)
    const q = [spread(), spread(), spread(), spread()], n = Math.hypot(...q) || 1
    b.quaternion.set(q[0] / n, q[1] / n, q[2] / n, q[3] / n)
    // hard enough to often reach the far edge, however wide the table is
    const speed = Math.min(FASTEST, Math.max(7 + half.x, half.x * 1.85) * (0.85 + random() * 0.3) * own[i].force)
    b.velocity.set(-from * speed, (spread() * 5 - y * 0.6) * own[i].force, -3 * random())
    const { spin } = own[i]
    b.angularVelocity.set(spread() * 14 * spin, -from * (12 + random() * 10) * spin, spread() * 10 * spin)
    world.addBody(b)
    return b
  })

  const longest = Math.max(...own.map((o) => o.most))
  const paths = dice.map(() => new Float32Array((longest + 1) * SIZE)), rest = dice.map(() => 0)
  const note = (step: number) => bodies.forEach((b, i) => paths[i].set([b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w], step * SIZE))
  note(0)
  let steps = longest, now = 0
  const hits: Hit[] = []
  bodies.forEach((b, i) => b.addEventListener('collide', ({ body, contact }: { body: Body; contact: ContactEquation }) => {
    // two dice are both told
    if (bodies.indexOf(body) < i) hits.push({ die: i, step: now, force: Math.abs(contact.getImpactVelocityAlongNormal()) })
  }))
  const still = dice.map(() => 0), perched = dice.map(() => 0), tipped = dice.map(() => 0)
  for (let s = 1; s <= longest; s++) {
    now = s
    bodies.forEach((b, i) => {
      if (b.type === Body.STATIC) return
      const o = own[i]
      // round dice would roll on for a long time
      b.angularDamping = b.linearDamping = s < o.free ? 0.15 : Math.min(0.85, 0.15 + (s - o.free) * o.slowing)
      if (natural) rub(b, GRIP * o.pull * STEP)
      if (s < o.going) keepGoing(b, 15 * Math.sqrt(o.force) * (1 - s / o.going))
      // one still bouncing when its time is nearly up comes down and stays down, rather than being stopped in the air
      if (s === o.ending) { o.pull = Math.max(o.pull, 90); o.touching.forEach((c) => { c.restitution = 0 }); b.velocity.z = Math.min(b.velocity.z, (1 - b.position.z) * Math.max(3, 60 / Math.max(6, o.most - o.ending - 14))) }
      // and none fly up past the camera, or hop once they're to stay down
      b.velocity.z = Math.min(b.velocity.z, Math.sqrt(2 * o.pull * Math.max(0, (s < o.ending ? HIGHEST : 1.3) - b.position.z)))
      b.force.z -= o.pull * b.mass
    })
    world.step(STEP)
    note(s)
    bodies.forEach((b, i) => {
      if (b.type === Body.STATIC) return
      // one that stops on an edge is tipped onto its nearest side below
      // down on the table: a light die is slow at the top of a bounce too
      const calm = b.velocity.length() < 1, down = b.position.z < 1.6, slow = calm && down && b.angularVelocity.length() < 1.6, flat = slow && upSpot(shapeOf(dice[i].sides), turnOf(b)).tilt < 0.12
      still[i] = slow ? still[i] + (flat ? 2 : 1) : 0
      // one that has come to rest on top of others is tipped off them, towards the middle, and after a few tries just put down
      perched[i] = !down && b.velocity.length() < 3 ? perched[i] + 1 : 0
      if (perched[i] > PERCHED && s < own[i].ending) {
        const way = Math.atan2(-b.position.y, -b.position.x) + spread()
        b.velocity.set(Math.cos(way) * 9, Math.sin(way) * 9, Math.sqrt(2.4 * own[i].pull)); perched[i] = 0
        if (++tipped[i] > 3) { own[i].ending = s + 1; own[i].most = Math.min(longest, s + ENDING) }
      }
      if (still[i] === 0) rest[i] = s
      // once it has settled it stays put
      if (still[i] >= SETTLED || s >= own[i].most) { still[i] = SETTLED; b.type = Body.STATIC; b.mass = 0; b.updateMassProperties(); b.velocity.setZero(); b.angularVelocity.setZero() }
    })
    if (still.every((n) => n >= SETTLED)) { steps = s; break }
  }

  return { steps, hits, dice: dice.map(({ sides, spot }, i) => {
    const shape = shapeOf(sides), path = paths[i].slice(0, (steps + 1) * SIZE), end = [...path.slice(steps * SIZE + 3)] as Q4
    const landed = upSpot(shape, end).spot
    // flat on the table, whatever's left of its wobble
    const flat = qMul(qBetween(qTurn(end, shape.spots[landed]), [0, 0, 1]), end)
    // of the turns that put the right number on top, the one that's easiest to read, then turned the rest of the way as it rolls
    const ways = turnsOnto(shape, spot, landed).map((t) => {
      const u = qTurn(qMul(flat, t), readUp(shape, spot))
      return { t, off: Math.atan2(u[0], u[1]) }
    }).sort((a, b) => Math.abs(a.off) - Math.abs(b.off))
    const { t, off } = ways[0], yaw = off + spread() * 0.22
    const lift = -Math.min(...shape.corners.map((c) => qTurn(flat, c)[2])), stop = Math.min(steps, rest[i] + 6), begin = Math.max(0, stop - 14)
    for (let s = 0; s <= steps; s++) {
      const o = s * SIZE, k = Math.min(1, s / Math.max(1, stop)), ease = k * k * (3 - 2 * k)
      let q = [...path.slice(o + 3, o + 7)] as Q4
      const l = Math.max(0, Math.min(1, (s - begin) / Math.max(1, stop - begin))), m = l * l * (3 - 2 * l)
      if (m > 0) { q = blend(q, flat, m); path[o + 2] += (lift - path[o + 2]) * m }
      path.set(qMul(qAxis([0, 0, 1], yaw * ease), qMul(q, t)), o + 3)
    }
    return { path, rest: stop }
  }) }
}

/** What rolling on felt costs a die: the same speed each step, and more the harder it's pulled down. */
function rub(b: Body, cost: number) {
  if (b.type === Body.STATIC || b.position.z > 1.6) return
  const slow = (v: Vec3) => v.scale(Math.max(0, 1 - cost / Math.max(cost, v.length())), v)
  const fall = b.velocity.z
  slow(b.velocity); b.velocity.z = fall; slow(b.angularVelocity)
}
/** Let a die on the table roll at least this fast, the way it's already going, rather than run out of speed. */
function keepGoing(b: Body, least: number) {
  const speed = Math.hypot(b.velocity.x, b.velocity.y)
  if (b.type === Body.STATIC || b.position.z > 1.6 || speed >= least || speed < 0.01) return
  const k = Math.min(least, speed + 0.6) / speed
  b.velocity.x *= k; b.velocity.y *= k
  // turning as a ball would, over the way it's going
  b.angularVelocity.x += (-b.velocity.y - b.angularVelocity.x) * 0.15; b.angularVelocity.y += (b.velocity.x - b.angularVelocity.y) * 0.15
}
const turnOf = (b: Body): Q4 => [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]
function blend(a: Q4, b: Q4, k: number): Q4 {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1
  const q = a.map((v, i) => v * (1 - k) + s * b[i] * k), n = Math.hypot(...q)
  return q.map((v) => v / n) as Q4
}
