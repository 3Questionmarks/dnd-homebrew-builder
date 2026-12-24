import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { compute, endCondition } from '../src/engine/compute'
import { evaluate } from '../src/engine/formula'
import { loadAt } from '../src/engine/load'
import { carryCalc } from '../src/ui/SheetDetail'
import { newCharacter } from '../src/state'

const reg = buildRegistry()
const base = () => newCharacter(reg.rules.abilities.map((a) => a.id))

describe('formula', () => {
  it('handles precedence, functions, comparisons and ternaries', () => {
    const v = (n: string) => ({ level: 5, dex: 3 } as Record<string, number>)[n]
    expect(evaluate('2 + floor((level - 1) / 4)', v)).toBe(3)
    expect(evaluate('14 + min(dex, 2)', v)).toBe(16)
    expect(evaluate('level >= 5 ? 2 : 1', v)).toBe(2)
    expect(evaluate('!armored && level > 1', v)).toBe(1)
  })
})

describe('content', () => {
  it('loads bundled content without errors', () => {
    expect(reg.errors).toEqual([])
    expect(reg.classes.fighter.name).toBe('Fighter')
    expect(reg.subclasses.champion.class).toBe('fighter')
    expect(Object.keys(reg.items).length).toBeGreaterThan(30)
  })
})

describe('compute', () => {
  it('builds a level 5 dwarf champion fighter', () => {
    const c = base()
    Object.assign(c, { level: 5, classId: 'fighter', subclassId: 'champion', speciesId: 'dwarf', backgroundId: 'soldier' })
    c.baseScores = { str: 16, dex: 10, con: 14, int: 8, wis: 12, cha: 10 }
    const bg = 'bg:soldier/ability_scores/asi'
    c.choices = {
      [bg]: ['2_1'],
      [`${bg}/0/plus2`]: ['str'],
      [`${bg}/0/plus1`]: ['con'],
      'class:fighter/fighting_style/style': ['defense'],
    }
    c.inventory = [
      { uid: 'a', itemId: 'chain_mail', qty: 1, equipped: true },
      { uid: 'b', itemId: 'shield', qty: 1, equipped: true },
      { uid: 'c', itemId: 'longsword', qty: 1, equipped: true },
    ]
    const r = compute(c, reg)
    expect(r.errors).toEqual([])
    expect(r.stat('score.str')).toBe(18)
    expect(r.stat('prof')).toBe(3)
    expect(r.stat('ac')).toBe(16 + 2 + 1)
    expect(r.stat('hp')).toBe(10 + 2 + 4 * (6 + 2) + 5)
    expect(r.stat('skill.athletics')).toBe(7)
    expect(r.stat('save.con')).toBe(5)
    expect(r.stat('critRange')).toBe(19)
    const ls = r.attacks.find((a) => a.name === 'Longsword')!
    expect(ls.toHit).toBe(7)
    expect(ls.damage).toBe('1d8+4')
    expect(ls.altDamage).toBe('1d10+4')
    expect(r.resources.find((x) => x.name === 'Second Wind')!.max).toBe(3)
  })

  it('uses the best unarmored AC and conditional speed for a barbarian', () => {
    const c = base()
    Object.assign(c, { level: 5, classId: 'barbarian', speciesId: 'orc' })
    c.baseScores = { str: 16, dex: 14, con: 16, int: 8, wis: 10, cha: 10 }
    expect(compute(c, reg).stat('ac')).toBe(15)
    expect(compute(c, reg).stat('speed')).toBe(40)
    c.inventory = [{ uid: 's', itemId: 'shield', qty: 1, equipped: true }]
    expect(compute(c, reg).stat('ac')).toBe(17)
    c.inventory.push({ uid: 'p', itemId: 'plate_armor', qty: 1, equipped: true })
    const r = compute(c, reg)
    expect(r.stat('ac')).toBe(20)
    expect(r.stat('speed')).toBe(30)
  })

  it('rogue expertise doubles proficiency and sneak attack scales', () => {
    const c = base()
    Object.assign(c, { level: 5, classId: 'rogue' })
    c.baseScores.dex = 16
    c.choices = {
      'class:rogue/proficiencies/skills': ['stealth', 'perception', 'acrobatics', 'insight'],
      'class:rogue/expertise/expertise': ['stealth', 'perception'],
    }
    const r = compute(c, reg)
    expect(r.stat('skill.stealth')).toBe(3 + 6)
    expect(r.stat('passive.perception')).toBe(10 + 0 + 6)
    expect(r.attacks.find((a) => a.name === 'Sneak Attack')!.damage).toBe('3d6')
  })

  it('lets homebrew override a core rule and add a subclass', () => {
    const r2 = buildRegistry([{ name: 'hb.yaml', text: `kind: rules
formulas:
  proficiencyBonus: "level"
---
kind: subclass
class: fighter
name: Rune Knight
features: []` }])
    expect(r2.errors).toEqual([])
    expect(r2.subclasses.rune_knight.class).toBe('fighter')
    const c = base()
    c.level = 7
    expect(compute(c, r2).stat('prof')).toBe(7)
  })

  it('applies feats picked through nested ASI choices', () => {
    const c = base()
    Object.assign(c, { level: 4, classId: 'fighter' })
    c.choices = {
      'class:fighter/ability_score_improvement/asi': ['feat'],
      'class:fighter/ability_score_improvement/asi/0/feat': ['great_weapon_master'],
    }
    expect(compute(c, reg).stat('score.str')).toBe(11)
    c.choices = {
      'class:fighter/ability_score_improvement/asi': ['ability_scores'],
      'class:fighter/ability_score_improvement/asi/0/scores': ['dex', 'dex'],
    }
    expect(compute(c, reg).stat('score.dex')).toBe(12)
  })
})

