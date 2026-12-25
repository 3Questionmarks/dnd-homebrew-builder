import { describe, expect, it } from 'vitest'
import { cantAdd, classesOf, classText, dicePools, changeDice, removeClass, replaceClass, setLevelClass, setSubclass, toLevel, withDice } from '../src/engine/classes'
import { compute } from '../src/engine/compute'
import { mismatches } from '../src/engine/campaignRules'
import { buildRegistry } from '../src/engine/loader'
import { nightRecovery } from '../src/engine/nightRest'
import { applySettings, levelForXp, levelsWaiting, maxLevelOf, pointCost, settingsOf, settingsWarnings, standardSettings, xpTableOf } from '../src/engine/settings'
import type { Character, CharacterSettings } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry([]), ids = reg.rules.abilities.map((a) => a.id)
/** Fighter 5 / Rogue 3, unless told otherwise. */
const make = (levelClasses = ['fighter', 'fighter', 'fighter', 'fighter', 'rogue', 'rogue', 'rogue'], more: Partial<Character> = {}, settings: Partial<CharacterSettings> = {}): Character => ({
  ...newCharacter(ids), level: levelClasses.length + 1, classId: 'fighter', baseScores: { str: 14, dex: 16, con: 14, int: 10, wis: 10, cha: 8 },
  ownRules: true, ownDisplay: true, ...more, settings: { levelClasses, ...settings },
})
const opts = (options: Record<string, boolean | string | number | null>) => ({ options })

describe('classes', () => {
  it('counts levels by class, and a level that says nothing follows the one before', () => {
    expect(classesOf(make()).map((c) => [c.id, c.level])).toEqual([['fighter', 5], ['rogue', 3]])
    expect(classesOf({ ...make(['fighter', 'rogue']), level: 5 }).map((c) => c.level)).toEqual([2, 3])
    expect(classesOf({ ...newCharacter(ids), classId: 'fighter', level: 4, settings: {} })).toEqual([{ id: 'fighter', level: 4, starting: true, subclassId: undefined }])
  })
  it("gives each class's features at its own level, and reads `level` as that", () => {
    const comp = compute(make(), reg), stat = comp.stat
    expect(stat('level')).toBe(8); expect(stat('class.fighter')).toBe(5); expect(stat('class.rogue')).toBe(3)
    expect(stat('prof')).toBe(3)
    expect(comp.resources.find((r) => r.name === 'Second Wind')?.max).toBe(3)
    expect(comp.riders.find((r) => r.name === 'Sneak Attack')?.add).toBe('2d6')
    expect(comp.features.some((f) => f.feature.name === 'Uncanny Dodge')).toBe(false)
    expect(comp.at('class:rogue/sneak_attack').interp('{level}')).toBe('3')
    expect(comp.interp('{level}')).toBe('8')
    expect(comp.errors).toEqual([])
  })
  it("a feat taken with a class's feature goes by the character's level", () => {
    const k = 'class:fighter/ability_score_improvement/asi'
    const c = make(undefined, { choices: { [k]: ['feat'], [`${k}/0/feat`]: ['tough'] } })
    expect(compute(c, reg).stat('hp') - compute(make(), reg).stat('hp')).toBe(16)
  })
  it("adds up hit points from each level's Hit Die, whatever way they're worked out", () => {
    // 10 + 4 × 6 + 3 × 5, and Constitution 8 times
    expect(compute(make(), reg).stat('hp')).toBe(10 + 24 + 15 + 16)
    expect(compute(make(undefined, {}, { hpMode: 'fixed', hpFixed: { type: 'max', value: 0 } }), reg).stat('hp')).toBe(10 + 40 + 24 + 16)
    expect(compute(make(undefined, {}, { hpMode: 'rolled', hpRolls: [1, 2, 3, 4, 5, 6] }), reg).stat('hp')).toBe(10 + 21 + 5 + 16)
  })
  it('gives only some proficiencies from an added class, by the rule', () => {
    const rogue = make(['fighter']), barb = (o = {}) => compute(make(['fighter'], { classId: 'rogue' }, opts(o)), reg).proficiencies
    expect(compute(rogue, reg).proficiencies.has('save.int')).toBe(false)
    expect(barb().has('weapon.martial')).toBe(true); expect(barb().has('armor.medium')).toBe(true); expect(barb().has('armor.heavy')).toBe(false); expect(barb().has('save.con')).toBe(false)
    expect(barb({ multiclassProfs: 'all' }).has('armor.heavy')).toBe(true); expect(barb({ multiclassProfs: 'all' }).has('save.con')).toBe(true)
    expect(barb({ multiclassProfs: 'none' }).has('weapon.martial')).toBe(false)
  })
  it("Extra Attack from two classes doesn't add up", () => {
    const c = make([...Array(4).fill('fighter'), ...Array(5).fill('barbarian')] as string[])
    expect(compute(c, reg).attacksPerAction).toBe(2)
    const more = buildRegistry([{ name: 'x.yaml', text: 'kind: class\nname: Blade\nhitDie: 8\nfeatures:\n  - { level: 1, name: Flurry, effects: [{ override: { attacksPerAction: 3 } }] }' }])
    expect(compute(make([...Array(4).fill('blade'), ...Array(5).fill('barbarian')] as string[]), more).attacksPerAction).toBe(3)
  })
  it("Rage's damage goes by Barbarian levels", () => {
    const c = make([...Array(9).fill('fighter'), 'barbarian'] as string[], { activeEffects: ['raging'] })
    expect(compute(c, reg).contributions('damage.str').map((x) => x.amount)).toEqual([2])
  })
  it('subclasses belong to their class', () => {
    const c = setSubclass(setSubclass(make(), 'rogue', 'thief'), 'fighter', 'champion')
    expect(c.subclassId).toBe('champion')
    expect(classText(c, reg, true)).toBe('Fighter 5 (Champion) / Rogue 3 (Thief)')
    expect(compute(c, reg).stat('subclass.thief')).toBe(1)
    expect(compute(setLevelClass(c, 8, 'fighter', reg), reg).features.some((f) => f.source === 'Thief')).toBe(false)
  })
})

