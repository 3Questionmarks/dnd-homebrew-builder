import { describe, expect, it } from 'vitest'
import { compute, itemOf } from '../src/engine/compute'
import { attacked, attune, attunedTo, handling, handsStopSpell, hold, payFor, slotOf, takeOff, toggle, toSide, wear } from '../src/engine/equipment'
import { buildRegistry } from '../src/engine/loader'
import type { Character, InventoryEntry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry([])
const ids = reg.rules.abilities.map((a) => a.id)
const id = (name: string) => Object.values(reg.items).find((i) => i.name === name)!.id
/** Items by name; "+Name" is equipped, "+Name@side" somewhere in particular. The uid is the name. */
const has = (items: string[], options: Record<string, unknown> = {}, more: Partial<Character> = {}): Character => ({ ...newCharacter(ids), ownRules: true, settings: { options } as Character['settings'],
  inventory: items.map((x) => { const [name, slot] = x.replace(/^\+/, '').split('@'); return { uid: name, itemId: id(name.replace(/ #\d$/, '')), qty: 1, ...(x[0] === '+' ? { equipped: true } : {}), ...(slot ? { slot } : {}) } as InventoryEntry }), ...more })
const gear = (c: Character) => compute(c, reg).gear!
const L = (c: Character) => gear(c).limits
const on = (c: Character) => c.inventory.filter((e) => e.equipped).map((e) => e.uid)

describe('which slot things go in', () => {
  const slot = (name: string) => slotOf(reg.items[id(name)])
  it('knows them by type and name', () => {
    expect(Object.fromEntries(['Longsword', 'Shield', 'Plate Armor', 'Ring of Protection', 'Cloak of Protection', 'Wings of Flying', 'Boots of Speed', 'Gauntlets of Ogre Power', 'Bracers of Defense', 'Headband of Intellect', 'Goggles of Night', 'Eyes of the Eagle', 'Amulet of Health', 'Belt of Dwarvenkind', 'Robe of Stars', 'Ioun Stone', 'Bag of Holding', 'Backpack', 'Wind Fan', 'Horseshoes of Speed', 'Eye and Hand of Vecna', 'Animated Shield'].map((n) => [n, slot(n)]))).toEqual({
      Longsword: 'hand', Shield: 'hand', 'Plate Armor': 'armor', 'Ring of Protection': 'ring', 'Cloak of Protection': 'cloak', 'Wings of Flying': 'cloak', 'Boots of Speed': 'feet', 'Gauntlets of Ogre Power': 'gloves',
      'Bracers of Defense': 'bracers', 'Headband of Intellect': 'head', 'Goggles of Night': 'eyes', 'Eyes of the Eagle': 'eyes', 'Amulet of Health': 'neck', 'Belt of Dwarvenkind': 'belt', 'Robe of Stars': 'robe',
      'Ioun Stone': 'other', 'Bag of Holding': 'other', Backpack: 'other', 'Wind Fan': 'hand', 'Horseshoes of Speed': 'other', 'Eye and Hand of Vecna': 'other', 'Animated Shield': 'hand' })
  })
  it('follows slot: from homebrew, and keeps a renamed item where it was', () => {
    expect(slotOf({ ...reg.items[id('Longsword')], slot: 'belt' })).toBe('belt')
    const c = has(['+Boots of Speed'])
    c.inventory[0].edits = { name: 'Old Faithful' }
    expect(gear(c).worn.feet).toEqual(['Boots of Speed'])
  })
})

describe('characters from before there were slots', () => {
  it('keep everything equipped, their Armor Class and their attacks', () => {
    const items = ['+Longbow', '+Greatsword', '+Dagger', '+Shield', '+Chain Mail'], now = compute(has(items), reg), off = compute(has(items, { equipSlots: 'off' }), reg)
    expect(now.gear!.hands).toEqual(['Dagger', 'Shield'])
    expect(now.gear!.side).toEqual(['Longbow', 'Greatsword'])
    expect(now.stat('ac')).toBe(off.stat('ac'))
    expect(now.attacks.map((a) => a.name).sort()).toEqual(off.attacks.map((a) => a.name).sort())
    expect(off.gear).toBeNull()
    expect(off.attacks.some((a) => a.sideArm)).toBe(false)
  })
  it('are told about too much worn, but keep wearing it', () => {
    const c = compute(has(['+Boots of Speed', '+Boots of Elvenkind']), reg)
    expect(c.gear!.worn.feet).toHaveLength(2)
    expect(c.warnings).toContain('Footwear: 2 worn, but you can only wear 1')
  })
})

describe('wearing', () => {
  it('swaps what D&D 2024 allows one of, and leaves rings alone', () => {
    let c = has(['+Boots of Speed', 'Boots of Elvenkind', '+Ring of Protection', '+Ring of Warmth', 'Ring of Jumping'])
    c = toggle(c, reg, L(c), 'Boots of Elvenkind').char
    c = toggle(c, reg, L(c), 'Ring of Jumping').char
    expect(on(c)).toEqual(['Boots of Elvenkind', 'Ring of Protection', 'Ring of Warmth', 'Ring of Jumping'])
  })
  it('stops at a custom limit, and can replace a chosen one', () => {
    const c = has(['+Ring of Protection', '+Ring of Warmth', 'Ring of Jumping'], { equipSlots: 'custom' })
    const t = toggle(c, reg, L(c), 'Ring of Jumping')
    expect(t.char).toBe(c); expect(t.why).toMatch(/You can wear 2/)
    expect(on(wear(c, reg, L(c), 'Ring of Jumping', 'Ring of Warmth')!)).toEqual(['Ring of Protection', 'Ring of Jumping'])
    expect(L(has([], { equipSlots: 'custom', slotRing: null })).worn.ring).toBeNull()
  })
  it('gives more room to a feature that adds a slot', () => {
    const c = has([], { equipSlots: 'custom' }, { customFeatures: [{ name: 'Many fingers', effects: [{ add: { 'slot.ring': 3, 'slot.hand': 2 } }] }] })
    expect(L(c).worn.ring).toBe(5); expect(gear(c).hands).toHaveLength(4)
  })
})

describe('hands', () => {
  it('takes both for a Two-Handed weapon, putting the Shield off and the sword to the side', () => {
    const c = has(['+Longsword', '+Shield', 'Greatsword']), next = hold(c, reg, L(c), 'Greatsword')!
    expect(gear(next).hands).toEqual(['Greatsword', 'Greatsword'])
    expect(gear(next).side).toEqual(['Longsword'])
    expect(on(next)).not.toContain('Shield')
    const back = hold(next, reg, L(next), 'Shield')!
    expect(gear(back)).toMatchObject({ hands: [undefined, 'Shield'], side: ['Longsword', 'Greatsword'] })
  })
  it('swaps a side arm with the main hand and leaves the Shield', () => {
    const c = has(['+Longsword', '+Shield', '+Dagger@side']), next = hold(c, reg, L(c), 'Dagger')!
    expect(gear(next)).toMatchObject({ hands: ['Dagger', 'Shield'], side: ['Longsword'] })
  })
  it('can hold it in the hand asked for', () => {
    const c = has(['+Shortsword', 'Dagger']), next = hold(c, reg, L(c), 'Dagger', 1)!
    expect(gear(next).hands).toEqual(['Shortsword', 'Dagger'])
    expect(gear(hold(next, reg, L(next), 'Shortsword', 1)!)).toMatchObject({ hands: [undefined, 'Shortsword'], side: ['Dagger'] })
  })
  it('equips to the side when hands are full, unless side arms are too', () => {
    const c = has(['+Longsword', '+Shield', 'Dagger'], { equipSlots: 'custom', slotSide: 1 }), next = toggle(c, reg, L(c), 'Dagger').char
    expect(gear(next).side).toEqual(['Dagger'])
    expect(toSide(next, reg, L(next), 'Longsword')).toBe(next)
    expect(toSide(next, reg, L(next), 'Shield')).toBe(next)
  })
  it('grips a Versatile weapon with two only while the other hand is empty', () => {
    const c = has(['+Longsword'], {}, { twoHanded: ['Longsword'] })
    expect([...gear(c).both]).toEqual(['Longsword'])
    expect(gear(has(['+Longsword', '+Shield'], {}, { twoHanded: ['Longsword'] })).both.size).toBe(0)
  })
  it('lists what is held before side arms, each with its own item', () => {
    const a = compute(has(['+Dagger #1@side', '+Dagger #2@hand0']), reg).attacks.filter((x) => x.name === 'Dagger')
    expect(a.map((x) => [x.itemUid, !!x.sideArm])).toEqual([['Dagger #2', false], ['Dagger #1', true]])
  })
  it('gives nothing from a side arm that works while held', () => {
    const c = has(['+Longsword@hand0', '+Club@side'])
    c.inventory[1].edits = { effects: [{ add: { ac: 2 } }] }
    const ac = compute(c, reg).stat('ac')
    expect(compute(hold(c, reg, L(c), 'Club')!, reg).stat('ac')).toBe(ac + 2)
  })
  it('refuses a Two-Handed weapon with one hand', () => {
    const c = has(['Greatsword'], { equipSlots: 'custom', slotHands: 1 })
    expect(hold(c, reg, L(c), 'Greatsword')).toBeNull()
  })
})

describe('what it takes in turn-based mode', () => {
  const start = has(['+Longsword@hand0', '+Dagger@side', '+Club@side', 'Shield'], {}, { turnBased: true })
  const move = (c: Character, next: Character, attack = false) => payFor(next, compute(c, reg), handling(c, next, reg, L(c)), attack)
  it('draws with the free interaction, then the action, then not at all', () => {
    let c = takeOff(start, reg, L(start), 'Longsword')
    let p = move(c, hold(c, reg, L(c), 'Dagger')!)
    expect(p).toMatchObject({ ok: true, note: 'Used your free object interaction' })
    c = p.char; p = move(c, hold(c, reg, L(c), 'Club')!)
    expect(p).toMatchObject({ ok: true, note: 'Used the Utilize action' })
    c = p.char
    expect(move(c, takeOff(c, reg, L(c), 'Club')).ok).toBe(false)
  })
  it('swaps weapons as part of an attack and the free interaction', () => {
    const armed = hold({ ...start, turnBased: undefined }, reg, L(start), 'Shield')!, c = { ...armed, turnBased: true }, p = move(c, hold(c, reg, L(c), 'Dagger')!, true)
    expect(p.ok).toBe(true); expect(p.char.turnUsed).toEqual({ object: 1 })
    expect(move(p.char, hold(p.char, reg, L(start), 'Club')!, true).ok).toBe(false)
  })
  it('leaves an attack’s draw or stow for after it', () => {
    const c = attacked(start), p = move(c, toSide(c, reg, L(c), 'Longsword'))
    expect(p.note).toBe('Used part of your attack'); expect(p.char.turnUsed?.object).toBeUndefined()
  })
  it('takes the Utilize action for a Shield, and nothing outside a fight', () => {
    expect(move(start, hold(start, reg, L(start), 'Shield')!).note).toBe('Used the Utilize action')
    const calm = { ...start, turnBased: undefined }
    expect(move(calm, hold(calm, reg, L(calm), 'Shield')!)).toMatchObject({ ok: true, note: '' })
  })
})

describe('spell components', () => {
  const stops = (c: Character, spell: object, caster = false) => handsStopSpell(c, reg, gear(c), spell, caster)
  const focus = Object.values(reg.items).find((i) => i.tags?.includes('focus') && slotOf(i) === 'hand')!.name
  it('need a free hand for Somatic ones, or War Caster', () => {
    const full = has(['+Longsword', '+Shield'])
    expect(stops(full, { somatic: true })).toMatch(/Somatic/)
    expect(stops(full, { somatic: true }, true)).toBe('')
    expect(stops(full, { somatic: true, material: true }, true)).toMatch(/Material/)
    expect(stops(has(['+Greatsword']), { somatic: true })).toBe('')
    expect(stops(full, {})).toBe('')
  })
  it('let the hand with a focus do both, but not Somatic ones alone', () => {
    const c = has([`+${focus}`, '+Shield'])
    expect(itemOf(reg, c.inventory[0])).toBeTruthy()
    expect(stops(c, { somatic: true, material: true })).toBe('')
    expect(stops(c, { somatic: true })).toMatch(/Somatic/)
  })
})

describe('attunement', () => {
  const ring = (uid: string, attuned = false): InventoryEntry => ({ uid, qty: 1, equipped: true, attuned: attuned || undefined, custom: { id: uid, name: uid, type: 'ring', attunement: 'Requires Attunement', effects: [{ add: { ac: 1 } }] } })
  it('stops at the number of slots, but one can take the place of another', () => {
    const c = { ...has([]), inventory: [ring('a', true), ring('b', true), ring('c', true), ring('d')] }
    expect(attune(c, reg, 3, 'd')).toBeNull()
    expect(attunedTo(attune(c, reg, 3, 'd', 'b')!, reg).map((e) => e.uid)).toEqual(['a', 'c', 'd'])
    expect(attunedTo(attune(c, reg, 4, 'd')!, reg)).toHaveLength(4)
  })
  it('is not needed with the rule off, and what was attuned stays so', () => {
    const at = (attunement: boolean) => compute({ ...has([], { attunement }), inventory: [ring('a', true), ring('b', true), ring('c', true), ring('d', true), ring('e')] }, reg)
    const on = at(true), off = at(false)
    expect(off.stat('ac')).toBe(on.stat('ac') + 1)
    expect(on.warnings.some((w) => w.includes('attunement slots'))).toBe(true)
    expect(off.warnings.some((w) => w.includes('attunement slots'))).toBe(false)
  })
})