describe('settings', () => {
  it('manual HP uses entered rolls, blanks fall back to average', () => {
    const c = base()
    Object.assign(c, { level: 3, classId: 'fighter' })
    c.baseScores.con = 14
    c.settings = { hpMode: 'manual', hpRolls: [10, null] }
    expect(compute(c, reg).stat('hp')).toBe(10 + 2 + (10 + 2) + (6 + 2))
    c.settings = { hpOverride: 99 }
    expect(compute(c, reg).stat('hp')).toBe(99)
  })

  it('turning feats off removes the feat option from ASI', () => {
    const c = base()
    Object.assign(c, { level: 4, classId: 'fighter' })
    const asi = (x: typeof c) => compute(x, reg).choices.find((ch) => ch.key === 'class:fighter/ability_score_improvement/asi')!
    expect(asi(c).options.map((o) => o.id)).toContain('feat')
    c.settings = { options: { feats: false } }
    expect(asi(c).options.map((o) => o.id)).not.toContain('feat')
  })

  it('derives level from XP and marks content from disabled books', async () => {
    const { levelForXp, viewFor, settingsOf } = await import('../src/engine/settings')
    expect(levelForXp(0, reg)).toBe(1)
    expect(levelForXp(2700, reg)).toBe(4)
    expect(levelForXp(999999, reg)).toBe(20)
    const c = base()
    // the PHB is marked required, so switching it off does nothing
    c.settings = { disabledBooks: ["Player's Handbook (2024)"] }
    expect(Object.keys(viewFor(reg, settingsOf(c, reg)).classes).length).toBe(3)
    const hb = buildRegistry([{ name: 'hb.yaml', text: 'kind: class\nname: Witch\nhitDie: 6\nbook: My Book\nfeatures: []' }])
    c.settings = { disabledBooks: ['My Book'] }
    expect(viewFor(hb, settingsOf(c, hb)).classes.witch.switchedOff).toBe(true)
  })
})

describe('glossary and file defaults', () => {
  it('loads glossary entries and applies file defaults', () => {
    expect(reg.glossary['action:dash'].name).toBe('Dash')
    expect(reg.glossary['condition:prone'].book).toBe("Player's Handbook (2024)")
    expect(reg.items.longsword.book).toBe("Player's Handbook (2024)")
  })
  it('interp strips keyword tags and formula labels', () => {
    const c = base()
    c.level = 4
    expect(compute(c, reg).interp('[a]Dash[/a] for {level|your level} rounds')).toBe('Dash for 4 rounds')
  })
})

describe('hp modes and point buy', () => {
  const fighter = () => {
    const c = base()
    Object.assign(c, { level: 3, classId: 'fighter' })
    c.baseScores.con = 14
    return c
  }
  it('max mode takes the full die each level', () => {
    const c = fighter()
    c.settings = { hpMode: 'max' }
    expect(compute(c, reg).stat('hp')).toBe(12 + 12 + 12)
  })
  it('average floor never goes below the average', () => {
    const c = fighter()
    c.settings = { hpMode: 'rolled_avgfloor', hpRolls: [2, 9] }
    expect(compute(c, reg).stat('hp')).toBe(12 + (6 + 2) + (9 + 2))
  })
  it('adds every bonus/penalty row', () => {
    const c = fighter()
    c.settings = { hpAdjust: [{ amount: 5, note: 'boon' }, { amount: -2, note: '' }] }
    expect(compute(c, reg).stat('hp')).toBe(28 + 3)
  })
  it('point cost follows the standard table and extends past it', async () => {
    const { pointCost, settingsOf } = await import('../src/engine/settings')
    const pb = settingsOf(base(), reg).pointBuy
    expect([8, 13, 14, 15].map((v) => pointCost(v, pb))).toEqual([0, 5, 7, 9])
    const custom = { ...pb, start: 10, steps: { ...pb.steps, 15: 3 } }
    expect(pointCost(15, custom)).toBe(1 + 1 + 1 + 2 + 3)
  })
})