describe('changing classes', () => {
  it('gains levels in the last class, or the one picked', () => {
    expect(classesOf(toLevel(make(), 9, reg)).map((c) => c.level)).toEqual([5, 4])
    expect(classesOf(toLevel(make(), 9, reg, 'fighter')).map((c) => c.level)).toEqual([6, 3])
    expect(classesOf(toLevel(make(), 9, reg, 'barbarian')).map((c) => c.id)).toEqual(['fighter', 'rogue', 'barbarian'])
  })
  it('swaps the starting class at every level it had, and keeps rolls whose die is the same', () => {
    const c = replaceClass(setSubclass(make(undefined, { subclassId: 'champion' }, { hpRolls: [9, 9, 9, 9, 7, 7, 7] }), 'rogue', 'thief'), 'fighter', 'barbarian', reg)
    expect(classesOf(c).map((x) => [x.id, x.level, x.subclassId])).toEqual([['barbarian', 5, undefined], ['rogue', 3, 'thief']])
    expect(c.settings?.hpRolls).toEqual([null, null, null, null, 7, 7, 7])
  })
  it('takes a class away with its levels and rolls, or gives the levels to the class before', () => {
    const c = make(['fighter', 'rogue', 'fighter'], {}, { hpRolls: [9, 7, 8] })
    const gone = removeClass(c, 'rogue', reg, false), kept = removeClass(c, 'rogue', reg, true)
    expect(gone.level).toBe(3); expect(gone.settings?.hpRolls).toEqual([9, 8])
    expect(kept.level).toBe(4); expect(classText(kept, reg)).toBe('Fighter'); expect(kept.settings?.hpRolls).toEqual([9, null, 8])
  })
  it('takes a removed class\'s spent Hit Dice with it', () => {
    const c = make(['fighter', 'rogue', 'rogue'], { hitDiceUsed: 3 }, { hitDiceSpent: { 10: 1, 8: 2 } })
    expect(dicePools(removeClass(c, 'rogue', reg, false), reg)).toEqual([{ die: 10, max: 2, spent: 1 }])
    expect(removeClass(c, 'rogue', reg, false).hitDiceUsed).toBe(1)
  })
  it('saving rules keeps the classes as they are now', () => {
    const c = make(), st = settingsOf(c, reg)
    expect(classText(applySettings(c, { ...st, levelClasses: [], units: 'metric' }, reg), reg)).toBe('Fighter 5 / Rogue 3')
  })
})

describe('the requirements', () => {
  const why = (c: Character, id: string) => cantAdd(c, id, settingsOf(c, reg), reg, (a) => compute(c, reg).stat(`score.${a}`))
  const one = (scores: Partial<Record<string, number>>, options = {}) => make(['fighter'], { baseScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...scores } as Record<string, number> }, opts(options))
  it('needs 13 in the new class and the ones already there', () => {
    expect(why(one({ dex: 13 }), 'rogue')).toBeUndefined()
    expect(why(one({ str: 13 }), 'rogue')).toBe('Rogue needs Dexterity 13.')
    expect(why(one({ str: 12 }), 'barbarian')).toBe('Barbarian needs Strength 13. Fighter needs Strength or Dexterity 13.')
  })
  it('follows the rules', () => {
    expect(why(one({}, { multiclassRequire: false }), 'rogue')).toBeUndefined()
    expect(why(one({ dex: 14 }, { multiclassMinimum: 15 }), 'rogue')).toContain('Dexterity 15')
    expect(why(one({ dex: 14 }, { multiclass: false }), 'rogue')).toContain("don't allow")
    expect(why({ ...make(undefined, {}, opts({ multiclassMax: 2 })) }, 'barbarian')).toBe('These rules allow 2 classes.')
  })
  it('says on the sheet when a character no longer fits, and changes nothing', () => {
    const low = compute(make(undefined, { baseScores: { str: 16, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }), reg)
    expect(low.warnings).toContain('Multiclassing with Rogue needs Dexterity 13.')
    expect(low.stat('class.rogue')).toBe(3)
    expect(compute(make(), reg).warnings.filter((w) => /ulticlass/.test(w))).toEqual([])
  })
  it('reads homebrew classes with one ability, several, or none', () => {
    const hb = buildRegistry([{ name: 'x.yaml', text: 'kind: class\nname: Mystic\nhitDie: 6\nmulticlass: { abilities: [int, wis] }\nfeatures: []\n---\nkind: class\nname: Plain\nhitDie: 6\nfeatures: []' }])
    const c = one({ dex: 13, int: 13 }), check = (id: string) => cantAdd(c, id, settingsOf(c, hb), hb, (a) => compute(c, hb).stat(`score.${a}`))
    expect(check('mystic')).toBe('Mystic needs Intelligence 13 and Wisdom 13.')
    expect(check('plain')).toBeUndefined()
  })
})

