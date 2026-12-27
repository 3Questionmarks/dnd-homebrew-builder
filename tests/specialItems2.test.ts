import { describe, expect, it } from 'vitest'
import { bodyOf, hpLeft, isBroken, partsOf, setBodyHp } from '../src/engine/body'
import { brew, brews } from '../src/engine/brew'
import { passTime } from '../src/engine/clock'
import { compute, itemOf } from '../src/engine/compute'
import { fillContents, kindsOf, pull, randomIn, receiveGift, rowAt, setCount, shuffle, startContents, tableOf, tipOut } from '../src/engine/contents'
import { buildRegistry } from '../src/engine/loader'
import { change, drinkOf, mixAt, mixed, potionsOn, sip } from '../src/engine/mixing'
import { clash, destroyBoth, store } from '../src/engine/moveItems'
import { chargesLeft, powerStop, settlePowers, usePower } from '../src/engine/powers'
import { rollTrait } from '../src/engine/traits'
import type { Character, InventoryEntry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry([])
const item = (id: string, more: Partial<InventoryEntry> = {}): InventoryEntry => ({ uid: id, itemId: id, qty: 1, equipped: true, attuned: true, ...more })
const make = (...inventory: InventoryEntry[]): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), level: 5, classId: 'fighter', speciesId: 'human', inventory, clock: { day: 3, sec: 36000 } })
const comp = (c: Character) => compute(c, reg)
/** dice that come up in this order, then 1 */
const dice = (...l: number[]) => () => l.shift() ?? 1
const def = (id: string) => itemOf(reg, item(id))!
const power = (c: Character, name: string) => comp(c).powers.find((x) => x.p.name === name)!

describe('things that hold different things', () => {
  it('reads what they can be from the table', () => {
    expect(tableOf(def('bag_of_beans').description)!.rows).toHaveLength(12)
    expect(kindsOf(def('deck_of_illusions'))).toHaveLength(33); expect(kindsOf(def('robe_of_useful_items'))).toHaveLength(19)
    expect(kindsOf(def('robe_of_useful_items')).map((k) => k.name)).toContain('Window')
    expect(rowAt(def('wand_of_wonder').description, '1d100', 23)!.text).toMatch(/Stunned/); expect(rowAt(def('bag_of_beans').description, '1d100', 100)!.text).toMatch(/beanstalk/)
  })
  it('gives only items that exist', () => {
    for (const it of Object.values(reg.items)) for (const k of kindsOf(it)) for (const g of k.gives?.items ?? []) expect(g.custom ?? reg.itemAlias[g.item!] ?? reg.items[g.item!], `${it.name}: ${k.name}`).toBeTruthy()
  })
  it('gives the beans that were chosen, and rolls the rest', () => {
    const it = def('bag_of_beans')
    let e = item('bag_of_beans')
    e = setCount(it, e, '91', 2); e = setCount(it, e, undefined, 1)
    expect(chargesLeft(it, e)).toBe(3); expect(randomIn(it, e)).toBe(1)
    const a = pull(it, e, dice(1))!
    expect(a.kind.text).toMatch(/pyramid/); expect(a.rolled).toBe(false); expect(a.after.holds).toEqual({ 91: 1 })
    const b = pull(it, e, dice(3, 5))!
    expect(b.kind.text).toMatch(/geyser/); expect(b.rolled).toBe(true); expect(b.after.holds).toEqual({ 91: 2 })
    expect(tipOut(it, e, 2, dice(1, 1)).holds).toEqual({})
  })
  it('has a deck of 34, some of them missing, drawn in the order it was shuffled to', () => {
    const it = def('deck_of_illusions'), full = fillContents(it, item('deck_of_illusions', { chargesMax: 34 }), dice(), () => 0), some = startContents(it, item('deck_of_illusions', { chargesMax: 20 }), dice())
    expect(full.holds!['97']).toBe(2); expect(Object.values(full.holds!).reduce((a, b) => a + b)).toBe(34); expect(Object.values(some.holds!).reduce((a, b) => a + b)).toBe(20)
    const s = shuffle(it, full, (n) => n), first = pull(it, s, dice())!
    expect(s.order).toHaveLength(34); expect(first.kind.id).toBe(s.order![0]); expect(first.after.order).toEqual(s.order!.slice(1))
  })
  it('turns patches into things, the ones it always has included', () => {
    const it = def('robe_of_useful_items'), e = startContents(it, item('robe_of_useful_items', { chargesMax: 20 }), dice())
    expect(e.holds!.dagger).toBe(2); expect(randomIn(it, e)).toBe(8)
    const p = pull(it, e, dice(62), '?')!, c = receiveGift(make(e), p.kind.gives, reg, () => 'new')
    expect(itemOf(reg, c.inventory[1])!.name).toBe('Potion of Healing'); expect(c.inventory[1].qty).toBe(4)
    expect(receiveGift(make(), pull(it, e, dice(3), '?')!.kind.gives, reg, () => 'x').currency.gp ?? 0).toBeGreaterThanOrEqual(100)
    // once it's down to the random ones, the lanterns don't come back
    const last = { ...item('robe_of_useful_items', { chargesMax: 1 }), holds: {} }
    expect(pull(it, last, dice(1, 98))!.kind.name).toBe('Portable Ram')
  })
})