describe('rolling rules', () => {
  it('ability rolls respect drop and re-roll settings', async () => {
    const { rollAbility } = await import('../src/engine/settings')
    for (let i = 0; i < 200; i++) {
      const r = rollAbility({ count: 4, die: 6, dropLowest: 1, dropHighest: 0, rerollBelow: 2, rerollMax: 0 })
      expect(r.total).toBeGreaterThanOrEqual(9)
      expect(r.total).toBeLessThanOrEqual(18)
    }
  })
  it('hit die re-rolls stop at the max re-roll count', async () => {
    const { rollHitDie, settingsOf } = await import('../src/engine/settings')
    const c = base()
    c.settings = { hpMode: 'rolled', hpRoll: { avgFloor: false, rerollBelow: 9, rerollMax: 0 } }
    // re-roll 9 or lower on a d10, unlimited: always 10
    for (let i = 0; i < 50; i++) expect(rollHitDie(settingsOf(c, reg), 10)).toBe(10)
  })
})

describe('ability roll drops', () => {
  it('drops lowest and highest together and caps re-rolls', async () => {
    const { rollAbility } = await import('../src/engine/settings')
    for (let i = 0; i < 200; i++) {
      // 5d6 drop 1 low + 1 high keeps 3 dice
      const r = rollAbility({ count: 5, die: 6, dropLowest: 1, dropHighest: 1, rerollBelow: 0, rerollMax: 0 })
      expect(r.detail.split('kept')[1].split('+').length).toBe(3)
      // re-rolling 5 or lower on d6 with unlimited re-rolls gives all sixes
      expect(rollAbility({ count: 3, die: 6, dropLowest: 0, dropHighest: 0, rerollBelow: 5, rerollMax: 0 }).total).toBe(18)
    }
  })
})

