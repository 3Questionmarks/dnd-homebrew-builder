import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { seedStandard, settingsOf } from '../src/engine/settings'
import { getStandard, setStandardKind } from '../src/engine/standard'
import { newCharacter } from '../src/state'

const reg = buildRegistry([])
const ids = reg.rules.abilities.map((a) => a.id)

describe('standard settings', () => {
  it('seeds from the active character and gives differing characters their own copy', () => {
    const a = { ...newCharacter(ids), settings: { units: 'metric' as const, hpMode: 'rolled' as const } }
    const b = { ...newCharacter(ids), settings: { units: 'metric' as const, hpMode: 'rolled' as const } }
    const c = newCharacter(ids)
    const [a2, b2, c2] = seedStandard([a, b, c], a, reg)
    expect(getStandard()?.units).toBe('metric')
    expect(a2.ownRules).toBe(false); expect(b2.ownRules).toBe(false)
    expect(c2.ownRules).toBe(true); expect(c2.ownDisplay).toBe(true)
    expect(settingsOf(c2, reg).hpMode).not.toBe('rolled')
  })
  it('characters on the standard follow it; own copies and character values do not', () => {
    const on = { ...newCharacter(ids), ownRules: false, ownDisplay: false, settings: { xp: 300 } }
    const own = { ...newCharacter(ids), ownRules: true, ownDisplay: false, settings: { hpMode: 'manual' as const } }
    setStandardKind('rules', { hpMode: 'rolled', xp: 9999 })
    expect(settingsOf(on, reg).hpMode).toBe('rolled')
    expect(settingsOf(on, reg).xp).toBe(300)
    expect(settingsOf(own, reg).hpMode).toBe('manual')
    expect(settingsOf(on, reg).units).toBe('metric') // display part kept
  })
})
