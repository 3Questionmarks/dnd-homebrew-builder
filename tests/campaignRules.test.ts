import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { allRules, groupOf, isShared, mismatches, optionRule, requiredRules, ruleName, rulesIn, RULE_GROUPS, takeRules } from '../src/engine/campaignRules'
import { applySettings, patchSettings, pointCost, settingsOf } from '../src/engine/settings'
import type { Character, CharacterSettings, Registry } from '../src/engine/types'
import { newCharacter } from '../src/state'
import { campaignRegistry, type Campaign } from '../src/online/campaigns'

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

describe('the rules page', () => {
  it('puts every option in a group, once, with its details under it', () => {
    const listed = RULE_GROUPS.flatMap((g) => g.cards.flatMap(([id]) => rulesIn(id, plain).flatMap(([, o]) => o.map((x) => x.id))))
    expect([...listed].sort()).toEqual(plain.rules.options!.map((o) => o.id).sort())
    expect(plain.rules.options!.filter((o) => groupOf(o) === 'other').map((o) => o.id)).toEqual([])
    expect(rulesIn('carrying', plain)[0][1].map((o) => o.id).slice(0, 2)).toEqual(['encumbrance', 'encLightAt'])
    expect(rulesIn('exhaustion', plain)[0][0]).toBe('exhaustion')
  })
  it('homebrew rules without a group still show', () => {
    const reg = { ...plain, rules: { ...plain.rules, options: [...plain.rules.options!, { id: 'mine', name: 'Mine' }, { id: 'odd', name: 'Odd', group: 'nope' }] } }
    expect(rulesIn('other', reg).map(([id]) => id)).toEqual(['option.mine', 'option.odd'])
    expect(allRules(reg)).toEqual(expect.arrayContaining(['option.mine', 'option.odd']))
  })
  it('requiring everything takes every rule from the campaign', () => {
    const all = allRules(plain)
    expect(new Set(all).size).toBe(all.length)
    for (const id of all) expect(ruleName(id, plain), id).not.toBe(id)
    const options = Object.fromEntries(plain.rules.options!.map((o) => [o.id, 'dm']))
    expect(takeRules({ options: {} } as never, { options } as never, all, plain).options).toEqual(options)
  })
})

it('lists sources first, then rules in the order they come up', () => {
  expect(RULE_GROUPS.map((g) => g.name)).toEqual(['Sources', 'Homebrew', 'Making a character', 'Dice and checks', 'Combat', 'Resting, food and Exhaustion', 'Downtime', 'Money and carrying', 'World'])
  expect(rulesIn('resting', plain).map(([id]) => id)).toEqual(['restHoursShort', 'shortRestLimit', 'restHoursLong', 'hitDiceRecovery', 'longRestWait', 'restHourly', 'fullRests'].map((x) => `option.${x}`))
})

describe('rules that are the same for everyone', () => {
  it('leaves only making a character and the dice to the DM', () => {
    expect(allRules(plain).filter((id) => !isShared(id, plain))).toEqual(['scores', 'hp', 'option.multiclass', 'option.originFeats', 'option.feats', 'dice'])
  })
  it('every rule says which kind it is', () => {
    for (const o of plain.rules.options!) if (!o.showIf && optionRule(o.id) === `option.${o.id}`) expect(typeof o.shared, `${o.id} needs shared: true or false in rules.yaml`).toBe('boolean')
  })
  const camp = (full?: Campaign['full']) => ({ id: `c${Math.random()}`, name: 'Curse', full }) as Campaign
  const full = (required: string[]) => camp({ version: 1, homebrew: [], rules: { values: { options: { encumbrance: 'graded', encLightAt: 3, multiclass: false }, hpMode: 'rolled' }, required } })
  it('come from the campaign even if it had left them to the players, and the others stay theirs', () => {
    const c = char({ options: { encumbrance: 'none', multiclass: true }, hpMode: 'manual' }), st = settingsOf(c, campaignRegistry(full([])))
    expect(st.options).toMatchObject({ encumbrance: 'graded', encLightAt: 3, multiclass: true })
    expect(st.hpMode).toBe('manual')
    expect(settingsOf(c, campaignRegistry(full(['hp']))).hpMode).toBe('rolled')
  })
  it("wait until the campaign's rules have been fetched", () => {
    expect(settingsOf(char({ options: { encumbrance: 'none' } }), campaignRegistry(camp())).options.encumbrance).toBe('none')
  })
  it('homebrew rules can be shared too, and are left to the DM unless they say so', () => {
    const reg = { ...plain, rules: { ...plain.rules, options: [...plain.rules.options!, { id: 'mine', name: 'Mine', shared: true }, { id: 'odd', name: 'Odd' }] } }
    expect(requiredRules([], reg)).toContain('option.mine')
    expect(requiredRules([], reg)).not.toContain('option.odd')
  })
})
