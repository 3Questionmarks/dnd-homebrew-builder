import { expect, it } from 'vitest'
import { contrast } from '../src/ui/theme'
import { skinOf } from '../src/dice3d/skin'
import { DICE_KINDS, DEFAULT_PHYSICS, pickPhysics, USUAL_PHYSICS, DICE_STYLES, diceLook, markOn, tableDice } from '../src/engine/diceLook'
import { shownPictures } from '../src/online/engine'
import { dot, qTurn, SHAPES, shapeOf, upSpot, type Q4 } from '../src/dice3d/shapes'
import { tumble } from '../src/dice3d/tumble'

it.each(SHAPES)('builds a d%i with every number once and opposite sides adding up', (sides) => {
  const s = shapeOf(sides)
  expect(s.faces).toHaveLength(sides)
  expect([...s.numbers].sort((a, b) => a - b)).toEqual(Array.from({ length: sides }, (_, i) => i + 1))
  expect(s.turns).toHaveLength({ 4: 12, 6: 24, 8: 24, 10: 10, 12: 60, 20: 60 }[sides])
  if (sides > 4) s.spots.forEach((a, i) => expect(s.numbers[i] + s.numbers[s.spots.findIndex((b) => dot(a, b) < -0.999)]).toBe(sides + 1))
})

it('always lands on the results it was given, flat, still and on the table', () => {
  for (let n = 0; n < 40; n++) {
    const dice = Array.from({ length: 1 + (n % 12) }, (_, i) => { const sides = SHAPES[(i + n) % 6]; return { sides, spot: (n * 7 + i * 3) % sides } })
    const half = n % 2 ? { x: 13, y: 7 } : { x: 4, y: 7 }, t = tumble(dice, half)
    t.dice.forEach((d, i) => {
      const o = t.steps * 7, [x, y, z] = d.path.slice(o), q = [...d.path.slice(o + 3)] as Q4, shape = shapeOf(dice[i].sides)
      const up = upSpot(shape, q)
      expect(up.spot).toBe(dice[i].spot)
      expect(up.tilt).toBeLessThan(0.01)
      expect(Math.min(...shape.corners.map((c) => qTurn(q, c)[2] + z))).toBeCloseTo(0, 2)
      expect(Math.abs(x)).toBeLessThan(half.x + 0.5); expect(Math.abs(y)).toBeLessThan(half.y + 0.5)
    })
  }
})

it('shows real dice as themselves, a d100 as two d10s, and others on a shape that has their numbers', () => {
  const [d20, tens, ones, d3, big] = tableDice([{ sides: 20, value: 7, dropped: true }, { sides: 100, value: 100 }, { sides: 3, value: 2 }, { sides: 1000, value: 640 }])
  expect(d20).toMatchObject({ sides: 20, up: 7, dropped: true })
  expect([tens.labels[tens.up - 1], ones.labels[ones.up - 1]]).toEqual(['00', '0'])
  expect([d3.sides, d3.labels[d3.up - 1], d3.values]).toEqual([6, '2', undefined])
  expect(big.labels[big.up - 1]).toBe('640')
  expect(tableDice(Array.from({ length: 200 }, () => ({ sides: 6, value: 1 })))).toHaveLength(40)
})

it('keeps the usual d20 icons until they are changed, and saves pictures on dice online', () => {
  const look = diceLook({ faces: { 6: [{ from: 1, to: 5, img: 'imgA', orig: 'imgB', number: true }, { from: 3, to: 3, icon: 'dieStar' }] } })
  expect(markOn(look.faces[20], 20)?.icon).toBe('dieDragon')
  expect(markOn(look.faces[20], 1)?.icon).toBe('dieSkull')
  expect(markOn(diceLook({ faces: { 20: [] } }).faces[20], 20)).toBeUndefined()
  expect([1, 3, 5, 6].map((n) => markOn(look.faces[6], n)?.img ?? markOn(look.faces[6], n)?.icon)).toEqual(['imgA', 'dieStar', 'imgA', undefined])
  expect(shownPictures({ settings: { dice: look } })).toEqual(['imgA'])
  expect(shownPictures({ standard: { dice: look } })).toEqual(['imgA'])
})

