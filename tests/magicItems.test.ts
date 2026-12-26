import { describe, expect, it } from 'vitest'
import { compute, SENSE_KINDS, SPEED_KINDS } from '../src/engine/compute'
import { resolveItem, versionsOf } from '../src/engine/items'
import { buildRegistry } from '../src/engine/loader'
import type { Character, InventoryEntry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry([])
const ids = reg.rules.abilities.map((a) => a.id)
const make = (inventory: InventoryEntry[], more: Partial<Character> = {}) => compute({ ...newCharacter(ids), ownRules: true, level: 5, classId: 'fighter', speciesId: 'human', inventory, ...more }, reg)
const item = (name: string, more: Partial<InventoryEntry> = {}): InventoryEntry => ({ uid: name, itemId: Object.values(reg.items).find((i) => i.name === name)!.id, qty: 1, equipped: true, attuned: true, ...more })
const plain = make([])
const wearing = (name: string, more: Partial<InventoryEntry> = {}, char: Partial<Character> = {}) => make([item(name, more)], char)
const defenses = (c: ReturnType<typeof make>) => c.defenses.map((d) => d.key)

describe('every magic item', () => {
  it('works without errors, and its numbers are explained', () => {
    const magic = Object.values(reg.items).filter((i) => i.tags?.includes('magic'))
    expect(magic.length).toBeGreaterThan(300)
    for (const fam of magic) for (const v of versionsOf(reg, fam)) {
      const e = { uid: 'a', itemId: fam.id, variant: v.variantId, baseId: fam.baseOptions?.[0], qty: 1, equipped: true, attuned: true }
      const c = make([e]), name = resolveItem(reg, fam.id, e)!.name
      expect(c.errors, name).toEqual([])
      for (const s of ['ac', 'hp', 'prof', 'speed', ...ids.flatMap((a) => [`score.${a}`, `save.${a}`]), ...SPEED_KINDS.map((k) => `speed.${k}`), ...SENSE_KINDS.map((k) => `sense.${k}`)]) {
        expect(c.explain(s).filter((p) => p.label === 'Other'), `${name}: ${s}`).toEqual([])
      }
      for (const a of c.attacks) expect([...a.hitParts, ...a.damageParts].filter((p) => p.label === 'Other'), name).toEqual([])
      if (/\byou gain a \+\d bonus to attack rolls and damage rolls made with this/i.test(v.description ?? '')) expect(resolveItem(reg, fam.id, e)!.bonus, name).toBeGreaterThan(0)
    }
  })
})

describe('worn and held items', () => {
  it('give Armor Class, saves, scores, speeds and senses', () => {
    const cloak = wearing('Cloak of Protection')
    expect(cloak.stat('ac')).toBe(plain.stat('ac') + 1)
    expect(cloak.stat('save.wis')).toBe(plain.stat('save.wis') + 1)
    expect(wearing('Headband of Intellect').stat('score.int')).toBe(19)
    expect(wearing('Goggles of Night').stat('sense.darkvision')).toBe(60)
    expect(wearing('Goggles of Night', {}, { speciesId: 'dwarf' }).stat('sense.darkvision')).toBe(180)
    expect(wearing('Dragon Scale Mail', { variant: 'dragon_scale_mail_red' }).stat('ac')).toBe(15)
    expect(defenses(wearing('Dragon Scale Mail', { variant: 'dragon_scale_mail_red' }))).toContain('resist.fire')
    expect(wearing('Ioun Stone', { variant: 'ioun_stone_mastery' }).stat('prof')).toBe(4)
    expect(wearing('Ioun Stone', { variant: 'ioun_stone_strength' }).stat('score.str')).toBe(12)
    expect(wearing('Elven Chain', {}, { classId: undefined }).warnings.join()).not.toMatch(/Not proficient/)
  })
  it('do nothing without the attunement they need', () => {
    expect(wearing('Cloak of Protection', { attuned: false }).stat('ac')).toBe(plain.stat('ac'))
    const a = wearing('Holy Avenger', { attuned: false, baseId: 'longsword' }).attacks[0], b = wearing('Holy Avenger', { baseId: 'longsword' }).attacks[0]
    expect(b.toHit! - a.toHit!).toBe(3)
    expect(wearing('Frost Brand', { attuned: false, baseId: 'longsword' }).attacks[0].damage).toBe('1d8')
  })
  it('depend on what else is worn, and who wears them', () => {
    expect(wearing('Bracers of Defense').stat('ac')).toBe(plain.stat('ac') + 2)
    expect(make([item('Bracers of Defense'), item('Leather Armor')]).stat('ac')).toBe(11)
    expect(wearing('Robe of the Archmagi').stat('ac')).toBe(15)
    expect(defenses(wearing('Belt of Dwarvenkind'))).toContain('resist.poison')
    expect(wearing('Belt of Dwarvenkind', {}, { speciesId: 'elf' }).stat('sense.darkvision')).toBe(60)
    expect(wearing('Belt of Dwarvenkind', {}, { speciesId: 'dwarf' }).effects.filter((e) => e.source === 'Belt of Dwarvenkind' && e.effect.when).length).toBe(1)
  })
  it('keep up with your Speed, but not past what stops you', () => {
    const boots = 'Slippers of Spider Climbing'
    expect(wearing(boots).stat('speed.climb')).toBe(30)
    expect(wearing(boots, {}, { activeEffects: ['hasted'] }).stat('speed.climb')).toBe(60)
    expect(wearing(boots, {}, { activeEffects: ['dashing', 'hasted'] }).stat('speed.climb')).toBe(120)
    expect(wearing(boots, {}, { conditions: ['grappled'] }).stat('speed.climb')).toBe(0)
    expect(wearing('Cloak of the Manta Ray', {}, { conditions: ['restrained'] }).stat('speed.swim')).toBe(0)
  })
  it('Boots of Striding and Springing ignore the weight you carry', () => {
    const heavy = { uid: 'x', itemId: 'plate_armor', qty: 3 }
    expect(make([heavy]).stat('speed')).toBe(5)
    expect(make([heavy, item('Boots of Striding and Springing')]).stat('speed')).toBe(30)
  })
  it('work from a bag when they only have to be on you', () => {
    for (const more of [{ equipped: false }, { equipped: false, in: 'bag' }]) expect(wearing('Stone of Good Luck (Luckstone)', more).stat('save.str')).toBe(plain.stat('save.str') + 1)
    expect(wearing('Cloak of Protection', { equipped: false }).stat('ac')).toBe(plain.stat('ac'))
    const two = make([item('Stone of Good Luck (Luckstone)'), item('Stone of Good Luck (Luckstone)', { uid: 'b', equipped: false })])
    expect(two.stat('save.str')).toBe(plain.stat('save.str') + 1)
  })
})

describe('magic weapons', () => {
  it('add their bonus, their extra damage and their own type and range', () => {
    expect(wearing('Vicious Weapon', { baseId: 'longsword' }).attacks[0].damage).toBe('1d8 + 2d6')
    expect(wearing('Frost Brand', { baseId: 'longsword' }).attacks[0].damage).toBe('1d8 slashing + 1d6 cold')
    // its blade is out
    const sun = wearing('Sun Blade', {}, { activeEffects: ['item:Sun Blade:conjure_blade::sun_blade'], baseScores: { str: 8, dex: 18, con: 10, int: 10, wis: 10, cha: 10 } }).attacks[0]
    expect(sun).toMatchObject({ damage: '1d8+6', damageType: 'radiant', ability: 'dex' })
    expect(wearing('Dwarven Thrower').attacks[0]).toMatchObject({ range: '20/60', properties: ['versatile', 'thrown'], damage: '1d8+3' })
  })
  it('made from a weapon you are proficient with are ones you are proficient with', () => {
    const c = make([item('Weapon, +1, +2, or +3', { variant: 'weapon_1', baseId: 'longbow' }), item('Bracers of Archery')], { classId: undefined })
    const bow = c.attacks.find((a) => a.name === '+1 Longbow')!
    expect(bow.proficient).toBe(true)
    expect(bow.damage).toBe('1d8+3')
  })
  it('include staffs, and the rod and wand that work as a Mace', () => {
    expect(wearing('Staff of Striking').attacks[0]).toMatchObject({ name: 'Staff of Striking', damage: '1d6+3', altDamage: '1d8+3', damageType: 'bludgeoning' })
    expect(wearing('Staff of Flowers').attacks[0].damage).toBe('1d6')
    expect(wearing('Wand of Orcus').attacks[0].damage).toBe('1d6+3 bludgeoning + 2d12 necrotic')
    expect(wearing('Wand of Web').attacks.some((a) => a.itemUid)).toBe(false)
  })
  it('and wraps change Unarmed Strikes', () => {
    const fist = (c: ReturnType<typeof make>) => c.attacks.find((a) => a.name === 'Unarmed Strike')!
    const wraps = fist(wearing('Wraps of Unarmed Power, +1, +2, or +3', { variant: 'wraps_of_unarmed_power_2' }))
    expect(wraps.toHit! - fist(plain).toHit!).toBe(2)
    expect(wraps.damage).toBe('1+2')
    expect(fist(wearing('Demon Armor', { baseId: 'plate_armor' }))).toMatchObject({ damage: '1d8+1', damageType: 'slashing' })
  })
})
