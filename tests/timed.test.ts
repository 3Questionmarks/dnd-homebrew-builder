import { describe, expect, it } from 'vitest'
import { durOf, REST_TICK, tickTimed } from '../src/engine/timed'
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
    t = tickTimed(r.char, REST_TICK.short).char
    expect(t.statAdjust!.others!.ac.map((m) => m.note)).toEqual(['forever'])
    t = tickTimed(t, REST_TICK.long).char
    expect(t.abilityAdjust!.others!.str[0].dur!.left).toBe(2)
    t = tickTimed(t, REST_TICK.full).char
    expect(t.abilityAdjust!.others!.str).toEqual([])
  })
})