it('has styles that name real colours, and lets every kind of die share one', () => {
  for (const [name, skin] of DICE_STYLES) for (const kind of DICE_KINDS) {
    const s = skinOf({ all: skin, own: {} }, kind, {})
    for (const c of [s.body, s.ink, s.edge, s.second]) expect(c, name).toMatch(/^#[\da-f]{6}$/i)
    expect(contrast(s.body, s.ink), `${name}: numbers against the die`).toBeGreaterThan(4)
    if (s.pattern !== 'plain') expect(contrast(s.second, s.ink), `${name}: numbers against the pattern`).toBeGreaterThan(2)
    expect(s).toEqual(skinOf({ all: skin, own: {} }, '6', {}))
  }
})

it('lands on its results whatever the physics, and in time', () => {
  const ends = [0, 100], all = ends.flatMap((force) => ends.flatMap((bounce) => ends.flatMap((spin) => ends.flatMap((weight) => ends.map((time) => ({ force, bounce, spin, weight, time }))))))
  let high = 0
  for (const [n, physics] of all.entries()) {
    const dice = SHAPES.map((sides, i) => ({ sides, spot: (n * 7 + i) % sides })), half = [{ x: 4, y: 7 }, { x: 13, y: 7 }, { x: 42, y: 23 }][n % 3], t = tumble(dice, half, physics, n % 4 > 1)
    expect(t.steps).toBeLessThanOrEqual(1350); expect(t.hits.every((h) => h.step <= t.steps)).toBe(true)
    for (const d of t.dice) {
      for (let s = 0; s <= t.steps; s++) expect(d.path[s * 7 + 2]).toBeLessThan(10)
      if (d.path[(d.rest - 10) * 7 + 2] > 4) high++
    }
    t.dice.forEach((d, i) => {
      const o = t.steps * 7, [x, y, z] = d.path.slice(o), q = [...d.path.slice(o + 3)] as Q4, shape = shapeOf(dice[i].sides), up = upSpot(shape, q)
      expect(up.spot).toBe(dice[i].spot); expect(up.tilt).toBeLessThan(0.01)
      expect(Math.min(...shape.corners.map((c) => qTurn(q, c)[2] + z))).toBeCloseTo(0, 2)
      expect(Math.abs(x)).toBeLessThan(half.x + 0.6); expect(Math.abs(y)).toBeLessThan(half.y + 0.6)
    })
  }
  // they're down before they're laid flat, but for the odd one on top of a pile when there's no time to roll off it
  expect(high).toBeLessThanOrEqual(2)
})
it('is heard only when it touches something', () => {
  for (const physics of [USUAL_PHYSICS, { force: 100, bounce: 100, spin: 100, weight: 0, time: 100 }, { force: 0, bounce: 0, spin: 0, weight: 100, time: 0 }]) for (let n = 0; n < 10; n++) {
    const half = { x: 12, y: 6 }, t = tumble([{ sides: 20, spot: n }], half, physics)
    expect(t.hits.length).toBeGreaterThan(0)
    for (const h of t.hits.filter((x) => x.force > 1.5)) {
      // it was hit on the way from one step to the next
      const near = [h.step - 1, h.step].map((s) => { const [x, y, z] = t.dice[0].path.slice(s * 7); return Math.min(z, half.x - Math.abs(x), half.y - Math.abs(y)) })
      expect(Math.min(...near)).toBeLessThan(2)
    }
  }
})
it('moves as its physics say', () => {
  const run = (p: object) => {
    const out = { steps: 0, high: 0, far: 0, hits: 0, turn: 0 }, n = 24
    for (let k = 0; k < n; k++) {
      const t = tumble([{ sides: 20, spot: k % 20 }], { x: 13, y: 7 }, { ...USUAL_PHYSICS, ...p }), at = (s: number, j: number) => t.dice[0].path[s * 7 + j]
      out.steps += t.steps / n; out.hits += t.hits.filter((h) => h.force > 1.5).length / n
      // the highest it gets after first touching the table
      let top = 0; for (let s = (t.hits[0]?.step ?? 0) + 3; s < t.steps; s++) top = Math.max(top, at(s, 2)); out.high += top / n
      for (let s = 1; s <= t.steps; s++) out.far += Math.hypot(at(s, 0) - at(s - 1, 0), at(s, 1) - at(s - 1, 1)) / n
      for (let s = 1; s <= 8; s++) out.turn += Math.acos(Math.min(1, Math.abs([3, 4, 5, 6].reduce((a, j) => a + at(s, j) * at(s - 1, j), 0)))) / n
    }
    return out
  }
  expect(run({ time: 100 }).steps).toBeGreaterThan(600); expect(run({ time: 75 }).steps).toBeGreaterThan(250); expect(run({ time: 0 }).steps).toBeLessThan(60)
  expect(run({ bounce: 100 }).high).toBeGreaterThan(run({ bounce: 0 }).high * 1.2)
  expect(run({ force: 100 }).far).toBeGreaterThan(run({ force: 0 }).far * 1.5)
  expect(run({ spin: 100 }).turn).toBeGreaterThan(run({ spin: 0 }).turn * 2)
  expect(run({ weight: 0 }).high).toBeGreaterThan(run({ weight: 100 }).high)
})
it('reads physics from before there were any, or only one number each, and keeps every throw between the two', () => {
  expect(diceLook({ speed: 'slow' }).physics).toEqual(DEFAULT_PHYSICS)
  expect(diceLook({ physics: { bounce: 90, spin: [80, 20], weight: [-5, 400], time: ['x'] } as never }).physics).toEqual({ ...DEFAULT_PHYSICS, bounce: [90, 90], spin: [20, 80], weight: [0, 100] })
  const r = diceLook({ physics: { ...DEFAULT_PHYSICS, force: [10, 30] } }).physics, all = Array.from({ length: 200 }, () => pickPhysics(r))
  expect(all.every((p) => p.force >= 10 && p.force <= 30 && p.bounce === 50)).toBe(true)
  expect(Math.max(...all.map((p) => p.force)) - Math.min(...all.map((p) => p.force))).toBeGreaterThan(10)
})
it('dice left to themselves stop when they run out of speed', () => {
  const run = (p: object, count = 1) => { const all = Array.from({ length: 16 }, () => tumble(Array.from({ length: count }, (_, i) => ({ sides: SHAPES[i % 6], spot: 0 })), { x: 19, y: 10 }, { ...USUAL_PHYSICS, ...p }, true).steps); return all.reduce((a, b) => a + b) / all.length }
  expect(run({ force: 100 })).toBeGreaterThan(run({ force: 0 }) * 1.2)
  expect(run({ weight: 0 })).toBeGreaterThan(run({ weight: 100 }) * 2)
  expect(run({ bounce: 100 })).toBeGreaterThan(run({ bounce: 0 }) * 1.3)
  // the time that's set makes no difference, and a crowd of dice doesn't get stuck on itself
  expect(Math.abs(run({ time: 0 }) / run({ time: 100 }) - 1)).toBeLessThan(0.35)
  expect(run({}, 40)).toBeLessThan(500)
})
/** The same random numbers every time, from this seed. */
function seeded(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 }
}
it('gives each die in a throw its own physics', () => {
  const at = (force: number) => ({ ...USUAL_PHYSICS, force }), far = [0, 0]
  for (let k = 0; k < 20; k++) { const t = tumble([{ sides: 20, spot: 0 }, { sides: 20, spot: 1 }], { x: 30, y: 12 }, [at(0), at(80)]); t.dice.forEach((d, i) => { far[i] += Math.abs(d.path[d.path.length - 7] - d.path[0]) }) }
  expect(far[1]).toBeGreaterThan(far[0] * 2)
  // one can stop long before another. Now and then the long one stops early by chance, so this goes by the usual throw,
  // with the same random numbers each time
  const random = seeded(7), throws = Array.from({ length: 9 }, () => tumble([{ sides: 20, spot: 0 }, { sides: 20, spot: 1 }], { x: 30, y: 12 }, [{ ...USUAL_PHYSICS, time: 0 }, { ...USUAL_PHYSICS, time: 100 }], false, random))
  const rests = (i: number) => throws.map((t) => t.dice[i].rest).sort((a, b) => a - b)
  expect(rests(0).at(-1)).toBeLessThan(80); expect(rests(1)[4]).toBeGreaterThan(400)
  for (const t of throws) expect(upSpot(shapeOf(20), [...t.dice[0].path.slice(-4)] as Q4).spot).toBe(0)
})
it('throws hard enough to reach the edges, however wide the screen', () => {
  for (const x of [5, 12, 22, 42]) {
    let far = 0
    for (let k = 0; k < 20; k++) { const p = tumble([{ sides: 20, spot: k }], { x, y: 9 }).dice[0].path; far += Math.abs(p[p.length - 7] - p[0]) / 20 }
    expect(far).toBeGreaterThan(x * 0.9)
  }
})
