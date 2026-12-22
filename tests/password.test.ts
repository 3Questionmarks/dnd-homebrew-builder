import { expect, it } from 'vitest'
import { CELLS, makePassword, makeSteps, STEPS } from '../src/online/password'

it('makes passwords in four groups, different each time', () => {
  const a = makePassword()
  expect(a).toMatch(/^([a-z2-9]{4}-){3}[a-z2-9]{4}$/)
  expect(makePassword()).not.toBe(a)
})

it('each disclaimer step has one right button among others, in places that change', () => {
  for (let n = 0; n < 500; n++) {
    const steps = makeSteps()
    expect(steps).toHaveLength(STEPS)
    expect(new Set(steps.map((s) => s.word)).size).toBe(STEPS)
    let last = -1
    for (const s of steps) {
      expect(s.buttons.filter((b) => b.label === s.word)).toHaveLength(1)
      expect(s.buttons).toHaveLength(6)
      expect(new Set(s.buttons.map((b) => b.label)).size).toBe(6)
      expect(new Set(s.buttons.map((b) => b.cell)).size).toBe(6)
      expect(s.buttons.every((b) => b.cell >= 0 && b.cell < CELLS)).toBe(true)
      const cell = s.buttons.find((b) => b.label === s.word)!.cell
      expect(cell).not.toBe(last)
      last = cell
    }
  }
})
