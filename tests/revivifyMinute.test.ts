import { describe, expect, it } from 'vitest'
import { passTime } from '../src/engine/clock'
import { buildRegistry } from '../src/engine/loader'
import { deadFor, kill, restore, tidyDied } from '../src/engine/restore'
import { cardOf } from '../src/online/campaigns'
import { newCharacter } from '../src/state'
import type { Character } from '../src/engine/types'

const reg = buildRegistry([])
const make = (): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), ownRules: true, level: 5 })
const revivify = (c: Character) => restore(c, reg.spells.revivify, undefined, 3, reg, 40)
const died = () => tidyDied(kill(make()), reg)

describe('Revivify', () => {
  it('notes the time of death, and forgets it once alive', () => {
    const c = died()
    expect(c.settings?.diedAt).toBeDefined()
    expect(deadFor(passTime(c, 30, reg), reg)).toBe(30)
    expect(tidyDied(revivify(c), reg).settings?.diedAt).toBeUndefined()
  })
  it('works within a minute of death, and not after', () => {
    expect(revivify(passTime(died(), 60, reg)).hp.current).toBe(1)
    const late = passTime(died(), 66, reg)
    expect(revivify(late)).toBe(late)
    // Raise Dead has no such limit here
    expect(restore(late, reg.spells.raise_dead, undefined, 5, reg, 40).hp.current).toBe(1)
  })
  it("works when the time of death isn't known", () => {
    expect(revivify(passTime(kill(make()), 600, reg)).hp.current).toBe(1)
  })
  it('puts how long on the party card', () => {
    expect(cardOf(passTime(died(), 12, reg), reg)).toMatchObject({ dying: 'Dead', deadFor: 12 })
  })
})
