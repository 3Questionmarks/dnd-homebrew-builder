import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { passTime } from '../src/engine/clock'
import { handsStopSpell, hold } from '../src/engine/equipment'
import { resolveItem, versionsOf } from '../src/engine/items'
import { buildRegistry } from '../src/engine/loader'
import { costOf, isSwitch, lastCharge, entriesOf, overPowers, powersOf, powerStop, setUses, usesOf, restPowers, settlePowers, usePower } from '../src/engine/powers'
import { markUse } from '../src/engine/marks'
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
  const over = overPowers(c, comp(c)), next = over.size ? { ...c, activeEffects: c.activeEffects!.filter((e) => !over.has(e)) } : c
  const s = settlePowers(next, comp(next)), rounds = Object.fromEntries(Object.entries(s.effectRounds ?? {}).filter(([k]) => s.activeEffects?.includes(k)))
  return { ...s, effectRounds: rounds }
}
const entry = (c: Character, i = 0) => c.inventory[i]
const stop = (c: Character, name: string) => powerStop(c, comp(c), get(c, name))

describe('every power', () => {
  it('has its own part of the description', () => {
    for (const def of Object.values(reg.items)) for (const it of versionsOf(reg, def)) {
      expect(it.description ?? '', it.name).not.toMatch(/\[\/?use/)
      const all = powersOf(it), entries = entriesOf(it, all)
      expect(entries.flatMap((e) => e.ids).sort()).toEqual(all.map((p) => p.id).sort())
      for (const e of entries) { expect(e.unmarked, `${it.name}: ${e.name}`).toBeUndefined(); expect(e.text, `${it.name}: ${e.name}`).not.toBe('') }
    }
  })
  it('can be used, and works while it is on', () => {
    let n = 0
    for (const fam of Object.values(reg.items)) for (const v of versionsOf(reg, fam)) {
      const its = powersOf(v)
      expect(new Set(its.map((p) => p.id)).size, v.name).toBe(its.length)
      for (const p of its) {
        n++
        const e: InventoryEntry = { uid: 'a', itemId: fam.id, variant: v.variantId, baseId: fam.baseOptions?.[0], qty: 1, equipped: true, attuned: true, chargesMax: 9 }
        if (p.becomes && p.becomes !== 'nothing') expect(reg.items[p.becomes], v.name).toBeTruthy()
        if (p.during) { expect(its.some((x) => x.id === p.during), v.name).toBe(true); continue }
        const c = make(e), x = comp(c).powers.find((y) => y.p.id === p.id)!, label = `${v.name}: ${p.name}`
        expect(powerStop(c, comp(c), x), label).toBe('')
        const after = usePower(c, comp(c), x), now = comp(after)
        expect(now.errors, label).toEqual([])
        expect(now.activeEffects.includes(x.id), label).toBe(isSwitch(p))
        if (costOf(p)[0]) expect(entry(after).chargesUsed, label).toBe(costOf(p)[0])
        for (const a of now.attacks) expect([...a.hitParts, ...a.damageParts].filter((q) => q.label === 'Other'), label).toEqual([])
        expect(overPowers(after, now).size, label).toBe(0)
      }
    }
    expect(n).toBeGreaterThan(250)
  })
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
      const c = make({ uid: 'a', itemId: fam.id, variant: v.variantId, qty: 1, chargesUsed: 1 })
      expect(entry(passTime(c, 86400, reg)).chargesUsed, v.name).toBeUndefined()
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
