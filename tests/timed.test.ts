import { describe, expect, it } from 'vitest'
import { durLeft, durOf, tickTimed } from '../src/engine/timed'
import type { Character } from '../src/engine/types'

describe('timed modifiers', () => {
  it('counts down on turns and rests and removes what runs out', () => {
    const c = {
      statAdjust: { others: { ac: [{ amount: 2, note: 'Shield of Faith', dur: durOf(10, 'minute') }, { amount: 1, note: 'forever' }] }, override: { speed: 40 }, overrideDur: { speed: durOf(2, 'round') } },
      abilityAdjust: { others: { str: [{ amount: 2, note: 'Elixir', dur: durOf(3, 'day') }] } },
    } as unknown as Character
    let t = tickTimed(c, { rounds: 1 }).char
    expect(t.statAdjust!.overrideDur!.speed.left).toBe(1)
    const r = tickTimed(t, { rounds: 1 })
    expect(r.char.statAdjust!.override!.speed).toBeNull()
    expect(r.gone).toContain('the set value on speed')
    t = tickTimed(r.char, { rounds: 600 }).char
    expect(t.statAdjust!.others!.ac.map((m) => m.note)).toEqual(['forever'])
  })
  it('days follow the clock, however the time is cut up', () => {
    let c = { abilityAdjust: { others: { str: [{ amount: 2, note: 'Elixir', dur: durOf(3, 'day') }] } } } as unknown as Character
    const left = () => c.abilityAdjust!.others!.str[0]?.dur
    expect(durLeft(left()!)).toBe('3 days left')
    c = tickTimed(c, { rounds: 4800 }).char; expect(durLeft(left()!)).toBe('2 days 16 hr left')
    for (let i = 0; i < 38400 - 600; i += 7) c = tickTimed(c, { rounds: Math.min(7, 38400 - 600 - i) }).char
    expect(durLeft(left()!)).toBe('1 hr left')
    c = tickTimed(c, { rounds: 599 }).char; expect(left()).toBeDefined()
    c = tickTimed(c, { rounds: 1 }).char; expect(left()).toBeUndefined()
  })
})
