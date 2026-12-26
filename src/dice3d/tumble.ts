import { Body, type ContactEquation, ContactMaterial, ConvexPolyhedron, Material, Plane, Sphere, Vec3, World } from 'cannon-es'
import { between, mostSteps, USUAL_PHYSICS, type DicePhysics } from '../engine/diceLook'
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
const /** how long before that they're brought down, and the highest they can fly */ ENDING = 50, HIGHEST = 9, FASTEST = 150, SETTLED = 9, SIZE = 7, ALL = 1, DIE = 2, EDGE = 4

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

/** `half`: how far the table reaches each way from its middle. `spot`: which of the die's spots ends up on top. */
export function tumble(dice: { sides: Sides; spot: number }[], half: { x: number; y: number }, physics: DicePhysics = USUAL_PHYSICS, random = Math.random): Throw {
  const force = between(physics.force, 0.15, 1, 3.5), spin = between(physics.spin, 0, 1, 5), most = mostSteps(physics.time), ending = most - Math.min(ENDING, Math.round(most / 2))
  // when they start to slow down, and how quickly
  const free = between(physics.time, 5, 30, 110), slowing = between(physics.time, 0.08, 0.016, 0.007)
  // for a longer roll than they'd have by themselves, how long they're kept going
  const going = physics.time > 50 ? between(physics.time, 0, 60, most - ENDING) : 0
  const pull = between(physics.weight, 9, 55, 250)
  const world = new World({ gravity: new Vec3(0, 0, -pull) })
  world.allowSleep = false
  const felt = new Material('felt'), bone = new Material('bone')
  const touching = [new ContactMaterial(felt, bone, { friction: 0.28, restitution: between(physics.bounce, 0, 0.42, 0.95) }), new ContactMaterial(bone, bone, { friction: 0.05, restitution: between(physics.bounce, 0, 0.6, 1) })]
  touching.forEach((c) => world.addContactMaterial(c))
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
    const b = new Body({ mass: 1, material: bone, angularDamping: 0.12, linearDamping: 0.12 })
    b.addShape(solid(sides))
    // dice hit each other as balls: quick to work out, and none can come to rest leaning on another
    const ball = new Sphere(1.08); ball.collisionFilterGroup = ALL; ball.collisionFilterMask = ALL
    b.addShape(ball)
    b.position.set(Math.max(-half.x + 1.4, Math.min(half.x - 1.4, x)), y, 2.2 + random() * 2 + (line % 3) * 0.6)
    const q = [spread(), spread(), spread(), spread()], n = Math.hypot(...q) || 1
    b.quaternion.set(q[0] / n, q[1] / n, q[2] / n, q[3] / n)
    // hard enough to often reach the far edge, however wide the table is
    const speed = Math.min(FASTEST, Math.max(7 + half.x, half.x * 1.85) * (0.85 + random() * 0.3) * force)
    b.velocity.set(-from * speed, (spread() * 5 - y * 0.6) * force, -3 * random())
    b.angularVelocity.set(spread() * 14 * spin, -from * (12 + random() * 10) * spin, spread() * 10 * spin)
    world.addBody(b)
    return b
  })

  const paths = dice.map(() => new Float32Array((most + 1) * SIZE)), rest = dice.map(() => 0)
  const note = (step: number) => bodies.forEach((b, i) => paths[i].set([b.position.x, b.position.y, b.position.z, b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w], step * SIZE))
  note(0)
  let steps = most, now = 0
  const hits: Hit[] = []
  bodies.forEach((b, i) => b.addEventListener('collide', ({ body, contact }: { body: Body; contact: ContactEquation }) => {
    // two dice are both told
    if (bodies.indexOf(body) < i) hits.push({ die: i, step: now, force: Math.abs(contact.getImpactVelocityAlongNormal()) })
  }))
  const still = dice.map(() => 0)
  for (let s = 1; s <= most; s++) {
    // round dice would roll on for a long time
    const drag = s < free ? 0.15 : Math.min(0.85, 0.15 + (s - free) * slowing)
    bodies.forEach((b) => { b.angularDamping = drag; b.linearDamping = drag })
    now = s
    if (s < going) bodies.forEach((b) => keepGoing(b, 15 * Math.sqrt(force) * (1 - s / going)))
    // any still bouncing when time is nearly up come down and stay down, rather than being stopped in the air
    if (s === ending) { world.gravity.z = -Math.max(pull, 90); touching.forEach((c) => { c.restitution = 0 }); bodies.forEach((b) => { b.velocity.z = Math.min(b.velocity.z, (1 - b.position.z) * Math.max(3, 60 / Math.max(6, most - ending - 14))) }) }
    // and none fly up past the camera, or hop once they're to stay down
    bodies.forEach((b) => { b.velocity.z = Math.min(b.velocity.z, Math.sqrt(2 * -world.gravity.z * Math.max(0, (s < ending ? HIGHEST : 1.3) - b.position.z))) })
    world.step(STEP)
    note(s)
    bodies.forEach((b, i) => {
      if (b.type === Body.STATIC) return
      // one that stops on an edge is tipped onto its nearest side below
      // down on the table: a light die is slow at the top of a bounce too
      const slow = b.position.z < 1.6 && b.velocity.length() < 1 && b.angularVelocity.length() < 1.6, flat = slow && upSpot(shapeOf(dice[i].sides), turnOf(b)).tilt < 0.12
      still[i] = slow ? still[i] + (flat ? 2 : 1) : 0
      if (still[i] === 0) rest[i] = s
      // once it has settled it stays put
      else if (still[i] >= SETTLED) { b.type = Body.STATIC; b.mass = 0; b.updateMassProperties(); b.velocity.setZero(); b.angularVelocity.setZero() }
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