describe('extradimensional spaces', () => {
  const hole = item('portable_hole', { equipped: false }), bag = item('bag_of_holding', { equipped: false }), sack = item('sack', { equipped: false })
  it('warns when one goes into another, however deep', () => {
    expect(clash([hole, bag], hole, 'bag_of_holding', reg)?.uid).toBe('bag_of_holding')
    expect(clash([{ ...hole, in: 'sack' }, bag, sack], sack, 'bag_of_holding', reg)?.uid).toBe('bag_of_holding')
    expect(clash([hole, bag, { ...sack, in: 'bag_of_holding' }], hole, 'sack', reg)?.uid).toBe('bag_of_holding')
    expect(clash([hole, sack], hole, 'sack', reg)).toBeUndefined(); expect(clash([sack, bag], sack, 'bag_of_holding', reg)).toBeUndefined()
  })
  it('destroys both and what is in them', () => {
    const inv = [hole, bag, { ...item('dagger'), in: 'bag_of_holding' }, { ...item('rope'), in: 'portable_hole' }, item('mirror')]
    expect(destroyBoth(inv, hole, bag).map((x) => x.uid)).toEqual(['mirror'])
    expect(store(inv, 'portable_hole', 1, 'bag_of_holding', reg, 'n').find((x) => x.uid === 'portable_hole')!.in).toBe('bag_of_holding')
  })
  it('swallows what is in a Bag of Devouring once a day', () => {
    const c = make(item('bag_of_devouring'), { ...item('dagger'), in: 'bag_of_devouring' }), after = usePower(c, comp(c), power(c, 'Swallow Contents'))
    expect(after.inventory.map((e) => e.uid)).toEqual(['bag_of_devouring']); expect(powerStop(after, comp(after), power(after, 'Swallow Contents'))).toBe('Used until dawn')
  })
})

describe('mixing potions', () => {
  it('has a result for every roll', () => { for (let n = 1; n <= 100; n++) expect(mixAt(reg, n), String(n)).toBeTruthy(); expect(mixAt(reg, 1)!.does).toBe('explode'); expect(mixAt(reg, 100)!.does).toBe('forever') })
  it('adds the results up', () => {
    const times = (...s: Parameters<typeof mixed>[1]) => mixed(reg, s).doses.map((d) => d.times)
    expect(times({ row: 'half' })).toEqual([0.5, 0.5]); expect(times({ row: 'double', which: 'new' })).toEqual([1, 2]); expect(times({ row: 'one', which: 'old' })).toEqual([0, 1])
    expect(times({ row: 'half' }, { row: 'half' })).toEqual([0.25, 0.25, 0.5]); expect(times({ row: 'double', which: 'old' }, { row: 'none' })).toEqual([0, 0, 0])
    expect(mixed(reg, [{ row: 'explode' }]).explodes).toBe(true); expect(mixed(reg, [{ row: 'poison' }]).poison).toBe(true)
    expect(mixed(reg, [{ row: 'forever', which: 'new' }]).doses).toEqual([{ times: 0 }, { times: 1, forever: true }])
  })
  const heal = def('potion_of_healing'), hero = def('potion_of_heroism')
  it('halves, doubles and makes permanent', () => {
    const c = { ...make(), hp: { current: 1, temp: 0 } } as Character, p = drinkOf(heal)!, max = comp(c).stat('hp')
    expect(sip(c, reg, heal, p, { times: 0 }, 9, max, 'standard')).toBe(c); expect(sip(c, reg, heal, p, { times: 0.5 }, 4, max, 'standard').hp.current).toBe(5)
    expect(comp(sip(c, reg, heal, p, { times: 1, forever: true }, 7, max, 'standard')).stat('hp')).toBe(max + 7)
    const on = sip(c, reg, hero, drinkOf(hero)!, { times: 0.5 }, 0, max, 'standard'), id = on.activeEffects![0]
    expect(on.effectRounds![id]).toBe(300); expect(on.hp.temp).toBe(5); expect(potionsOn(on, reg).map((x) => x.it.name)).toEqual(['Potion of Heroism'])
    expect(change(on, id, { times: 2 }).effectRounds![id]).toBe(600); expect(change(on, id, { times: 0 }).activeEffects).toEqual([])
    const forever = change(on, id, { times: 1, forever: true })
    expect(forever.activeEffects).toEqual([id]); expect(forever.effectRounds![id]).toBeUndefined()
  })
})

