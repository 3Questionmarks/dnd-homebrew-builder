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
    expect(restore(late, reg.spells.raise_dead, undefined, 5, reg, 40).hp.current).toBe(1)
  })
  it('gives the others the limits their text says', () => {
    const day = 86400, year = 365 * day, cast = (c: Character, id: string, level: number) => restore(c, reg.spells[id], undefined, level, reg, 40).hp.current !== 0
    const after = (s: number) => passTime(died(), s, reg)
    expect([cast(after(10 * day), 'raise_dead', 5), cast(after(10 * day + 6), 'raise_dead', 5), cast(after(10 * day + 6), 'reincarnate', 5)]).toEqual([true, false, false])
    expect([cast(after(100 * year), 'resurrection', 7), cast(after(100 * year + day), 'resurrection', 7)]).toEqual([true, false])
    expect([cast(after(200 * year), 'true_resurrection', 9), cast(after(200 * year + day), 'true_resurrection', 9)]).toEqual([true, false])
  })
  it("works when the time of death isn't known", () => {
    expect(revivify(passTime(kill(make()), 600, reg)).hp.current).toBe(1)
  })
  it('puts how long on the party card', () => {
    expect(cardOf(passTime(died(), 12, reg), reg)).toMatchObject({ dying: 'Dead', deadFor: 12 })
  })
})
