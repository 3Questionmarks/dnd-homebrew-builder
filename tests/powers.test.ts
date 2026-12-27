import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { passTime } from '../src/engine/clock'
import { handsStopSpell, hold } from '../src/engine/equipment'
import { resolveItem, versionsOf } from '../src/engine/items'
import { buildRegistry } from '../src/engine/loader'
import { chargesGone, coat, coatable, costOf, isSwitch, lastCharge, entriesOf, entryFor, overPowers, powersOf, powerStop, setUses, usesOf, restPowers, settlePowers, usePower } from '../src/engine/powers'
import { applyCast, asksFirst, gain } from '../src/engine/casts'
import { effectDef } from '../src/engine/effects'
import { bestOf, findable, fire, leaveSpent, mustPick, noAmmo, recover, setFaded, shotsFor, spentAmmo, type Spent } from '../src/engine/ammo'
import { markUse } from '../src/engine/marks'
import { applySettings, settingsOf } from '../src/engine/settings'
import { drawn } from '../src/engine/odd'
import { kindOf } from '../src/engine/standard'
import { newTurn } from '../src/engine/turns'
import type { Character, InventoryEntry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry([])
const ids = reg.rules.abilities.map((a) => a.id)
const item = (name: string, more: Partial<InventoryEntry> = {}): InventoryEntry => ({ uid: name.replace(/\W/g, ''), itemId: Object.values(reg.items).find((i) => i.name === name)!.id, qty: 1, equipped: true, attuned: true, ...more })
const make = (...inventory: InventoryEntry[]): Character => ({ ...newCharacter(ids), ownRules: true, settings: { options: { equipSlots: 'rules' } } as unknown as Character['settings'], level: 5, classId: 'fighter', speciesId: 'human', inventory, clock: { day: 0, sec: 12 * 3600 } })
const comp = (c: Character) => compute(c, reg)
const get = (c: Character, name: string) => { const x = comp(c).powers.find((p) => p.p.name === name); if (!x) throw new Error(name); return x }
const use = (c: Character, name: string, n?: number) => usePower(c, comp(c), get(c, name), n)
/** what the open sheet does after a change */
const tidy = (c: Character): Character => {
  const over = overPowers(c, comp(c), reg), next = over.size ? { ...c, activeEffects: c.activeEffects!.filter((e) => !over.has(e)) } : c
  const s = settlePowers(next, comp(next)), rounds = Object.fromEntries(Object.entries(s.effectRounds ?? {}).filter(([k]) => s.activeEffects?.includes(k)))
  return { ...s, effectRounds: rounds }
}
const entry = (c: Character, i = 0) => c.inventory[i]
const stop = (c: Character, name: string) => powerStop(c, comp(c), get(c, name))

describe('every power', () => {
  it('has its own part of the description', () => {
    for (const def of Object.values(reg.items)) for (const it of versionsOf(reg, def)) {
      expect(it.description ?? '', it.name).not.toMatch(/\[\/?use/)
      const all = powersOf(it).filter((p) => !p.drawn), entries = entriesOf(it, all)
      expect(entries.flatMap((e) => e.ids).sort()).toEqual(all.map((p) => p.id).sort())
      for (const e of entries) { expect(e.unmarked, `${it.name}: ${e.name}`).toBeUndefined(); expect(e.text, `${it.name}: ${e.name}`).not.toBe('') }
    }
  })
  it('can be used, and works while it is on', () => {
    let n = 0
    for (const fam of Object.values(reg.items)) for (const v of versionsOf(reg, fam)) {
      const its = powersOf(v).filter((p) => !p.drawn)
      expect(new Set(its.map((p) => p.id)).size, v.name).toBe(its.length)
      for (const p of its) {
        n++
        const e: InventoryEntry = { uid: 'a', itemId: fam.id, variant: v.variantId, baseId: fam.baseOptions?.[0], qty: 1, equipped: true, attuned: true, chargesMax: 9, poolMax: Object.fromEntries((v.pools ?? []).map((q) => [q.id, 9])), ...(v.study ? { studied: 'me' } : {}) }
        if (p.becomes && p.becomes !== 'nothing') expect(reg.items[p.becomes], v.name).toBeTruthy()
        if (p.during) { expect(powersOf(v).some((x) => x.id === p.during), v.name).toBe(true); continue }
        const c = { ...make(e), id: 'me' }, x = comp(c).powers.find((y) => y.p.id === p.id)!, label = `${v.name}: ${p.name}`
        expect(powerStop(c, comp(c), x), label).toBe('')
        const after = usePower(c, comp(c), x), now = comp(after)
        expect(now.errors, label).toEqual([])
        expect(now.activeEffects.includes(x.id), label).toBe(isSwitch(p))
        if (p.consumes) { expect(after.inventory, label).toEqual([]); if (isSwitch(p)) { expect(effectDef(reg, x.id)?.name, label).toContain(v.name); expect(x.id.length, label).toBeLessThanOrEqual(60) } }
        if (costOf(p)[0]) expect(chargesGone(v, entry(after), p.from), label).toBe(costOf(p)[0])
        for (const a of now.attacks) expect([...a.hitParts, ...a.damageParts].filter((q) => q.label === 'Other'), label).toEqual([])
        expect(overPowers(after, now, reg).size, label).toBe(0)
      }
    }
    expect(n).toBeGreaterThan(250)
  }, 30_000) // hundreds of them, with a sheet worked out for each
})

describe('Animated Shield', () => {
  const both = make(item('Animated Shield', { slot: 'hand1' }), item('Longsword', { slot: 'hand0' }))
  it('hovers: Armor Class stays, and the hand is free for two-handing and Somatic components', () => {
    const before = comp(both), after = use(both, 'Animate Shield'), now = comp(after)
    expect(handsStopSpell(both, reg, before.gear!, { somatic: true })).not.toBe('')
    expect(now.stat('ac')).toBe(before.stat('ac'))
    expect(now.gear!.hands).toEqual(['Longsword', undefined]); expect(now.gear!.both.has('Longsword')).toBe(true); expect(now.gear!.afloat).toEqual(['AnimatedShield'])
    expect(handsStopSpell(after, reg, now.gear!, { somatic: true })).toBe('')
    expect(now.activeEffects.some((e) => e.startsWith('item:'))).toBe(true)
  })
  it('takes a Bonus Action each way, and comes back to a free hand after a minute', () => {
    let c = use({ ...both, turnBased: true }, 'Animate Shield')
    expect(c.turnUsed?.bonus).toBe(1)
    for (let i = 0; i < 9; i++) c = tidy(newTurn(c, reg))
    expect(comp(c).gear!.afloat.length).toBe(1)
    c = tidy(newTurn(c, reg))
    expect(comp(c).gear!.hands).toEqual(['Longsword', 'AnimatedShield']); expect(entry(c).running).toBeUndefined()
  })
  it('falls when the hands are full, and ends when Incapacitated, grabbed or put away', () => {
    const c = use(both, 'Animate Shield'), great = { ...c, inventory: [entry(c), item('Greatsword', { slot: 'hand0' })] }
    expect(comp(great).gear!.side).toEqual([])
    expect(entry(tidy({ ...great, activeEffects: [] })).equipped).toBe(false)
    expect(tidy({ ...c, conditions: ['incapacitated'] }).activeEffects).toEqual([])
    expect(tidy({ ...c, inventory: [{ ...entry(c), equipped: false }, c.inventory[1]] }).activeEffects).toEqual([])
    expect(tidy(hold(c, reg, comp(c).gear!.limits, 'AnimatedShield')!).activeEffects).toEqual([])
  })
})

describe('switches', () => {
  it('change the weapon while they are on', () => {
    const c = make(item('Flame Tongue', { baseId: 'longsword' })), dmg = (x: Character) => comp(x).attacks[0].damage
    expect(dmg(c)).not.toMatch(/2d6/); expect(dmg(use(c, 'Ignite Flames'))).toMatch(/2d6 fire/)
    const cane = make(item("Veteran's Cane"))
    expect(comp(cane).attacks[0].name).toBe('Unarmed Strike'); expect(comp(use(cane, 'Transform Cane')).attacks[0].damage).toMatch(/^1d8/)
    const sun = make(item('Sun Blade'))
    expect(comp(sun).attacks[0].name).toBe('Unarmed Strike'); expect(comp(use(sun, 'Conjure Blade')).attacks[0].damageType).toBe('radiant')
    const rod = make(item('Rod of Lordly Might')), hit = (x: Character) => comp(x).attacks[0]
    const axe = use(rod, 'Battleaxe'), blade = use(axe, 'Flaming Longsword')
    expect(hit(axe).toHit).toBe(hit(rod).toHit); expect(hit(blade).damage).toMatch(/2d6 fire/); expect(blade.activeEffects).toHaveLength(1)
    expect(comp(use(rod, 'Climbing Pole')).attacks[0].name).toBe('Unarmed Strike')
  })
  it('move the Defender between attack and Armor Class until the next turn', () => {
    const c = make(item('Defender', { baseId: 'longsword' })), two = use(c, '+2 AC')
    expect(comp(two).stat('ac')).toBe(comp(c).stat('ac') + 2); expect(comp(two).attacks[0].toHit).toBe(comp(c).attacks[0].toHit! - 2)
    expect(use(two, '+1 AC').activeEffects).toHaveLength(1)
    expect(newTurn(two, reg).activeEffects).toEqual([])
  })
  it('give conditions, speeds and senses', () => {
    expect(comp(use(make(item('Ring of Invisibility')), 'Turn Invisible')).conditions.map((x) => x.id)).toContain('invisible')
    expect(comp(use(make(item('Winged Boots')), 'Fly')).stat('speed.fly')).toBe(30)
    expect(comp(use(make(item('Boots of Speed')), 'Click Heels')).stat('speed')).toBe(60)
  })
  it('need the item in use and attuned', () => {
    expect(get(make(item('Winged Boots', { attuned: false })), 'Fly').works).toBe(false)
    expect(get(make(item('Winged Boots', { equipped: false })), 'Fly').works).toBe(false)
    expect(get(make(item('Candle of Invocation', { equipped: false })), 'Light Candle').works).toBe(true)
    expect(tidy(use(make(item('Dancing Sword', { baseId: 'longsword' })), 'Toss Sword')).activeEffects).toHaveLength(1)
  })
  it('count what is left of a pool, and give it back on a Long Rest', () => {
    let c = use(make(item('Boots of Speed')), 'Click Heels')
    c = tidy(use(passTime(c, 240, reg), 'Click Heels'))
    expect(entry(c).spent!.click_heels).toEqual({ n: 40, per: 'long' })
    c = tidy(passTime(use(c, 'Click Heels'), 360, reg))
    expect(c.activeEffects).toEqual([]); expect(stop(c, 'Click Heels')).toMatch(/Long Rest/)
    expect(stop(restPowers(c, 'short'), 'Click Heels')).not.toBe(''); expect(stop(restPowers(c, 'long'), 'Click Heels')).toBe('')
  })
  it('burn a candle down for good', () => {
    let c = use(make(item('Candle of Invocation')), 'Light Candle')
    c = tidy(use(passTime(c, 3600, reg), 'Light Candle')); expect(entry(c).spent!.light_candle.n).toBe(600)
    expect(tidy(passTime(use(c, 'Light Candle'), 3 * 3600, reg)).inventory).toEqual([])
  })
  it('wait before they work again', () => {
    let c = tidy(use(use(make(item('Wings of Flying')), 'Sprout Wings'), 'Sprout Wings'))
    const left = entry(c).spent!.sprout_wings.left!
    expect(left).toBeGreaterThanOrEqual(3600); expect(left).toBeLessThanOrEqual(12 * 3600); expect(stop(c, 'Sprout Wings')).toMatch(/Ready again/)
    c = passTime(c, 12 * 3600, reg); expect(stop(c, 'Sprout Wings')).toBe('')
    const well = tidy(use(use(make(item('Well of Many Worlds')), 'Open Portal'), 'Open Portal'))
    expect(entry(well).spent!.open_portal.left).toBeGreaterThan(0)
  })
  it('let the Dancing Sword attack four times', () => {
    let c = use(make(item('Dancing Sword', { baseId: 'longsword' })), 'Toss Sword')
    for (let i = 0; i < 2; i++) c = use(c, 'Attack with Hovering Sword')
    expect(c.activeEffects).toHaveLength(1)
    c = tidy(use(c, 'Attack with Hovering Sword')); expect(c.activeEffects).toEqual([]); expect(comp(c).gear!.hands[0]).toBe('DancingSword')
  })
})

describe('charges and daily uses', () => {
  it('spend as many as chosen, and no more than there are', () => {
    let c = use(make(item('Wand of Fireballs')), 'Fireball', 3)
    expect(entry(c).chargesUsed).toBe(3)
    const was = c = use(c, 'Fireball', 3)
    c = use(c, 'Fireball', 1); expect(entry(c).chargesUsed).toBe(7); expect(stop(c, 'Fireball')).toBe('No charges left')
    expect(lastCharge(get(c, 'Fireball').it, was, c, entry(c).uid)).toBe(true)
  })
  it('come back at dawn, the same on every device, and not before', () => {
    const c = use(make(item('Wand of Fireballs')), 'Fireball', 3), full = { ...c, inventory: [{ ...entry(c), chargesUsed: 7 }] }
    expect(entry(passTime(full, 17 * 3600, reg)).chargesUsed).toBe(7)
    const a = passTime(full, 19 * 3600, reg)
    expect(entry(a).chargesUsed ?? 0).toBeLessThanOrEqual(5); expect(passTime(full, 19 * 3600, reg)).toEqual(a)
    expect(entry(passTime(full, 6 * 86400, reg)).chargesUsed).toBeUndefined()
  })
  it('work once until dawn', () => {
    const c = use(make(item('Periapt of Health')), 'Regain Hit Points')
    expect(stop(c, 'Regain Hit Points')).toBe('Used until dawn'); expect(stop(passTime(c, 86400, reg), 'Regain Hit Points')).toBe('')
    expect(stop(use(make(item('Cape of the Mountebank')), 'Dimension Door'), 'Dimension Door')).toBe('Used until dawn')
  })
  it('count down and say when they are back', () => {
    const c = make(item('Periapt of Health'), item('Wings of Flying'), item('Boots of Speed')), uses = (x: Character, name: string) => { const p = get(x, name); return usesOf(p, x.inventory.find((e) => e.uid === p.uid)!) }
    expect(uses(c, 'Regain Hit Points')).toEqual({ max: 1, used: 0, reset: 'dawn' }); expect(uses(use(c, 'Regain Hit Points'), 'Regain Hit Points')!.used).toBe(1)
    expect(uses(c, 'Sprout Wings')!.reset).toBe('1d12 hours'); expect(uses(c, 'Click Heels')).toBeUndefined()
    // by hand
    const spent = setUses(c, get(c, 'Regain Hit Points'), 1)
    expect(stop(spent, 'Regain Hit Points')).toBe('Used until dawn'); expect(stop(passTime(spent, 86400, reg), 'Regain Hit Points')).toBe('')
    expect(stop(setUses(spent, get(spent, 'Regain Hit Points'), 0), 'Regain Hit Points')).toBe('')
    const wings = setUses(c, get(c, 'Sprout Wings'), 1)
    expect(stop(wings, 'Sprout Wings')).toMatch(/Ready again/); expect(stop(passTime(wings, 12 * 3600, reg), 'Sprout Wings')).toBe('')
  })
  it('refill for every item that says it regains charges at dawn', () => {
    for (const fam of Object.values(reg.items)) for (const v of versionsOf(reg, fam)) {
      if (!/regains? [^.]*charges? [^.]*dawn/i.test(v.description ?? '')) continue
      const c = make({ uid: 'a', itemId: fam.id, variant: v.variantId, qty: 1, ...(v.pools ? { spent: Object.fromEntries(v.pools.map((p) => [`pool:${p.id}`, { n: 1 }])) } : { chargesUsed: 1 }) }), after = entry(passTime(c, 86400, reg))
      for (const from of v.pools?.map((p) => p.id) ?? [undefined]) expect(chargesGone(v, after, from), v.name).toBe(0)
    }
    expect(resolveItem(reg, 'wand_of_fireballs')).toBeTruthy()
  })
})

describe('actions in a description', () => {
  const load = (text: string) => { const r = buildRegistry([{ name: 'a.yaml', text }]); expect(r.errors).toEqual([]); return r }
  const named = (n: string) => Object.values(reg.items).find((i) => i.name === n)!
  it('says only what the action does', () => {
    const health = named('Periapt of Health'), [e] = entriesOf(health, powersOf(health))
    expect(e.name).toBe('Regain Hit Points'); expect(e.text).toMatch(/2d4 \+ 2/); expect(e.text).not.toMatch(/Poisoned/); expect(health.description).toMatch(/Poisoned/)
    const rod = named('Rod of Lordly Might'), blade = entriesOf(rod, powersOf(rod)).find((x) => x.name === 'Flaming Blade')!
    expect(blade.ids).toHaveLength(2); expect(blade.text).toMatch(/^A fiery blade/)
  })
  it('can be marked in homebrew, with nothing else', () => {
    const plain = 'kind: item\nname: Moon Lamp\ntype: wondrous\ndescription: You can take a Bonus Action to light it. Once used, it can\'t be used again until the next dawn. It smells nice.\n', a = plain.indexOf('You can'), b = plain.indexOf(' It smells')
    const lamp = Object.values(load(markUse(plain, a, b, 'Light Lamp')).items).find((i) => i.name === 'Moon Lamp')!
    expect(lamp.description).toMatch(/^You can take .* It smells nice\.$/)
    expect(powersOf(lamp)).toMatchObject([{ name: 'Light Lamp', id: 'light_lamp', action: 'bonus', uses: 1, per: 'dawn' }])
    expect(entriesOf(lamp, powersOf(lamp))[0].text).toMatch(/next dawn\.$/)
  })
  it('can be made on a custom item', () => {
    const c = make({ uid: 'x', qty: 1, custom: { id: 'custom_x', name: 'Whistle', type: 'gear', description: 'Shiny. You can blow it.', powers: [{ id: 'a1', name: 'Blow Whistle', action: 'action', uses: 1, per: 'short', carried: true, text: 'You can blow it.' }] } })
    expect(get(c, 'Blow Whistle').works).toBe(true); expect(stop(use(c, 'Blow Whistle'), 'Blow Whistle')).toMatch(/Short/)
    expect(entriesOf(c.inventory[0].custom!, powersOf(c.inventory[0].custom))[0].text).toBe('You can blow it.')
  })
})

describe('things that get used up', () => {
  const bag = (name: string, more: Partial<InventoryEntry> = {}) => item(name, { equipped: false, attuned: false, ...more })
  const power = (c: Character, name = 'Drink Potion') => get(c, name)
  it('leave a stack one at a time, and what they do stays without them', () => {
    const c = make(bag('Potion of Speed', { qty: 2 })), one = use(c, 'Drink Potion')
    expect(entry(one).qty).toBe(1); expect(comp(one).stat('speed')).toBe(60); expect(one.effectRounds![one.activeEffects![0]]).toBe(10)
    const none = tidy(use(one, 'Drink Potion'))
    expect(none.inventory).toEqual([]); expect(none.activeEffects).toHaveLength(1); expect(comp(none).stat('ac')).toBe(comp(c).stat('ac') + 2)
    expect(comp(tidy(passTime(none, 60, reg))).stat('speed')).toBe(30)
  })
  it('take a Bonus Action', () => {
    const c = use({ ...make(bag('Potion of Healing', { qty: 2 })), turnBased: true }, 'Drink Potion')
    expect(c.turnUsed?.bonus).toBe(1)
  })
  it('heal, give Temporary Hit Points and end conditions', () => {
    const down = { ...make(bag('Potion of Healing')), hp: { current: 0, temp: 0 }, deathSaves: { success: 1, fail: 2 } }
    expect(gain(down, power(down).p, '', 7, reg, 40, 'standard')).toMatchObject({ hp: { current: 7 }, deathSaves: undefined })
    const hero = make(bag('Potion of Heroism')); expect(gain(hero, power(hero).p, '', 0, reg, 40, 'standard').hp.temp).toBe(10)
    const ill = { ...make(bag('Potion of Vitality')), conditions: ['poisoned', 'prone'], exhaustion: 3 }
    expect(gain(ill, power(ill).p, '', 0, reg, 40, 'standard')).toMatchObject({ conditions: ['prone'], exhaustion: 0 })
    expect(comp(use(ill, 'Drink Potion')).maxHitDice).toBe(true)
  })
  it('only do anything after a failed save, or to whoever got it', () => {
    const c = make(bag('Potion of Poison')), x = power(c)
    expect(usePower(c, comp(c), x, 0, true)).toMatchObject({ inventory: [] }); expect(usePower(c, comp(c), x, 0, true).activeEffects ?? []).toEqual([])
    expect(comp(use(c, 'Drink Potion')).conditions.map((k) => k.id)).toContain('poisoned')
  })
  it('work on someone else', () => {
    const c = make(bag('Potion of Giant Strength', { variant: 'potion_of_giant_strength_storm' })), what = { name: 'Potion', effect: power(c).id, rounds: 600 }, them = make()
    expect(asksFirst(what, them, reg)).toBe(false)
    const got = applyCast(them, { id: 'x', by: 'Ann', what }, reg, 40, 'standard').char
    expect(comp(got).stat('score.str')).toBe(29); expect(got.effectRounds![what.effect]).toBe(600)
    const love = make(bag('Philter of Love')); expect(asksFirst({ name: 'Philter', effect: power(love, 'Drink Philter').id }, them, reg)).toBe(true)
    const oint = make(bag("Keoghtom's Ointment", { chargesMax: 3 }))
    expect(applyCast({ ...them, conditions: ['poisoned'] }, { id: 'x', by: '', what: { name: 'Ointment', heal: 5, effect: 'used:apply_ointment:keoghtoms_ointment', rounds: 1 } }, reg, 40, 'standard').char.conditions).toEqual([])
    expect(entry(use(oint, 'Apply Ointment')).chargesUsed).toBe(1)
  })
  it('let you breathe fire three times, and start over with another', () => {
    let c = use(make(bag('Potion of Fire Breath', { qty: 2 })), 'Drink Potion')
    const breath = (x: Character) => comp(x).powers.find((p) => p.uid.startsWith('used:'))
    const blow = (x: Character) => usePower(x, comp(x), breath(x)!)
    c = blow(blow(c)); expect(usesOf(breath(c)!, entryFor(c, breath(c)!)!)).toMatchObject({ max: 3, used: 2 })
    expect(blow(c).activeEffects).toEqual([]); expect(breath(blow(c))).toBeUndefined()
    c = use(c, 'Drink Potion'); expect(entryFor(c, breath(c)!)!.spent!.exhale_fire.n).toBe(0)
  })
  it('roll how long they last where the book does', () => {
    const c = use(make(bag('Dust of Disappearance')), 'Throw Dust'), n = c.effectRounds![c.activeEffects![0]]
    expect(n).toBeGreaterThanOrEqual(20); expect(n).toBeLessThanOrEqual(80); expect(n % 10).toBe(0)
  })
  it('add dice to hits', () => {
    const fist = (x: Character) => comp(x).attacks.find((a) => a.name === 'Unarmed Strike')!.damage, sword = (x: Character) => comp(x).attacks.find((a) => a.name === 'Longsword')!.damage
    const big = use(make(bag('Potion of Growth'), item('Longsword')), 'Drink Potion'), box = use(make(bag('Potion of Pugilism'), item('Longsword')), 'Drink Potion')
    expect(sword(big)).toBe('1d8 + 1d4'); expect(fist(big)).toMatch(/ \+ 1d4$/)
    expect(fist(box)).toMatch(/bludgeoning \+ 1d6 force$/); expect(sword(box)).toBe('1d8')
  })
  it('coat a weapon or 20 pieces of ammunition for good', () => {
    const c = make(bag('Oil of Sharpness'), item('Longsword'), bag('Arrows', { qty: 25 }), item('Mace')), p = power(c, 'Apply Oil').p
    expect(comp(coat(c, reg, p, 'Longsword', 'n')).attacks.find((a) => a.name === '+3 Longsword')!.damage).toBe('1d8+3')
    const arrows = coat(c, reg, p, 'Arrows', 'n').inventory
    expect(arrows.find((e) => e.uid === 'Arrows')!.qty).toBe(5); expect(arrows.find((e) => e.uid === 'n')).toMatchObject({ qty: 20, variant: 'ammunition_3', baseId: reg.items[arrows.find((e) => e.uid === 'Arrows')!.itemId!].id })
    expect(coat(c, reg, p, 'Mace', 'n')).toBe(c); expect(coatable(reg, resolveItem(reg, 'weapon_3', { baseId: 'longsword' })!)).toBeUndefined()
    expect(coatable(reg, Object.values(reg.items).find((i) => i.name === 'Sling Bullets')!)).toBeUndefined()
  })
})

describe('magic ammunition', () => {
  const arrows = item('Ammunition, +1, +2, or +3', { uid: 'a', variant: 'ammunition_2', baseId: Object.values(reg.items).find((i) => i.name === 'Arrows')!.id, qty: 1, equipped: false })
  const loose = (x: Character): Character => ({ ...x, settings: { options: { equipSlots: 'rules', ammunition: false } } as unknown as Character['settings'] })
  const c = loose(make(item('Longbow'), arrows, item('Arrows', { qty: 20 })))
  it('is offered for the weapon that fires it, and gone once fired', () => {
    expect(shotsFor(c, reg, comp(c).attacks[0].ammo).map((x) => [x.it.name, x.it.bonus])).toEqual([['+2 Arrow', 2]])
    expect(shotsFor(c, reg, 'Bolts')).toEqual([])
    const out = fire(c, reg, shotsFor(c, reg, 'Arrows')[0]); expect(shotsFor(out, reg, 'Arrows')).toEqual([])
  })
  it('of Slaying brings its extra damage', () => {
    const slay = make({ ...arrows,  itemId: 'ammunition_of_slaying', variant: 'ammunition_of_slaying_dragons' })
    expect(shotsFor(slay, reg, 'Arrows')[0].it.onHit).toMatchObject({ name: 'Slay Dragons', dice: '6d10 force' })
  })
})

describe('the ammunition rule', () => {
  const ammo = (more: Partial<InventoryEntry> = {}) => item('Arrows', { equipped: false, qty: 2, ...more }), names = (c: Character) => shotsFor(c, reg, 'Arrows').map((s) => s.it.name)
  const box = (name: string, more: Partial<InventoryEntry> = {}) => item(name, { uid: 'box', equipped: false, ...more })
  it('uses up ordinary pieces and stops the attack without any', () => {
    const c = make(item('Longbow'), ammo({ qty: 1 })); expect(noAmmo(c, reg, { ammo: 'Arrows' })).toBe('')
    expect(noAmmo(fire(c, reg, shotsFor(c, reg, 'Arrows')[0]), reg, { ammo: 'Arrows' })).toBe('no Arrows at hand'); expect(noAmmo(c, reg, { ammo: 'Bolts' })).toBe('no Bolts at hand'); expect(noAmmo(c, reg, {})).toBe('')
  })
  it('takes them from a Quiver or loose, not from other containers', () => {
    for (const q of ['Quiver', 'Quiver of Ehlonna']) expect(names(make(box(q), ammo({ in: 'box' }))), q).toEqual(['Arrows'])
    for (const q of ['Backpack', 'Bag of Holding']) expect(noAmmo(make(box(q), ammo({ in: 'box' })), reg, { ammo: 'Arrows' })).toBe(`no Arrows at hand (2 put away in ${q})`)
    expect(names(make(item('Bag of Holding', { uid: 'bag' }), box('Quiver', { in: 'bag' }), ammo({ in: 'box' })))).toEqual([])
    expect(shotsFor(make(box('Pouch'), item('Sling Bullets', { in: 'box' })), reg, 'Sling Bullets')).toHaveLength(1)
  })
  it('asks which when there are kinds to choose from, or only magic ones', () => {
    const magic = item('Ammunition, +1, +2, or +3', { uid: 'a', variant: 'ammunition_1', baseId: reg.items[ammo().itemId!].id, equipped: false })
    const both = shotsFor(make(magic, ammo()), reg, 'Arrows'); expect(both.map((s) => s.it.name)).toEqual(['Arrows', '+1 Arrow'])
    expect(mustPick(both)).toBe(true); expect(mustPick(both.slice(1))).toBe(true); expect(mustPick(both.slice(0, 1))).toBe(false)
  })
  it('knows renamed ones, and weapons that need none', () => {
    expect(names(make(ammo({ edits: { name: 'Black arrows' } })))).toEqual(['Black arrows'])
    expect(comp(make(item('Energy Bow', { baseId: 'longbow' }))).attacks[0].ammo).toBeFalsy()
    expect(comp(make(item('Longbow'))).attacks[0].ammo).toBe('Arrows')
  })
})

describe('spent ammunition', () => {
  const arrowId = Object.values(reg.items).find((i) => i.name === 'Arrows')!.id
  const plain = (more: Partial<InventoryEntry> = {}) => item('Arrows', { equipped: false, attuned: undefined, qty: 20, ...more })
  const magic = item('Ammunition, +1, +2, or +3', { uid: 'm', variant: 'ammunition_2', baseId: arrowId, equipped: false, attuned: undefined, qty: 3 })
  const shoot = (c: Character, uid: string, n: number, faded = false) => { for (let i = 0; i < n; i++) c = fire(c, reg, shotsFor(c, reg, 'Arrows').find((s) => s.e.uid === uid)!, faded); return c }
  const say = (c: Character, list: Spent[] = spentAmmo(c)) => list.map((e) => `${resolveItem(reg, e.itemId!, e)!.name} ${e.qty}`)
  const back = (c: Character) => recover(c, bestOf(c, reg), () => 'new')
  it('gives back half, rounded down, to the quiver it came from', () => {
    const c = shoot(make(item('Quiver', { uid: 'q' }), plain({ in: 'q' })), 'Arrows', 7); expect(say(c)).toEqual(['Arrows 7']); expect(findable(spentAmmo(c))).toBe(3)
    const out = back(c); expect(out.inventory.find((e) => e.uid === 'Arrows')).toMatchObject({ qty: 16, in: 'q' }); expect(spentAmmo(out)).toEqual([])
    expect(leaveSpent(c).inventory).toBe(c.inventory)
  })
  it('gives back the last one fired, and loose if the quiver is gone', () => {
    const c = shoot(make(item('Quiver', { uid: 'q' }), plain({ in: 'q', qty: 2 })), 'Arrows', 2); expect(c.inventory).toHaveLength(1)
    expect(back(c).inventory[1]).toMatchObject({ uid: 'Arrows', qty: 1, in: 'q' }); expect(back({ ...c, inventory: [] }).inventory).toMatchObject([{ qty: 1, in: undefined }])
  })
  it('is ordinary once its magic is gone, and magic if it missed', () => {
    let c = shoot(make(plain(), magic), 'm', 2, true); expect(say(c)).toEqual(['Arrows 2'])
    c = setFaded(c, reg, { it: resolveItem(reg, magic.itemId!, magic)!, e: magic }, false); expect(say(c)).toEqual(['Arrows 1', '+2 Arrow 1'])
    expect(bestOf(c, reg)).toEqual([0, 1]); expect(back(c).inventory.map((e) => e.qty)).toEqual([20, 2])
    const all = shoot(make(plain(), magic), 'm', 3, true); expect(back(all).inventory).toHaveLength(1); expect(back(all).inventory[0].qty).toBe(21)
  })
  it("comes back whole when it doesn't break", () => {
    const c = shoot(shoot(make(plain(), plain({ uid: 'u', edits: { name: 'Unbreakable Arrow', unbreakable: true } })), 'u', 3), 'Arrows', 2)
    expect(findable(spentAmmo(c))).toBe(1); expect(bestOf(c, reg)).toEqual([3, 1]); expect(back(c).inventory.map((e) => e.qty)).toEqual([19, 20])
  })
  it('keeps the marks of the pieces that are left', () => {
    const odd = ['a', 'b', 'c'], c = make(plain({ qty: 3, odd })), came = drawn(entry(c)), out = shoot(c, 'Arrows', 1)
    expect(entry(out)).toMatchObject({ qty: 2, odd: odd.filter((m) => m !== came) }); expect(spentAmmo(out)[0].odd).toBeUndefined()
    const two = shoot(out, 'Arrows', 1); expect(entry(back(two))).toMatchObject({ qty: 2, odd: entry(two).odd })
  })
  it('stays with the character when its rules are saved', () => {
    expect(kindOf('spentAmmo')).toBe('character')
    const c = shoot(make(plain()), 'Arrows', 2); expect(spentAmmo(applySettings(c, { ...settingsOf(c, reg), spentAmmo: undefined }, reg))).toHaveLength(1)
  })
})
