import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { cardOf } from '../src/online/campaigns'
import { redactSheet, type View } from '../src/online/view'
import type { PartySheet } from '../src/online/campaigns'
import { newCharacter } from '../src/state'
import type { Character } from '../src/engine/types'

const reg = buildRegistry()
const at0 = (success: number, fail: number, on: boolean): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), classId: 'fighter', level: 3, hp: { current: 0, temp: 0 }, deathSaves: { success, fail }, settings: { options: { privateDeathSaves: on } } as Character['settings'] })

describe('private death saves', () => {
  it('show Stable as Dying on the card, and Dead as Dead', () => {
    expect(cardOf(at0(3, 0, false), reg).dying).toBe('Stable')
    const stable = cardOf(at0(3, 0, true), reg)
    expect([stable.dying, stable.effects.concat(stable.conditions).some((x) => /stable/i.test(x))]).toEqual(['Dying', false])
    expect(cardOf(at0(0, 3, true), reg).dying).toBe('Dead')
  })
  it("are hidden when the DM looks as a player, as the database hides them", () => {
    const s = { owner: 'ann', hidden: [], pictures: {}, data: { name: 'A', deathSaves: { success: 2, fail: 1 }, settings: { deathSavesHidden: true } } } as unknown as PartySheet, v: View = { player: 'bob', sees: {} }
    expect(redactSheet(s, 'a', v).data.deathSaves).toEqual({ success: 0, fail: 0 })
    expect(redactSheet({ ...s, data: { ...s.data, deathSaves: { success: 0, fail: 3 } } } as PartySheet, 'a', v).data.deathSaves).toEqual({ success: 0, fail: 3 })
  })
})
