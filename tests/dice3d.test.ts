import { expect, it } from 'vitest'
import { contrast } from '../src/ui/theme'
import { skinOf } from '../src/dice3d/skin'
import { DICE_KINDS, DICE_STYLES, diceLook, markOn, tableDice } from '../src/engine/diceLook'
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