describe('distributions', () => {
  it('4d6 drop lowest averages about 12.24', async () => {
    const { abilityDist } = await import('../src/engine/distribution')
    const d = abilityDist({ count: 4, die: 6, dropLowest: 1, dropHighest: 0, rerollBelow: 0, rerollMax: 0 })
    expect(d.mean).toBeCloseTo(12.2446, 3)
    expect([d.min, d.max]).toEqual([3, 18])
    expect([...d.p.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9)
  })
  it('a d10 re-rolling 1s once averages 5.95', async () => {
    const { singleDie } = await import('../src/engine/distribution')
    const p = singleDie(10, 1, 1)
    let mean = 0
    for (const [v, q] of p) mean += v * q
    expect(mean).toBeCloseTo(5.95, 6)
  })
})

describe('saving settings', () => {
  it('warns and clears HP rolls when the rolling rules change', async () => {
    const { applySettings, settingsOf, settingsWarnings } = await import('../src/engine/settings')
    const c = base()
    Object.assign(c, { level: 4, classId: 'fighter' })
    c.settings = { hpMode: 'rolled', hpRolls: [5, 6, 7] }
    const next = { ...settingsOf(c, reg), hpRoll: { avgFloor: true, rerollBelow: 0, rerollMax: 0 } }
    expect(settingsWarnings(c, next, reg).join(' ')).toContain('3 saved hit point rolls')
    expect(settingsOf(applySettings(c, next, reg), reg).hpRolls).toEqual([])
  })
  it('resets scores when switching to point buy and sets the starting level', async () => {
    const { applySettings, settingsOf, settingsWarnings } = await import('../src/engine/settings')
    const c = base()
    c.baseScores.str = 18
    const next = { ...settingsOf(c, reg), abilityMethod: 'pointbuy' as const, startingLevel: 3 }
    expect(settingsWarnings(c, next, reg).length).toBe(2)
    const out = applySettings(c, next, reg)
    expect(out.baseScores.str).toBe(8)
    expect(out.level).toBe(3)
  })
})

describe('feat choices at ASI levels', () => {
  it('offer origin feats, minus non-repeatable ones already taken', () => {
    const c = base()
    Object.assign(c, { level: 4, classId: 'fighter', backgroundId: 'soldier' })
    const asi = compute(c, reg).choices.find((ch) => ch.key.startsWith('class:fighter/ability_score_improvement/asi'))!
    const featIdx = asi.options.findIndex((o) => o.name === 'Feat')
    c.choices[asi.key] = [asi.options[featIdx].id!]
    const feat = compute(c, reg).choices.find((ch) => ch.key === `${asi.key}/0/feat`)!
    const ids = feat.options.map((o) => o.id)
    expect(ids).toContain('tough')
    expect(ids).toContain('great_weapon_master')
    expect(ids).toContain('skilled')
    expect(ids).not.toContain('savage_attacker') // the Soldier background already gives it
  })
})

describe('languages', () => {
  it('everyone knows Common and picks two standard languages', () => {
    const c = base()
    const ch = compute(c, reg).choices.find((x) => x.key === 'rules/languages/languages')!
    expect(ch.choice.choose).toBe(2)
    expect(ch.options.map((o) => o.id)).toContain('elvish')
    expect(ch.options.map((o) => o.id)).not.toContain('abyssal')
    c.choices[ch.key] = ['elvish', 'dwarvish']
    const p = compute(c, reg).proficiencies
    expect(p.has('language.common') && p.has('language.elvish') && p.has('language.dwarvish')).toBe(true)
  })
})

import { makeUnits } from '../src/engine/units'
describe('measurement systems', () => {
  it('converts distances, sizes and weights', () => {
    const sq = makeUnits('squares'), me = makeUnits('metric')
    expect(sq.distance(30)).toBe('6 sq')
    expect(me.distance(30)).toBe('9 m')
    expect(sq.text('Darkvision 120 ft')).toBe('Darkvision 24 squares')
    expect(sq.text('about 4–5 feet tall')).toBe('about 4–5 ht tall')
    expect(sq.sizeText('About 4–5 feet')).toBe('About 4–5 ht')
    expect(sq.text('travel 24 miles')).toBe('travel 24 tu')
    expect(me.text('about 4–5 feet tall')).toBe('about 1.2–1.5 m tall')
    expect(me.text('a 10-foot pole weighs 7 lb')).toBe('a 3-meter pole weighs 3.5 kg')
    expect(sq.text('a 10-foot pole weighs 7 lb')).toBe('a 2-square pole weighs 7 wt')
    expect(sq.weight(150)).toBe('150 wt')
    expect(sq.text('holds 4 gallons')).toBe('holds 4 vol')
    expect(me.text('Roughly 120–200 lb')).toBe('Roughly 60–100 kg')
    expect(me.text('holds 4 gallons')).toBe('holds 16 L')
  })
})

import { rollArray, settingsOf as so } from '../src/engine/settings'
describe('rolled arrays', () => {
  it('rolls detailed values and checks the total range', () => {
    const cfg = { ...so(base(), reg).abilityRoll, rollsPerArray: 7, validMin: 70, validMax: 85, limitTotals: true, rerollBelow: 1, totalOf: 'best' as const }
    for (let n = 0; n < 50; n++) {
      const a = rollArray(cfg, 6)
      expect(a.values).toHaveLength(7)
      for (const v of a.values) {
        expect(v.dice.filter((d) => !d.kept)).toHaveLength(1)
        expect(v.dice.every((d) => d.rolls.slice(0, -1).every((r) => r === 1) && d.rolls.at(-1)! > 1)).toBe(true)
        expect(v.total).toBe(v.dice.filter((d) => d.kept).reduce((s, d) => s + d.rolls.at(-1)!, 0))
      }
      const best6 = [...a.values].map((v) => v.total).sort((x, y) => y - x).slice(0, 6).reduce((x, y) => x + y, 0)
      expect(a.total).toBe(best6)
      expect(a.valid).toBe(a.total >= 70 && a.total <= 85)
    }
  })
  it('override and other modifier change the score', () => {
    const c = base()
    c.abilityAdjust = { other: { str: 2 }, override: { dex: 19 } }
    const comp = compute(c, reg)
    expect(comp.stat('score.str')).toBe(12)
    expect(comp.stat('score.dex')).toBe(19)
  })
})

describe('score maximum', () => {
  it('caps base + bonuses at 20 unless raised or overridden', () => {
    const c = base()
    c.baseScores.str = 19
    c.abilityAdjust = { others: { str: [{ amount: 3, note: 'Blessing' }] } }
    expect(compute(c, reg).stat('score.str')).toBe(20)
    c.abilityAdjust.maxOthers = { str: [{ amount: 2, note: 'Epic boon' }] }
    expect(compute(c, reg).stat('max.str')).toBe(22)
    expect(compute(c, reg).stat('score.str')).toBe(22)
    c.abilityAdjust.maxOverride = { str: 30 }
    expect(compute(c, reg).stat('score.str')).toBe(22)
  })
})

import { costCp, pay, walletCp } from '../src/engine/coins'
describe('coins', () => {
  it('parses costs', () => {
    expect(costCp('1,500 gp')).toBe(150000)
    expect(costCp('5 sp')).toBe(50)
    expect(costCp('—')).toBeUndefined()
  })
  it('pays with change and refuses when short', () => {
    const after = pay({ gp: 10, sp: 0, cp: 3 }, 255)!
    expect(walletCp(after)).toBe(1003 - 255)
    expect(after.cp! >= 0 && after.sp! >= 0 && after.gp! >= 0).toBe(true)
    expect(pay({ gp: 1 }, 101)).toBeNull()
  })
})

import { addToInventory } from '../src/ui/EquipmentTab'
describe('inventory', () => {
  it('unpacks packs and adds ammunition by the piece', async () => {
    const { buildRegistry } = await import('../src/engine/loader')
    const reg = buildRegistry([])
    const inv: { uid: string; itemId?: string; qty: number }[] = []
    addToInventory(reg, inv as never, reg.items.dungeoneers_pack, 1)
    const q = (id: string) => inv.filter((e) => e.itemId === id).reduce((n, e) => n + e.qty, 0)
    expect(q('dungeoneers_pack')).toBe(0)
    expect(q('torch')).toBe(10)
    expect(q('rations')).toBe(10)
    expect(q('backpack')).toBe(1)
    addToInventory(reg, inv as never, reg.items.arrows, 20)
    expect(q('arrows')).toBe(20)
  })
})

import { resolveStartItem } from '../src/ui/EquipmentTab'
describe('item references', () => {
  it('every pack content and starting item resolves to a real item', async () => {
    const { buildRegistry } = await import('../src/engine/loader')
    const reg = buildRegistry([])
    const refs: string[] = []
    for (const it of Object.values(reg.items)) for (const c of it.contents ?? []) refs.push(c)
    for (const e of [...Object.values(reg.classes), ...Object.values(reg.backgrounds)])
      for (const o of e.startingEquipment ?? []) for (const i of o.items ?? []) refs.push(typeof i === 'string' ? i : i.item)
    const missing = refs.filter((r) => !resolveStartItem(reg, r).item)
    expect(missing).toEqual([])
    expect(resolveStartItem(reg, '10 Candles').item?.id).toBe('candle')
    expect(resolveStartItem(reg, '10 Torches').item?.id).toBe('torch')
  })
})

describe('items with versions and a choice of base', () => {
  it('resolves one entry + choices into a concrete item with real stats', async () => {
    const { resolveItem } = await import('../src/engine/items')
    const R = (id: string, variant?: string, baseId?: string) => resolveItem(reg, id, { variant, baseId })
    expect(R('weapon_1_2_or_3', 'weapon_1', 'longsword')).toMatchObject({ name: '+1 Longsword', type: 'weapon', damage: '1d8', bonus: 1, rarity: 'uncommon' })
    expect(R('weapon_1_2_or_3', 'weapon_3', 'longsword')).toMatchObject({ name: '+3 Longsword', bonus: 3, rarity: 'very rare' })
    expect(R('shield_1_2_or_3', 'shield_2', 'shield')).toMatchObject({ name: '+2 Shield', ac: '2 + 2' })
    expect(reg.items.adamantine_armor.baseOptions).toContain('chain_mail')
    expect(reg.items.adamantine_armor.baseOptions).not.toContain('hide_armor') // "Any Medium or Heavy, Except Hide Armor"
    expect(R('adamantine_armor', undefined, 'chain_mail')).toMatchObject({ name: 'Adamantine Chain Mail', type: 'armor', ac: 16 })
    expect(R('enspelled_weapon', 'enspelled_weapon_level_2', 'dagger')).toMatchObject({ name: 'Enspelled Dagger (Level 2)', rarity: 'rare' })
  })
  it('keeps only the chosen version\'s text', async () => {
    const { resolveItem } = await import('../src/engine/items')
    const anchor = resolveItem(reg, 'quaals_feather_token', { variant: 'quaals_feather_token_anchor' })!
    expect(anchor.name).toBe("Quaal's Feather Token (Anchor)")
    expect(anchor.description).toMatch(/boat or ship/)
    expect(anchor.description).not.toMatch(/Roc/)
  })
  it('still finds items saved under their old separate ids', async () => {
    const { resolveItem } = await import('../src/engine/items')
    expect(resolveItem(reg, 'weapon_1__longsword')).toMatchObject({ name: '+1 Longsword', familyId: 'weapon_1_2_or_3', variantId: 'weapon_1', baseId: 'longsword' })
    expect(resolveItem(reg, 'belt_of_hill_giant_strength')).toMatchObject({ name: 'Belt of Giant Strength (Hill)', rarity: 'rare' })
    expect(resolveItem(reg, 'flame_tongue__scimitar')).toMatchObject({ familyId: 'flame_tongue', baseId: 'scimitar', damage: '1d6' })
  })
  it('a Belt of Giant Strength version sets Strength in play', () => {
    const c = base()
    c.inventory = [{ uid: 'b', itemId: 'belt_of_giant_strength', variant: 'belt_of_giant_strength_fire', qty: 1, equipped: true, attuned: true }]
    expect(compute(c, reg).stat('score.str')).toBe(25)
    c.inventory[0].attuned = false
    expect(compute(c, reg).stat('score.str')).toBe(10)
  })
})

describe('skill abilities, proficiency overrides, senses', () => {
  const mk = () => {
    const c = base()
    c.baseScores = { ...c.baseScores, str: 16, dex: 12 }
    return c
  }
  it('multi-ability skills use the highest unless one is picked', () => {
    const c = { ...mk(), settings: { skillAbilities: { athletics: ['str', 'dex'], acrobatics: ['str', 'dex'] } } }
    const comp = compute(c, reg)
    expect(comp.stat('skill.acrobatics')).toBe(3)          // STR +3 beats DEX +1
    expect(comp.stat('skill.acrobatics.dex')).toBe(1)
    const picked = compute({ ...c, skillAbility: { acrobatics: 'dex' } }, reg)
    expect(picked.stat('skill.acrobatics')).toBe(1)
  })
  it('proficiency overrides: none, half, proficient, expertise', () => {
    const lv = (o: string) => compute({ ...mk(), profOverride: { 'skill.history': o as never } }, reg).stat('skill.history')
    expect([lv('none'), lv('half'), lv('prof'), lv('expertise')]).toEqual([0, 1, 2, 4])
    expect(compute({ ...mk(), profOverride: { 'save.str': 'prof' } }, reg).stat('save.str')).toBe(5)
  })
  it('custom skills and senses', () => {
    const c = { ...mk(), customSkills: [{ id: 'custom_cooking', name: 'Cooking', ability: 'dex' }], profOverride: { 'skill.custom_cooking': 'prof' as const } }
    expect(compute(c, reg).stat('skill.custom_cooking')).toBe(3)
    const dwarf = compute({ ...mk(), speciesId: 'dwarf' }, reg)
    expect(dwarf.stat('sense.darkvision')).toBe(120)
    expect(dwarf.stat('sense.tremorsense')).toBe(0)
  })
})

describe('conditions and effects', () => {
  const base = () => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), classId: 'fighter', level: 1 })
  it('0 HP brings Unconscious with Incapacitated and Prone, and Bloodied', () => {
    const c = base(); c.hp = { ...c.hp, current: 0 }
    const comp = compute(c, reg)
    expect(comp.conditions.map((x) => x.id).sort()).toEqual(['incapacitated', 'prone', 'unconscious'])
    expect(comp.activeEffects).toContain('bloodied')
    expect(comp.stat('speed')).toBe(0)
  })
  it('Hasted adds 2 AC and can be switched off', () => {
    const c = { ...base(), activeEffects: ['hasted'] }
    const ac = compute(base(), reg).stat('ac')
    expect(compute(c, reg).stat('ac')).toBe(ac + 2)
  })
  it('Hidden gives the Invisible condition and ends on attack unless kept', () => {
    const comp = compute({ ...base(), activeEffects: ['hidden'] }, reg)
    expect(comp.conditions.map((x) => x.id)).toContain('invisible')
    expect(comp.rollMods(['attack']).adv.length).toBeGreaterThan(0)
    expect(reg.rules.effects!.find((d) => d.id === 'hidden')!.endsOn).toContain('attack')
    expect(comp.keptBy('hidden')).toEqual([])
  })
  it('initiative proficiency can be overridden', () => {
    const c = { ...base(), profOverride: { initiative: 'prof' as const } }
    expect(compute(c, reg).stat('initiative')).toBe(compute(base(), reg).stat('initiative') + 2)
  })
})