describe('the rest of them', () => {
  it('brews at the end of a rest, and the potion fades after a day', () => {
    const c = make(item('cauldron_of_rebirth')), list = brews(c, reg), after = brew(c, list)
    expect(list[0].name).toBe('Potion of Healing (Greater)'); expect(itemOf(reg, after.inventory[1])!.name).toBe('Potion of Healing (Greater)')
    expect(passTime(after, 23 * 3600, reg).inventory).toHaveLength(2); expect(passTime(after, 24 * 3600, reg).inventory).toHaveLength(1)
    expect(brews(make(item('cauldron_of_rebirth', { attuned: false })), reg)).toEqual([])
  })
  it('counts the Hit Points of each part of a tower', () => {
    const c = setBodyHp(make(item('daerns_instant_fortress')), reg, 'daerns_instant_fortress', 0, 'Door'), e = c.inventory[0], b = partsOf(bodyOf(itemOf(reg, e))!)
    expect(b.map((x) => hpLeft(x, e))).toEqual([100, 0, 100]); expect(isBroken(itemOf(reg, e), e)).toBe(false); expect(e.attuned).toBe(true)
  })
  it('is a boat while unfolded, and gone with it', () => {
    const c = make(item('folding_boat')), out = usePower(c, comp(c), power(c, 'Second Command Word')), it = itemOf(reg, out.inventory[0])!
    expect(bodyOf(itemOf(reg, c.inventory[0]))).toBeUndefined(); expect(bodyOf(it)).toMatchObject({ ac: 15, hp: 100, threshold: 10 })
    const hit = setBodyHp(out, reg, 'folding_boat', 40)
    expect(hpLeft(bodyOf(it)!, hit.inventory[0])).toBe(40); expect(isBroken(it, setBodyHp(out, reg, 'folding_boat', 0).inventory[0])).toBe(true)
  })
  it('puts runes on a Moonblade', () => {
    const blade = (...ids: string[]) => comp(make(item('moonblade', { baseId: 'longsword', traits: ids.map((id) => ({ id })) }))).attacks.find((a) => a.itemUid === 'moonblade')!
    expect(blade('rune_bonus', 'rune_bonus').toHit! - blade().toHit!).toBe(2); expect(blade('rune_force', 'rune_force').damage).toContain('2d6'); expect(blade('rune_crit').crit).toBe(19); expect(blade('rune_thrown').properties).toContain('thrown')
    const d = dice(1, 1, 1, 82)
    let l = [rollTrait(reg, [], 'rune', d)!]
    l = [...l, rollTrait(reg, l, 'rune', d)!]; l = [...l, rollTrait(reg, l, 'rune', d)!]
    expect(l.map((t) => t.id)).toEqual(['rune_bonus', 'rune_bonus', 'rune_crit'])
    expect(comp(make(item('moonblade', { baseId: 'longsword', attuned: false, traits: [{ id: 'rune_crit' }] }))).attacks[0].crit).toBeUndefined()
  })
  it('resists fire only while the helm has rubies', () => {
    const c = (ruby: number) => comp(make(item('helm_of_brilliance', { poolMax: { diamond: 1, ruby, fire_opal: 0, opal: 1 } })))
    const has = (m: ReturnType<typeof comp>) => JSON.stringify(m.defenses ?? '').includes('fire')
    expect(has(c(2))).toBe(true); expect(has(c(0))).toBe(false)
    const n = make(item('helm_of_brilliance', { poolMax: { diamond: 1, ruby: 1, fire_opal: 0, opal: 1 } }))
    expect(powerStop(n, comp(n), power(n, 'Fire Opal Flames'))).toBe('It has no fire opals left')
  })
  it('grows a shrub for 30 days, and the pot breaks', () => {
    const c = make(item('pot_of_awakening')), on = usePower(c, comp(c), power(c, 'Plant a Shrub')), id = on.activeEffects![0]
    expect(on.effectRounds![id]).toBe(30 * 14400)
    const done = { ...on, activeEffects: [], effectRounds: {} }, stopped = { ...on, activeEffects: [] }
    expect(settlePowers(done, comp(done)).inventory).toEqual([]); expect(settlePowers(stopped, comp(stopped)).inventory).toHaveLength(1)
  })
})
