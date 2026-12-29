import { describe, it, expect } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { newCharacter } from '../src/state'
import { compute } from '../src/engine/compute'
import { meldedOf, tidyMelded } from '../src/engine/shape'
import type { Character } from '../src/engine/types'

const reg = buildRegistry()
const base = (): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), classId: 'wizard', level: 9,
  baseScores: { str: 10, dex: 18, con: 14, int: 16, wis: 10, cha: 10 },
  inventory: [{ uid: 'cloak', itemId: 'cloak_of_protection', qty: 1, equipped: true, attuned: true }] } as Character)

describe('a form that melds what is carried', () => {
  it('what was carried does nothing, what is got after works', () => {
    const c = tidyMelded({ ...base(), activeEffects: ['spell:polymorph~brown_bear'] }, reg)
    expect(c.settings?.melded).toEqual(['cloak'])
    expect(compute(c, reg).stat('ac')).toBe(11)
    const later = { ...c, inventory: [...c.inventory, { uid: 'ring', itemId: 'ring_of_protection', qty: 1, equipped: true, attuned: true }] }
    expect(meldedOf(later, reg)?.has('ring')).toBe(false)
    expect(compute(later, reg).stat('ac')).toBe(12)
  })
  it('forgets the list once the form ends', () => {
    const c = tidyMelded({ ...base(), activeEffects: ['spell:polymorph~brown_bear'] }, reg)
    const out = tidyMelded({ ...c, activeEffects: [] }, reg)
    expect(out.settings?.melded).toBeUndefined()
    expect(meldedOf(out, reg)).toBeUndefined()
  })
  it("a form's Initiative is its own, split into Dexterity and the rest", () => {
    const k = compute({ ...base(), activeEffects: ['spell:polymorph~mammoth'] } as Character, reg)
    expect(k.stat('initiative')).toBe(2)
    expect(k.explain('initiative').map((p) => p.amount)).toEqual([-1, 3])
  })
})