describe('condition endings', () => {
  it('manual Unconscious brings its conditions; ending it leaves Prone', () => {
    const c = { ...newCharacter(reg.rules.abilities.map((a) => a.id)), classId: 'fighter', conditions: ['unconscious'] }
    expect(compute(c, reg).conditions.map((x) => x.id).sort()).toEqual(['incapacitated', 'prone', 'unconscious'])
    expect(endCondition(reg, c.conditions, 'unconscious')).toEqual(['prone'])
  })
})

describe('stable', () => {
  it('three successes at 0 HP make you Stable', () => {
    const c = { ...newCharacter(reg.rules.abilities.map((a) => a.id)), classId: 'fighter' }
    c.hp = { ...c.hp, current: 0 }
    expect(compute(c, reg).activeEffects).not.toContain('stable')
    expect(compute({ ...c, deathSaves: { success: 3, fail: 1 } }, reg).activeEffects).toContain('stable')
  })
})

describe('advantage engine', () => {
  const base = () => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), classId: 'fighter' })
  it('Hasted gives Advantage on Dex saves only', () => {
    const comp = compute({ ...base(), activeEffects: ['hasted'] }, reg)
    expect(comp.rollMods(['d20', 'save', 'save.dex']).adv).toEqual(['Effect: Hasted'])
    expect(comp.rollMods(['d20', 'save', 'save.str']).adv).toEqual([])
  })
  it('Poisoned gives Disadvantage on checks and attacks; Paralyzed auto-fails Str/Dex saves', () => {
    const comp = compute({ ...base(), conditions: ['poisoned', 'paralyzed'] }, reg)
    expect(comp.rollMods(['d20', 'check', 'check.wis', 'skill.perception']).dis).toEqual(['Condition: Poisoned'])
    expect(comp.rollMods(['d20', 'save', 'save.dex']).autoFail).toEqual(['Condition: Paralyzed'])
  })
  it('Exhaustion and Bless add to rolls', () => {
    const comp = compute({ ...base(), exhaustion: 2, activeEffects: ['blessed'] }, reg)
    expect(comp.rollMods(['d20', 'attack', 'attack.melee']).bonus.map((b) => b.expr).sort()).toEqual(['-4', '1d4'])
  })
})

