import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { mismatches } from '../src/engine/campaignRules'
import { applySettings, patchSettings, pointCost, settingsOf } from '../src/engine/settings'
import type { Character, CharacterSettings, Registry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const plain = buildRegistry()
const inCampaign = (values: Partial<CharacterSettings>, required: string[], reg = plain): Registry => ({ ...reg, campaign: { name: 'Curse', values, required } })
const char = (settings: object = {}, more: Partial<Character> = {}): Character => ({ ...newCharacter(plain.rules.abilities.map((a) => a.id)), ownRules: true, settings: settings as CharacterSettings, ...more })

describe("a campaign's rules", () => {
  const reg = inCampaign({ options: { encumbrance: 'graded', encLightAt: 3, coinWeight: true }, hpMode: 'rolled' }, ['option.encumbrance'])
  it('required ones win, with their details, and the rest stay the character’s own', () => {
    const c = char({ options: { encumbrance: 'none', encLightAt: 9, coinWeight: false }, hpMode: 'manual' }), st = settingsOf(c, reg)
    expect(st.options).toMatchObject({ encumbrance: 'graded', encLightAt: 3, coinWeight: false })
    expect(st.hpMode).toBe('manual')
    expect(settingsOf(c, plain).options).toMatchObject({ encumbrance: 'none', encLightAt: 9 })
  })
  it('a detail the DM left alone is the default, not the character’s', () => {
    const bare = inCampaign({ options: { encumbrance: 'graded' } }, ['option.encumbrance'])
    expect(settingsOf(char({ options: { encLightAt: 99 } }), bare).options.encLightAt).toBe(settingsOf(char(), inCampaign({ options: { encumbrance: 'graded' } }, ['option.encumbrance'])).options.encLightAt)
  })
  it('are never written into the character', () => {
    const c = char({ options: { encumbrance: 'none', encLightAt: 9 } })
    for (const next of [applySettings(c, { ...settingsOf(c, reg), advancement: 'xp' }, reg), patchSettings(c, reg, { hpRolls: [4] })]) {
      expect(settingsOf(next, plain).options).toMatchObject({ encumbrance: 'none', encLightAt: 9 })
      expect(settingsOf(next, reg).options.encumbrance).toBe('graded')
    }
    expect(applySettings(c, { ...settingsOf(c, reg), advancement: 'xp' }, reg).settings!.advancement).toBe('xp')
  })
  it('reach formulas', () => {
    const r = inCampaign({ options: { coinWeight: true } }, ['option.coinWeight'])
    expect(compute(char({ options: { coinWeight: false } }), r).vars).toBeDefined()
    expect(settingsOf(char(), r).options.coinWeight).toBe(true)
  })
})

describe("a character that doesn't fit", () => {
  const say = (c: Character, reg: Registry, own = plain) => mismatches(c, settingsOf(c, reg), reg, own, pointCost)
  it('keeps its scores, even when settings are saved, and says what is wrong', () => {
    const reg = inCampaign({ abilityMethod: 'pointbuy' }, ['scores'])
    const c = char({}, { baseScores: { str: 18, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } })
    expect(say(c, reg)[0]).toMatch(/between 8 and 15/)
    expect(applySettings(c, { ...settingsOf(c, reg), advancement: 'xp' }, reg).baseScores.str).toBe(18)
    expect(say({ ...c, baseScores: { str: 15, dex: 15, con: 15, int: 15, wis: 8, cha: 8 } }, reg)[0]).toMatch(/cost 36 points/)
    expect(say({ ...c, baseScores: { str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 } }, reg)).toEqual([])
    expect(say(c, plain)).toEqual([])
  })
  it('names homebrew the DM has not approved', () => {
    const own = buildRegistry([{ name: 'x.yaml', text: 'kind: species\nname: Moon Elf\nid: moon_elf' }])
    expect(say(char({}, { speciesId: 'moon_elf' }), inCampaign({}, []), own)).toEqual(["Moon Elf is homebrew the DM hasn't approved for this campaign."])
    expect(say(char({}, { speciesId: 'moon_elf' }), inCampaign({}, [], own), own)).toEqual([])
  })
})

it("another player's sheet uses their standard rules, not this browser's", () => {
  expect(settingsOf({ ...char(), ownRules: false }, { ...plain, standard: { options: { coinWeight: true } } }).options.coinWeight).toBe(true)
})
