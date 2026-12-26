import { expect, it } from 'vitest'
import { DICE_STYLES, diceLook, tableDice } from '../src/engine/diceLook'
import { packDice, readDice } from '../src/engine/diceShare'
import { roll } from '../src/engine/dice'
import { skinOf } from '../src/dice3d/skin'

const send = (x: unknown) => JSON.parse(JSON.stringify(x))
it('arrives as it was sent, in every style', () => {
  for (const [name, s] of DICE_STYLES) {
    const look = diceLook({ all: s, crit: { effects: ['flames'], colour: '#ff0000' } })
    const got = readDice({ dice: send(packDice([{ sides: 20, value: 20 }, { sides: 20, value: 3, dropped: true }], look, 'crit', (k) => skinOf(look, k, {}))) })!
    expect(got.dice).toEqual([{ sides: 20, value: 20 }, { sides: 20, value: 3, dropped: true }])
    expect(skinOf(got.look, 20, {}), name).toEqual(skinOf(look, 20, {}))
    expect(got.look.crit).toEqual({ effects: ['flames'], colour: '#ff0000' })
    expect(got.special).toBe('crit')
  }
})
it('leaves pictures out and keeps icons', () => {
  const look = diceLook({ faces: { 20: [{ from: 20, to: 20, icon: 'dieDragon' }, { from: 1, to: 1, img: 'abc' }] } })
  const sent = packDice([{ sides: 20, value: 1 }], look, undefined, (k) => skinOf(look, k, {}))
  expect(JSON.stringify(sent)).not.toContain('abc')
  expect(readDice({ dice: send(sent) })!.look.faces[20]).toEqual([{ from: 20, to: 20, icon: 'dieDragon' }])
})
it('is small enough for the database, however many dice there are', () => {
  const look = diceLook({ all: DICE_STYLES.at(-1)![1] })
  const dice = [4, 6, 8, 10, 12, 20, 100].flatMap((sides) => Array.from({ length: 40 }, () => ({ sides, value: sides })))
  expect(JSON.stringify(packDice(dice, look, 'crit', (k) => skinOf(look, k, {}))).length).toBeLessThan(5000)
})
it("doesn't trust what arrives", () => {
  for (const dice of [null, 5, 'x', [], {}, { dice: 'x' }, { dice: [[20, 21, 0], [20, 'a', 0], [1e9, 4, 0], null] }]) expect(readDice({ dice })).toBeNull()
  const got = readDice({ dice: { dice: [[6, 3, 0]], look: { own: { 6: { body: 'url(x)', finish: 'lava' } }, faces: { 6: 'x' }, crit: 5 }, special: 'other' } })!
  expect(got.dice).toEqual([{ sides: 6, value: 3 }]); expect(got.look.own[6]).toEqual({}); expect(got.special).toBeUndefined()
})
it('reads the dice out of the text when none were sent', () => {
  for (const f of ['2d6+3', '2d20kh1+5', '2d20kl1', '1d8+1d4', '4d6kh3']) {
    const r = roll(f, 'x'), got = readDice({ detail: `${f}\n${r.detail}` })
    expect(got?.dice.map((d) => [d.sides, d.value, !!d.dropped]).sort(), `${f}: ${r.detail}`).toEqual(r.dice!.map((d) => [d.sides, d.value, !!d.dropped]).sort())
  }
})
it('puts the effect on the d20 that counts', () => {
  const t = tableDice([{ sides: 20, value: 4, dropped: true }, { sides: 20, value: 20 }, { sides: 6, value: 6 }], 'crit')
  expect(t.map((d) => d.special)).toEqual([undefined, 'crit', undefined])
})
