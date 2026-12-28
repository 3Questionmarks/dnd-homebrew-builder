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
  it('turns the jukebox off for every character but those with settings of their own', () => {
    const on = { ...newCharacter(ids), ownDisplay: false }, own = { ...newCharacter(ids), ownDisplay: true, settings: { jukebox: true } }
    expect(settingsOf(on, reg).jukebox).toBe(true)
    setStandardKind('display', { ...getStandard(), jukebox: false })
    expect([settingsOf(on, reg).jukebox, settingsOf(own, reg).jukebox]).toEqual([false, true])
  })
})

it('starts on the 2024 rules as written, with house rules off', () => {
  const st = settingsOf({ ...newCharacter(ids), ownRules: true, ownDisplay: true, settings: {} }, reg)
  expect(st.options).toMatchObject({
    originFeats: true, feats: true, advStacking: false, checkGates: true, critRule: 'normal', critFloorOn: false, tempHp: 'standard', speedMultiply: 'total',
    concentrationBreaks: true, concentrationDamage: 'all', concentrationDC: null, restHoursShort: 1, shortRestLimit: false, restHoursLong: 8, hitDiceRecovery: 'all',
    longRestWait: true, longRestWaitHours: 16, restHourly: false, fullRests: false, foodRule: false, exhaustionRule: 'r2024', noRestExhaustion: 'off',
    workDayHours: 8, workInRest: 0, studyInRest: 2, workNeeds: true, workTools: true, magicNeeds: 'both', helperLimit: 1, helperFade: false, craftPerDay: 10, itemTimes: false, craftCostPct: 50, scrollRule: 'r2024', trainRule: 'r2024', trainDays: 30, trainExpertise: false, trainerSkill: false, complications: false, equipSlots: 'rules', freeDrawing: false, attunement: true, attuneHours: null, unidentified: true, sameNameItems: false, ammunition: true, encumbrance: 'standard', carryBonusPct: 0, carryBonusLb: 0, coinWeight: true, sellPct: 50, sellAdjust: false,
  })
})
