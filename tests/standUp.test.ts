import { describe, expect, it } from 'vitest'
import { heal } from '../src/engine/casts'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { restore, revive } from '../src/engine/restore'
import { standUp } from '../src/engine/standUp'
import type { Character } from '../src/engine/types'
import { because } from '../src/engine/why'
import { newCharacter } from '../src/state'

const reg = buildRegistry()
const base = (p: Partial<Character> = {}): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), classId: 'fighter', level: 3, speciesId: 'human', hp: { current: 0, temp: 0 }, ...p })
const conds = (c: Character) => compute(c, reg).conditions.map((x) => x.id)
const dead = base({ deathSaves: { success: 0, fail: 3 } })

describe('coming round leaves you Prone', () => {
  it('after healing, being revived, Power Word Heal or Hit Points typed in', () => {
    expect(conds(heal(base(), 5, 30, reg))).toEqual(['prone'])
    expect(conds(revive(dead, 1, 30, reg))).toEqual(['prone'])
    expect(conds(heal(dead, 1, 30, reg))).toEqual(['prone'])
    expect(conds(restore(base(), reg.spells.power_word_heal, undefined, 9, reg, 30))).toEqual(['prone'])
    const typed = base(), up = because(typed, { ...typed, hp: { ...typed.hp, current: 7 } }, 'By hand')
    expect(conds(up)).toEqual(['prone'])
  })
  it("not when what brought you round gets you to your feet", () => {
    const rises = { ...reg.spells.power_word_heal, restores: { full: true, rises: true } }
    expect(conds(restore(base(), rises, undefined, 9, reg, 30))).toEqual([])
  })
  it('only when you were at 0', () => {
    const c = base({ hp: { current: 4, temp: 0 } })
    expect(conds(because(c, { ...c, hp: { ...c.hp, current: 9 } }, 'x'))).toEqual([])
  })
})

describe('Stand Up', () => {
  const prone = (p: Partial<Character> = {}) => base({ hp: { current: 10, temp: 0 }, conditions: ['prone'], turnBased: true, ...p })
  it('takes half your Speed and ends Prone', () => {
    const c = prone(), s = standUp(c, compute(c, reg), reg)!
    expect([s.why, s.cost]).toEqual(['', 15])
    const up = s.stand(c)
    expect([conds(up), up.turnUsed?.moved]).toEqual([[], 15])
  })
  it("needs the movement for it", () => {
    const c = prone({ turnUsed: { moved: 20 } })
    expect(standUp(c, compute(c, reg), reg)!.why).toMatch(/takes 15 ft of movement and you have 10 ft left/)
  })
  it('rounds half your Speed up to 5 ft', () => {
    const at = (speed: number) => { const c = prone({ statAdjust: { override: { speed } } }); return standUp(c, compute(c, reg), reg)!.cost }
    expect([at(5), at(25), at(30), at(35)]).toEqual([5, 15, 15, 20])
  })
  it("is what the fighter's features show too", () => {
    const c = prone({ classId: 'fighter', level: 5, statAdjust: { override: { speed: 25 } } })
    const sw = compute(c, reg).features.find((f) => f.feature.name === 'Tactical Shift')!
    expect(compute(c, reg).interp(sw.feature.short!)).toContain('15 feet')
  })
  it('costs half your Speed before a Dash', () => {
    const c = prone({ activeEffects: ['dashing'] })
    expect(standUp(c, compute(c, reg), reg)!.cost).toBe(15)
  })
  it("can't while something else keeps you down", () => {
    const c = base({ conditions: ['prone'] })
    expect(standUp(c, compute(c, reg), reg)!.why).toMatch(/Unconscious keeps you Prone/)
    const sleeping = prone({ conditions: ['prone', 'unconscious'] })
    expect(standUp(sleeping, compute(sleeping, reg), reg)!.why).toMatch(/Unconscious/)
  })
  it('costs no movement out of turn-based mode, and is nothing when not Prone', () => {
    const c = prone({ turnBased: false }), up = standUp(c, compute(c, reg), reg)!.stand(c)
    expect([conds(up), up.turnUsed?.moved]).toEqual([[], undefined])
    const s = base({ hp: { current: 10, temp: 0 } })
    expect(standUp(s, compute(s, reg), reg)).toBeUndefined()
  })
})