describe('Hit Point Dice of several sizes', () => {
  it('are spent by size, and the largest come back first when only the total changes', () => {
    const c = changeDice(make(), reg, 0, 3, { 10: 1, 8: 2 })
    expect(c.hitDiceUsed).toBe(3)
    expect(dicePools(c, reg)).toEqual([{ die: 10, max: 5, spent: 1 }, { die: 8, max: 3, spent: 2 }])
    expect(dicePools({ ...c, hitDiceUsed: 1 }, reg).map((p) => p.spent)).toEqual([0, 1])
    expect(nightRecovery(c, reg).hitDiceUsed).toBeUndefined()
    expect(dicePools(nightRecovery(c, reg), reg).map((p) => p.spent)).toEqual([0, 0])
    expect(changeDice(c, reg, 0, 9, { 8: 9 }).hitDiceUsed).toBe(8)
  })
  it('one size is only a total', () => {
    const c = { ...newCharacter(ids), classId: 'fighter', level: 4 }
    expect(withDice(c, [{ die: 10, max: 4, spent: 2 }])).toEqual({ ...c, hitDiceUsed: 2 })
  })
})

describe('level rules', () => {
  const st = (p: Partial<CharacterSettings>) => ({ maxLevel: null, xpTable: null, ...p })
  it('set the highest level, and go on past the end of the XP table', () => {
    expect(maxLevelOf(st({}), reg)).toBe(20)
    expect(xpTableOf(st({ maxLevel: 5 }), reg)).toEqual([0, 300, 900, 2700, 6500])
    expect(xpTableOf(st({ maxLevel: 22 }), reg).slice(-3)).toEqual([355000, 405000, 455000])
    expect(levelForXp(999999, reg, st({ maxLevel: 5 }))).toBe(5)
    expect(levelForXp(405000, reg, st({ maxLevel: 30 }))).toBe(21)
    expect(levelForXp(150, reg, st({ xpTable: [0, 100, 200] }))).toBe(2)
    expect(levelForXp(0, reg, st({ maxLevel: 1 }))).toBe(1)
  })
  it("leave an XP character's level for its player to change", () => {
    const c = make([], { level: 4 }, { advancement: 'xp', xp: 2700, levelClasses: [] }), now = settingsOf(c, reg)
    const next = { ...now, xpTable: [0, 1000, 2000, 3000] }
    expect(settingsWarnings(c, next, reg)).toEqual([])
    expect(applySettings(c, next, reg).level).toBe(4)
    expect(levelsWaiting(c, now, reg)).toBe(0)
    expect(levelsWaiting(c, { ...now, xp: 14000 }, reg)).toBe(2)
    expect(levelsWaiting(c, { ...now, xp: 0 }, reg)).toBe(0)
    expect(levelsWaiting(c, { ...now, xp: 14000, advancement: 'milestone' }, reg)).toBe(0)
    const milestone = make([], { level: 4 }, { advancement: 'milestone', xp: 300 })
    expect(applySettings(milestone, { ...settingsOf(milestone, reg), advancement: 'xp' }, reg)).toMatchObject({ level: 4, settings: { xp: 2700 } })
    expect(applySettings({ ...c, level: 7 }, { ...now, units: 'metric' }, reg).level).toBe(7)
  })
  it("warn above the highest level, and in a campaign that requires it", () => {
    const c = make(undefined, {}, { maxLevel: 6 })
    expect(compute(c, reg).warnings).toContain('Level 8 is above the highest the rules allow, 6')
    const camp = { ...reg, campaign: { name: 'X', values: { ...standardSettings(reg), maxLevel: 5 }, required: ['advancement'] } }
    expect(mismatches(make(), settingsOf(make(), camp), camp, reg, pointCost)).toContain('Level 8 is above the highest this campaign allows, 5.')
  })
})
