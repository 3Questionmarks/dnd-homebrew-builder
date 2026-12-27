import { describe, expect, it } from 'vitest'
import { noAmmo } from '../src/engine/ammo'
import { compute } from '../src/engine/compute'
import { pull } from '../src/engine/contents'
import { giveIn, restSaved, restSaves, settleCurses } from '../src/engine/curses'
import { roll, setD20 } from '../src/engine/dice'
import { against, attackHits, foesOf, spendHit, withShot } from '../src/engine/hits'
import { resolveItem, versionsOf } from '../src/engine/items'
import { buildRegistry } from '../src/engine/loader'
import { chargesLeft, dawnCharges, powersOf, powerStop, usePower } from '../src/engine/powers'
import type { Character, InventoryEntry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry([]), abilities = reg.rules.abilities.map((a) => a.id)
const BOOK = 'The Book of Many Things', mine = Object.values(reg.items).filter((i) => i.book === BOOK)
const find = (name: string) => { const it = Object.values(reg.items).find((i) => i.name === name); if (!it) throw new Error(name); return it }
const entry = (name: string, more: Partial<InventoryEntry> = {}): InventoryEntry => { const it = find(name); return { uid: 'a', itemId: it.id, baseId: it.baseOptions?.[0], qty: 1, equipped: true, attuned: true, ...more } }
const make = (name: string, more: Partial<Character> = {}, e: Partial<InventoryEntry> = {}): Character => ({ ...newCharacter(abilities), ownRules: true, level: 5, classId: 'fighter', speciesId: 'human', inventory: [entry(name, e)], clock: { day: 3, sec: 12 * 3600 }, ...more })
const comp = (c: Character) => compute(c, reg)
const power = (c: Character, name: string) => { const x = comp(c).powers.find((p) => p.p.name === name); if (!x) throw new Error(name); return x }
const use = (c: Character, name: string, n?: number) => usePower(c, comp(c), power(c, name), n)
const attack = (c: Character) => comp(c).attacks.find((a) => a.itemUid === 'a')!
const hits = (c: Character) => attackHits(c, comp(c), reg, attack(c))

describe('The Book of Many Things', () => {
  it('has its 56 items with their text, a rarity and a value', () => {
    const shown = mine.filter((i) => i.rarity || i.variants)
    expect(shown.length).toBeGreaterThanOrEqual(56)
    for (const it of shown.flatMap((i) => versionsOf(reg, i))) { expect(it.description?.length, it.name).toBeGreaterThan(80); expect(it.rarity, it.name).toBeTruthy(); expect(it.value, it.name).toBeGreaterThan(0) }
  })
  it("doesn't take the page of the weapon it's made from", () => expect(resolveItem(reg, 'clockwork_armor', { baseId: 'plate_armor' })).toMatchObject({ book: BOOK, page: undefined }))
  it('finds the bases each weapon can be made from', () => {
    const names = (n: string) => find(n).baseOptions!.map((b) => reg.items[b].name).sort()
    expect(names("Fool's Blade")).toEqual(['Greatsword', 'Longsword', 'Rapier', 'Scimitar', 'Shortsword'])
    expect(names('Glimmering Moonbow')).toEqual(['Longbow', 'Shortbow'])
    expect(names('Starshot Crossbow')).toEqual(['Hand Crossbow', 'Heavy Crossbow', 'Light Crossbow'])
    expect(names('Forcebreaker Weapon')).toContain('Maul'); expect(names('Forcebreaker Weapon')).not.toContain('Longsword')
    expect(names("Weapon of Throne's Command")).toContain('Longsword'); expect(names("Weapon of Throne's Command")).not.toContain('Dagger')
  })
})

describe('attacks', () => {
  it("offers Baleful Talon's damage from a 19", () => expect(hits(make('Baleful Talon'))[0]).toMatchObject({ on20: 19, dice: '6d6 necrotic', saved: 'half' }))
  it('gives what is picked before the attack: Advantage, a bonus or a wider Critical Hit', () => {
    const c = make('Tidecaller Trident'), a = attack(c)
    expect(against(a, () => true, comp(c)).adv).toEqual(['Underwater']); expect(against(a, () => false, comp(c)).adv).toBeUndefined()
    const bow = make('Glimmering Moonbow'), shot = withShot(attack(bow), resolveItem(reg, find('Bloodseeker Ammunition').id))
    expect(foesOf(shot)).toHaveLength(1); expect(against(shot, () => true, comp(bow)).adv).toEqual(['Missing Hit Points'])
    const cut = make('Fate Cutter Shears'), sever = hits(cut).find((h) => h.name === 'Sever Threads')!, after = spendHit(cut, comp(cut), sever)
    expect(foesOf(attack(cut))).toEqual([]); expect(against(attack(after), () => true, comp(after)).crit).toBe(19)
    const fool = use(make("Fool's Blade"), "Fool's Feint")
    expect(against(attack(fool), () => true, comp(fool)).adv).toHaveLength(1)
  })
  it("adds the Melody of Precision for those proficient in Performance", () => {
    const c = make('Bow of Melodies'), a = attack(c), more = (level: string) => { const d = { ...c, proficiencies: { 'skill.performance': level } } as unknown as Character, m = comp(d); return { got: against(attack(d), (n) => /Precision/.test(n), m).toHit! - a.toHit!, has: m.evalF('has.skill.performance'), exp: m.evalF('expert.skill.performance') } }
    const none = against(a, () => true, comp(c)).toHit! - a.toHit!
    expect(none).toBe(0)
    for (const l of ['prof', 'expertise']) { const r = more(l); expect(r.got).toBe(r.has ? (r.exp ? 2 : 1) : 0) }
  })
  it('makes its own ammunition, and the crossbow has no Loading', () => {
    const c = make('Starshot Crossbow'), a = attack(c)
    expect(a.makesAmmo).toBe(true); expect(a.properties).not.toContain('loading'); expect(noAmmo(c, reg, a)).toBe('')
    expect(attack(use(c, 'Flames')).damage).toMatch(/2d8 fire/)
    expect(comp(use(c, 'Rogue')).conditions.map((x) => x.id)).toContain('invisible')
    const lit = use(c, 'Balance'), healed = usePower(lit, comp(lit), power(lit, 'Heal'))
    expect(chargesLeft(find('Starshot Crossbow'), lit.inventory[0])).toBe(2); expect(healed.activeEffects ?? []).toEqual([])
  })
  it('hits harder with half its Hit Points or fewer (Bloodrage Greataxe)', () => {
    const c = make('Bloodrage Greataxe'), max = comp(c).stat('hp'), at = (n: number) => attack({ ...c, hp: { ...c.hp, current: n } })
    expect(at(Math.floor(max / 2)).toHit).toBe(at(max).toHit! + 2); expect(at(Math.floor(max / 2)).damage).not.toBe(at(max).damage)
  })
  it('turns the key into a longsword and the hammer +3', () => {
    const c = make("Warrior's Passkey"), key = use(c, 'Transform into Longsword')
    expect(attack(c)).toBeUndefined()
    expect(attack(key).damage).toMatch(/^1d10/); expect(attack(key).damageType).toBe('force'); expect(attack(key).altDamage).toBeUndefined(); expect(attack(key).proficient).toBe(true)
    const h = make('Hammer of Runic Focus'); expect(attack(use(h, 'Rune Circle')).toHit).toBe(attack(h).toHit! + 3)
  })
  it('throws the shield and the cards', () => {
    const c = make('Boomerang Shield'), shields = comp(c).attacks.filter((a) => a.name === 'Boomerang Shield')
    expect(shields).toHaveLength(1); expect(shields[0].damage).toMatch(/^1d6/)
    expect(comp(c).stat('ac')).toBeGreaterThan(comp({ ...c, inventory: [] }).stat('ac'))
    expect(comp(make("Card Sharp's Deck")).attacks.find((a) => a.name === 'Deadly Deal')!.damage).toBe('1d8')
  })
  it('strengthens Unarmed Strikes', () => {
    const it = find('Wraps of Unarmed Prowess'), to = (variant: string) => comp(make('Wraps of Unarmed Prowess', {}, { variant })).attacks.find((a) => a.name === 'Unarmed Strike')!.toHit!
    expect(to(it.variants![2].id) - to(it.variants![0].id)).toBe(2)
  })
})

describe('the d20', () => {
  it('becomes another number, whether it was rolled alone or with Advantage', () => {
    const r = { ...roll('1d20 + 5', 'Check') }, t = setD20(r, 10, 'Clockwork Armor')!
    expect(t.total).toBe(15); expect(t.natural).toBe(10); expect(setD20(roll('2d6', ''), 10, '')).toBeNull()
  })
  it('is offered by the armor and the mask where a roll is made', () => {
    expect(comp(make('Clockwork Armor')).rollHelp.find((h) => h.d20)).toMatchObject({ on: ['d20'], d20: 10, power: power(make('Clockwork Armor'), 'Turn to 10').p.id })
    expect(comp(make("Jester's Mask")).rollHelp.find((h) => h.d20)).toMatchObject({ on: ['d20'], d20: 20, only: 1, power: power(make("Jester's Mask"), 'Topsy-Turvy').p.id })
  })
})

describe('curses', () => {
  it("slows whoever attunes to the Shield of the Tortoise", () => {
    const c = make('Shield of the Tortoise', {}, { attuned: undefined }), on = settleCurses({ ...c, inventory: [{ ...c.inventory[0], attuned: true }] }, reg)
    expect(comp(on).stat('speed')).toBe(15); expect(comp(on).rollMods(['d20', 'initiative']).is).toMatchObject({ n: 1 })
    expect(comp(on).stat('ac')).toBe(comp(make('Shield of the Tortoise', {}, { attuned: undefined, equipped: false })).stat('ac') + 3)
  })
  it('asks for the Voidwalker save once after each Long Rest', () => {
    const c = settleCurses(make('Voidwalker Armor', { lastRestEnd: 1000 }), reg)
    expect(restSaves(c, reg)).toEqual([])
    const rested = { ...c, lastRestEnd: 2000 }, ask = restSaves(rested, reg)
    expect(ask[0].hurt).toMatchObject({ ability: 'cha', dc: 11 })
    expect(restSaves(restSaved(rested, ask[0]), reg)).toEqual([])
    const lost = comp(restSaved(giveIn(rested, ask[0]), ask[0]))
    expect(lost.errors).toEqual([]); expect(restSaves(giveIn(rested, ask[0]), reg)).toEqual([])
  })
})

describe('charges and decks', () => {
  it('reads how many come back at dawn', () => {
    expect(dawnCharges(find("Ring of Puzzler's Wit"))).toBe('1d4 − 1')
    for (const [n, d] of [['Crown of Whirling Comets', '1d6'], ['Armor of Weightlessness', '1d4 + 1'], ['Starshot Crossbow', '1d3'], ['Hammer of Runic Focus', '1d3'], ['Blasted Goggles', '1d3']]) expect(dawnCharges(find(n)), n).toBe(d)
  })
  it('casts one of two spells a day from the Armor of the Fallen', () => {
    const c = make('Armor of the Fallen'), after = use(c, 'Speak with Dead')
    expect(powerStop(after, comp(after), power(after, 'Animate Dead'))).not.toBe('')
  })
  it('takes the 32 cards of the Deck of Miscellany, once each', () => {
    const it = find('Deck of Miscellany')
    let e = entry('Deck of Miscellany')
    const first = pull(it, e, () => 1, 'iron_pot_6_')!
    expect(first.kind.name).toBe('Iron pot (6♦)')
    for (const f of it.inside!.fixed!) for (const g of f.gives?.items ?? []) if (g.item) expect(reg.items[g.item] ?? reg.itemAlias[g.item], f.name).toBeTruthy()
    expect(new Set(it.inside!.fixed!.map((f) => f.name)).size).toBe(32)
    e = { ...e, ...first.after }; expect(e.holds?.iron_pot_6_).toBeUndefined()
  })
  it('spends a Hit Point Die only while there is one', () => {
    const c = make("Fate Dealer's Deck", {}, { variant: find("Fate Dealer's Deck").variants![0].id })
    expect(powerStop(c, comp(c), power(c, 'Heal'))).toBe('')
    const out = { ...c, hitDiceUsed: 5 }; expect(powerStop(out, comp(out), power(out, 'Heal'))).toBe('No Hit Point Dice left')
  })
  it('keeps the spells of each Sage’s Signet', () => { for (const v of versionsOf(reg, find("Sage's Signet"))) expect(powersOf(v).filter((p) => p.spell), v.name).toHaveLength(3) })
})
