// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { effectDef, oneMore, timesOn } from '../src/engine/effects'
import { buildRegistry } from '../src/engine/loader'
import { newTurn } from '../src/engine/turns'
import type { Character } from '../src/engine/types'
import { newCharacter } from '../src/state'
import { STD_ACTIONS, useActs, type Act } from '../src/ui/acts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const reg = buildRegistry()
const char = (p: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), hp: { current: 10, temp: 0 }, ...p })
const speed = (activeEffects: string[], options = {}) => { const c = char({ activeEffects }); return compute({ ...c, settings: { ...c.settings, options: { ...c.settings?.options, ...options } } } as Character, reg).stat('speed') }

/** A sheet's actions, as they are after each one taken. */
function sheet(c: Character) {
  const box = { char: c, said: [] as string[], acts: undefined as unknown as ReturnType<typeof useActs> }
  const roller = { mode: 'normal', push: () => {}, roll: () => {}, last: () => undefined } as never
  const Sheet = () => {
    box.acts = useActs({ char: box.char, comp: compute(box.char, reg), reg, roller, onRoll: () => {}, say: (t) => { box.said.push(t) }, update: (f) => { box.char = f(box.char) } })
    return null
  }
  const root = createRoot(document.createElement('div')), draw = () => act(() => root.render(createElement(Sheet)))
  draw()
  return { box, common: (n: string, k: 'action' | 'bonus' = 'action') => box.acts.common(n, k), own: (n: string): Act => { const a = compute(box.char, reg).actions.find((x) => x.feature.feature.name === n)!; return box.acts.own(a, a.type === 'other' ? undefined : a.type) }, go: (f?: () => void) => { act(() => f!()); draw() } }
}

describe('Dash', () => {
  it('adds your Speed again each time', () => {
    expect([[], ['dashing'], ['dashing', 'dashing#2'], ['dashing', 'dashing#2', 'dashing#3']].map((x) => speed(x))).toEqual([30, 60, 90, 120])
  })
  it('adds the Speed other effects have made of it', () => {
    expect(speed(['hasted', 'dashing', 'dashing#2'])).toBe(180)
    expect(speed(['hasted', 'dashing', 'dashing#2'], { speedMultiply: 'base' })).toBe(120)
  })
  it('is one effect, counted', () => {
    expect(oneMore([], 'dashing')).toBe('dashing')
    expect(oneMore(['dashing', 'dashing#3'], 'dashing')).toBe('dashing#2')
    expect(timesOn(['dashing', 'hasted', 'dashing#2'], 'dashing')).toHaveLength(2)
    expect(effectDef(reg, 'dashing#2')?.name).toBe('Dashing')
    expect(effectDef(reg, 'dodging#2')).toBeUndefined()
  })
  it('spends an action each time, and stops when there are none', () => {
    const s = sheet(char({ turnBased: true }))
    s.go(s.common('Dash').use); s.go(s.common('Dash', 'bonus').use)
    expect(s.box.char.activeEffects).toEqual(['dashing', 'dashing#2'])
    expect(Object.values(s.box.char.turnUsed!).filter(Boolean)).toHaveLength(2)
    s.go(s.common('Dash').use)
    expect(s.box.char.activeEffects).toHaveLength(2)
    expect(s.box.said.at(-1)).toContain('no Actions left')
    s.go(s.common('Dash').end)
    expect(s.box.char.activeEffects).toEqual(['dashing'])
  })
  it('all ends with the turn', () => expect(newTurn(char({ turnBased: true, activeEffects: ['dashing', 'dashing#2', 'hasted'] }), reg).activeEffects).toEqual(['hasted']))
  it('of an Orc spends a use each time', () => {
    const s = sheet(char({ speciesId: 'orc' }))
    s.go(s.own('Adrenaline Rush').use); s.go(s.own('Adrenaline Rush').use)
    expect(s.box.char.resourcesUsed['Adrenaline Rush']).toBe(2)
    expect(s.own('Adrenaline Rush')).toMatchObject({ on: true, times: 2, none: true })
  })
})

describe('the other actions', () => {
  it('end when they are clicked again', () => {
    const s = sheet(char())
    s.go(s.common('Dodge').use); expect(s.common('Dodge')).toMatchObject({ on: true, end: undefined })
    s.go(s.common('Dodge').use); expect(s.box.char.activeEffects).toEqual([])
  })
  it('that change nothing here spend the action and say so', () => {
    const s = sheet(char({ turnBased: true }))
    s.go(s.common('Search').use)
    expect(s.common('Search').did).toBe(true)
    expect(s.box.said).toEqual(['Search: Action used'])
  })
  it('are all in the glossary', () => { for (const n of STD_ACTIONS) expect(reg.glossary[`action:${n.toLowerCase()}`]?.name).toBe(n) })
  it("can't be taken while Incapacitated", () => expect(sheet(char({ conditions: ['incapacitated'] })).common('Dash').why).toMatch(/Incapacitated/))
})