describe('champion crits', () => {
  it('lowers the crit range at levels 3 and 15', () => {
    const at = (level: number) => {
      const c = base()
      Object.assign(c, { level, classId: 'fighter', subclassId: 'champion', speciesId: 'dwarf', backgroundId: 'soldier' })
      return compute(c, reg).stat('critRange')
    }
    expect(at(2)).toBe(20)
    expect(at(3)).toBe(19)
    expect(at(15)).toBe(18)
  })
})

describe('item edits', () => {
  it('changes an inventory item and its attack', () => {
    const c = base()
    c.inventory = [{ uid: 'x', itemId: 'longsword', qty: 1, equipped: true, edits: { name: 'Frostbite', damage: '1d10', extraDamage: [{ dice: '1d6', type: 'cold' }] } }]
    const a = compute(c, reg).attacks.find((x) => x.name === 'Frostbite')!
    expect(a.damage.startsWith('1d10')).toBe(true)
    expect(a.damage.endsWith(' slashing + 1d6 cold')).toBe(true)
    expect(a.damageType).toBe('slashing + 1d6 cold')
  })
})

describe('encumbrance', () => {
  const heavy = (n: number, opt?: string) => {
    const c = base()
    c.baseScores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }
    c.inventory = [{ uid: 'r', custom: { id: 'rock', name: 'Rock', type: 'gear', weight: n }, qty: 1 }]
    if (opt) c.settings = { ...(c.settings ?? {}), options: { ...(c.settings?.options ?? {}), encumbrance: opt } } as typeof c.settings
    return compute(c, reg)
  }
  it('2024: over capacity caps speed at 5 ft, past the drag limit 0', () => {
    expect(heavy(100).stat('speed')).toBe(30)
    expect(heavy(151).stat('speed')).toBe(5)
    expect(heavy(301).stat('speed')).toBe(0)
  })
  it('variant: −10 ft, then −20 ft and disadvantage', () => {
    expect(heavy(60, 'variant').stat('speed')).toBe(20)
    const h = heavy(120, 'variant')
    expect(h.stat('speed')).toBe(10)
    expect(h.rollMods(['save.dex']).dis.length).toBeGreaterThan(0)
  })
})

