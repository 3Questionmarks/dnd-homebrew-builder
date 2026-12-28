import { describe, expect, it } from 'vitest'
import { finish } from '../src/engine/busy'
import { tidyCasts } from '../src/engine/casts'
import { nowOf } from '../src/engine/clock'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { castRounds, dropLong, finishOut, isReady, keepCasting, keepStop, longCastOf, startLong, tidyLong } from '../src/engine/longCast'
import { queueOf } from '../src/engine/attunement'
import { newCharacter } from '../src/state'
import type { Character, Registry } from '../src/engine/types'

const reg = buildRegistry(), comp = (c: Character) => compute(c, reg), party = { ...reg, campaign: { ...reg.campaign, time: true } } as unknown as Registry
const base = (more: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), level: 5, classId: 'wizard', ...more })
const begin = (c: Character, r = reg) => startLong(c, comp(c), r, { spell: 'own:p', name: 'Prayer of Healing', rounds: 100 })
const nextTurn = (c: Character): Character => ({ ...c, turnUsed: {} })

describe('casting times', () => {
  it('count what takes more than an Action, and a Ritual 10 minutes more', () => {
    expect(castRounds(reg.spells.prayer_of_healing, false)).toBe(100)
    expect(castRounds(reg.spells.cure_wounds, false)).toBe(0)
    expect(castRounds(reg.spells.detect_magic, true)).toBe(100)
    expect(castRounds(reg.spells.alarm, true)).toBe(110)
  })
  it('take an Action each turn in a fight, with Concentration', () => {
    let c = begin(base({ turnBased: true, turnUsed: {} }))
    expect([longCastOf(c)?.done, c.concentratingOn?.name, c.activeEffects]).toEqual([1, 'Casting Prayer of Healing', ['concentrating']])
    expect(keepStop(c, comp(c))).toBe('Already cast this turn')
    expect(keepCasting(c, comp(c))).toBe(c)
    for (let i = 1; i < 100; i++) c = keepCasting(nextTurn(c), comp(c))
    expect(isReady(longCastOf(c)!)).toBe(true)
  })
  it('fail when Concentration ends, with nothing spent', () => {
    const c = begin(base({ turnBased: true, turnUsed: {} })), broken = tidyCasts({ ...c, activeEffects: [] })
    expect(longCastOf(tidyLong(broken))).toBeUndefined()
    expect(longCastOf(tidyLong(c))).toBeDefined()
  })
  it('pass the time on your own clock outside a fight', () => {
    const c = begin(base()), t = nowOf(c), done = finishOut(c, reg)
    expect([isReady(longCastOf(done)!), nowOf(done) - t]).toEqual([true, 600])
  })
  it('ask the party for the time with party time, and are ready once it has gone by', () => {
    const c = begin(base(), party), a = queueOf(c).find((x) => x.task?.kind === 'cast')!
    expect([a.name, a.need]).toEqual(['Casting Prayer of Healing', 600])
    expect(isReady(longCastOf(finish(c, a, reg))!)).toBe(true)
    const off = dropLong(c)
    expect([longCastOf(off), queueOf(off).length, off.concentratingOn, off.activeEffects]).toEqual([undefined, 0, undefined, []])
  })
})