describe('containers', () => {
  it("doesn't count what's in a Bag of Holding", () => {
    const c = base()
    c.inventory = [
      { uid: 'bag', itemId: 'bag_of_holding', qty: 1, equipped: true },
      { uid: 'pack', itemId: 'backpack', qty: 1, equipped: true },
      { uid: 'r1', custom: { id: 'rock', name: 'Rock', type: 'gear', weight: 100 }, qty: 1, in: 'bag' },
      { uid: 'r2', custom: { id: 'rock2', name: 'Rock', type: 'gear', weight: 10 }, qty: 1, in: 'pack' },
    ]
    expect(compute(c, reg).stat('carried')).toBe(5 + 5 + 10)
  })
})

describe('how the carrying limits are worked out', () => {
  const calcIn = (units: 'imperial' | 'metric' | 'squares', carryBonusLb = 30) => {
    const c = base()
    c.baseScores = { ...c.baseScores, str: 14 }
    c.ownRules = c.ownDisplay = true
    c.settings = { units, options: { carryBonusLb } } as typeof c.settings
    const comp = compute(c, reg)
    return { comp, ...carryCalc(c, comp, reg) }
  }
  it('is written in the chosen unit and adds up', () => {
    const me = calcIn('metric')
    expect(me.comp.units.weight(me.comp.stat('carryingCapacity'))).toBe('120 kg')
    expect(me.calc(15, 1)).toBe('Strength 14 × 7.5 + 15 kg')
    expect(me.calc(30, 2)).toBe('Strength 14 × 15 + 30 kg')
    expect(me.bonus).toBe('+15 kg')
    expect(calcIn('imperial').calc(15, 1)).toBe('Strength 14 × 15 + 30 lb')
    expect(calcIn('squares').bonus).toBe('+30 wt')
    expect(calcIn('metric', -30).calc(15, 1)).toBe('Strength 14 × 7.5 − 15 kg')
  })
  it('typed weights are saved in pounds without drifting', () => {
    const { units } = calcIn('metric').comp
    for (const n of [0, 7.25, 15, -4]) expect(units.weightNum(units.toLb(n))).toBe(n)
    expect(units.toLb(15)).toBe(30)
  })
})

describe('graded encumbrance', () => {
  const load = (n: number, encumbrance = 'graded') => {
    const c = base()
    c.baseScores = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 }
    c.inventory = [{ uid: 'r', custom: { id: 'rock', name: 'Rock', type: 'gear', weight: n }, qty: 1 }]
    c.settings = { ...(c.settings ?? {}), options: { ...(c.settings?.options ?? {}), encumbrance } } as typeof c.settings
    return compute(c, reg)
  }
  it('names the level now and with more or less weight (capacity 150 lb)', () => {
    const names = [15, 16, 49.5, 50, 99, 100, 150, 151, 300, 301].map((n) => loadAt(load(n))?.name)
    expect(names).toEqual(['Light load', 'Normal load', 'Normal load', 'Heavy load', 'Heavy load', 'Encumbered', 'Encumbered', 'Overburdened', 'Overburdened', 'Too heavy to move'])
    expect(loadAt(load(40), 20)).toMatchObject({ id: 'heavy', rank: 2 })
    expect(loadAt(load(40), -30)).toMatchObject({ id: 'light', rank: 0 })
    expect(loadAt(load(40, 'none'), 1000)).toBeNull()
    expect(['standard', 'variant'].map((m) => loadAt(load(120, m))?.name)).toEqual(['Unencumbered', 'Heavily encumbered'])
    expect(loadAt(load(120, 'standard'), 40)?.name).toBe('Over capacity')
  })
  it('calls the effect by the name of the level', () => {
    for (const n of [10, 60, 120, 200, 320]) {
      const comp = load(n), on = comp.activeEffects.map((id) => reg.rules.effects?.find((e) => e.id === id)?.name)
      expect(on).toContain(loadAt(comp)!.name)
    }
  })
  it('steps speed with the load (capacity 150 lb, speed 30)', () => {
    expect(load(10).stat('speed')).toBe(35)   // ≤10%: +10% → +3 → +5
    expect(load(40).stat('speed')).toBe(30)   // normal
    expect(load(60).stat('speed')).toBe(20)   // >33%: −25% → −7.5 → −10
    expect(load(120).stat('speed')).toBe(15)  // >66%: −50%
    expect(load(200).stat('speed')).toBe(5)   // >100%: −75% → −22.5 → −25
    expect(load(200).rollMods(['save.con']).dis.length).toBeGreaterThan(0)
    expect(load(320).stat('speed')).toBe(0)
  })
})

describe('equipping from containers', () => {
  it('armor inside a container gives no AC even if flagged equipped', () => {
    const c = base()
    c.inventory = [
      { uid: 'pack', itemId: 'backpack', qty: 1, equipped: true },
      { uid: 'sh', itemId: 'shield', qty: 1, equipped: true, in: 'pack' },
    ]
    const inBag = compute(c, reg).stat('ac')
    c.inventory[1].in = undefined
    expect(compute(c, reg).stat('ac')).toBe(inBag + 2)
  })
})

describe('attunement', () => {
  it('items that need attunement only work while attuned, and slots are limited', () => {
    const c = base()
    const ring = { id: 'ring', name: 'Ring of Protection', type: 'wondrous', attunement: 'Requires Attunement', effects: [{ add: { ac: 1 } }] }
    c.inventory = [{ uid: 'r', custom: ring, qty: 1, equipped: true }]
    const off = compute(c, reg)
    c.inventory[0].attuned = true
    const on = compute(c, reg)
    expect(on.stat('ac')).toBe(off.stat('ac') + 1)
    expect(on.stat('attunementSlots')).toBe(3)
    c.inventory.push(...[1, 2, 3].map((i) => ({ uid: `x${i}`, custom: { ...ring, id: `r${i}` }, qty: 1, attuned: true })))
    expect(compute(c, reg).warnings.some((w) => w.includes('attunement slots'))).toBe(true)
  })
  it('effects marked withoutAttunement work unattuned', () => {
    const c = base()
    c.inventory = [{ uid: 'r', qty: 1, equipped: true, custom: { id: 'blade', name: 'Odd Blade', type: 'wondrous', attunement: 'Requires Attunement',
      effects: [{ add: { ac: 1 }, withoutAttunement: true }, { add: { initiative: 2 } }] } }]
    const off = compute(c, reg)
    c.inventory = []
    const none = compute(c, reg)
    expect(off.stat('ac')).toBe(none.stat('ac') + 1)
    expect(off.stat('initiative')).toBe(none.stat('initiative'))
  })
})
