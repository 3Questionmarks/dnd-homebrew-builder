import { describe, expect, it } from 'vitest'
import { compute, itemOf } from '../src/engine/compute'
import { attune, attunedTo, attuningTo, endAttunement } from '../src/engine/attunement'
import { passTime } from '../src/engine/clock'
import { takeRest, type RestPlan } from '../src/engine/restPlan'
import { attacked, grips, handling, handsStopSpell, hold, LAYOUTS, payFor, sheathe, type EquipLayout, slotOf, takeOff, toggle, toSide, wear } from '../src/engine/equipment'
import { buildRegistry } from '../src/engine/loader'
import type { Character, InventoryEntry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry([])
const ids = reg.rules.abilities.map((a) => a.id)
const id = (name: string) => Object.values(reg.items).find((i) => i.name === name)!.id
/** Items by name; "+Name" is equipped, "+Name@side" somewhere in particular. The uid is the name. */
const has = (items: string[], options: Record<string, unknown> = {}, more: Partial<Character> = {}): Character => ({ ...newCharacter(ids), ownRules: true, settings: { options } as Character['settings'],
  inventory: items.map((x) => { const [name, slot] = x.replace(/^\+/, '').split('@'); return { uid: name, itemId: id(name.replace(/ #\d$/, '')), qty: 1, ...(x[0] === '+' ? { equipped: true } : {}), ...(slot ? { slot } : {}) } as InventoryEntry }), ...more })
const custom = (c: Character, l: Partial<EquipLayout>): Character => ({ ...c, settings: { ...c.settings, options: { ...c.settings?.options, equipSlots: 'custom' }, equipLayout: { ...LAYOUTS.homebrew, ...l } } })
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
  it('stops at the limit, and can replace a chosen one', () => {
    const c = has(['+Ring of Protection', '+Ring of Warmth', 'Ring of Jumping'], { equipSlots: 'homebrew' })
    const t = toggle(c, reg, L(c), 'Ring of Jumping')
    expect(t.char).toBe(c); expect(t.why).toMatch(/Ring: 2/)
    expect(on(wear(c, reg, L(c), 'Ring of Jumping', undefined, 'Ring of Warmth')!)).toEqual(['Ring of Protection', 'Ring of Jumping'])
  })
  it('gives more room to a feature that adds a slot', () => {
    const c = has([], { equipSlots: 'homebrew' }, { customFeatures: [{ name: 'Many fingers', effects: [{ add: { 'slot.ring': 3, 'slot.hand': 2 } }] }] })
    expect(L(c).slots.find((s) => s.id === 'ring')!.count).toBe(5); expect(LAYOUTS.homebrew.slots.find((s) => s.id === 'ring')!.count).toBe(2); expect(gear(c).hands).toHaveLength(4)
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
    const c = custom(has(['+Longsword', '+Shield', 'Dagger']), { side: 1 }), next = toggle(c, reg, L(c), 'Dagger').char
    expect(gear(next).side).toEqual(['Dagger'])
    expect(toSide(next, reg, L(next), 'Longsword')).toBe(next)
    expect(toSide(next, reg, L(next), 'Shield')).toBe(next)
  })
  it('grips a Versatile weapon with two hands when the other is empty, unless told not to', () => {
    const grip = (items: string[], one = false) => { const c = has(items); c.inventory[0].oneHand = one || undefined; return grips(c, reg, L(c)).get('Longsword') }
    expect([...gear(has(['+Longsword'])).both]).toEqual(['Longsword'])
    expect(grip(['+Longsword'])).toEqual({ two: true, can: true })
    expect(grip(['+Longsword'], true)).toEqual({ two: false, can: true })
    expect(grip(['+Longsword', '+Shield'])).toEqual({ two: false, can: false })
    expect(grip(['+Longsword@hand0', '+Dagger@hand1'])).toEqual({ two: false, can: false })
    // a side arm: as it will be once drawn
    expect(grip(['+Longsword@side'])).toEqual({ two: true, can: true })
    expect(grip(['+Longsword@side', '+Dagger@hand0'])).toEqual({ two: false, can: false })
    expect(grip(['+Longsword@side', '+Dagger@hand0', '+Shield'])).toEqual({ two: false, can: false })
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
    const c = custom(has(['Greatsword']), { hands: 1 })
    expect(hold(c, reg, L(c), 'Greatsword')).toBeNull()
  })
})

describe('sheathed', () => {
  const c = has(['+Longsword@hand0', '+Shield@hand1', '+Dagger@side']), off = sheathe(c, reg, L(c), 'Longsword')
  it('frees the hand and keeps the place', () => {
    expect(gear(off)).toMatchObject({ hands: [undefined, 'Shield'], sheathed: ['Longsword', undefined], side: ['Dagger'] })
    expect(gear(hold(off, reg, L(off), 'Longsword')!)).toMatchObject({ hands: ['Longsword', 'Shield'], sheathed: [undefined, undefined] })
    expect(handsStopSpell(off, reg, gear(off), { somatic: true })).toBe('')
    expect(handsStopSpell(c, reg, gear(c), { somatic: true })).not.toBe('')
  })
  it('is an attack to draw for, and gives nothing meanwhile', () => {
    expect(compute(off, reg).attacks.find((a) => a.name === 'Longsword')).toMatchObject({ sideArm: true, sheathed: true })
    expect(handling(c, off, reg, L(c))).toEqual({ items: 1, shields: 0 })
  })
  it('becomes a side arm when its hand takes something else, and not a Shield', () => {
    expect(gear(hold(off, reg, L(off), 'Dagger')!)).toMatchObject({ hands: ['Dagger', 'Shield'], sheathed: [undefined, undefined], side: ['Longsword'] })
    expect(sheathe(c, reg, L(c), 'Shield')).toBe(c)
    const one = has(['+Longsword@hand0', 'Dagger']), away = sheathe(one, reg, L(one), 'Longsword')
    expect(gear(hold(away, reg, L(away), 'Dagger')!)).toMatchObject({ hands: [undefined, 'Dagger'], sheathed: ['Longsword', undefined] })
  })
  it('works for what takes both hands', () => {
    const g = has(['+Greatsword@hand0']), away = sheathe(g, reg, L(g), 'Greatsword')
    expect(gear(away).hands).toEqual([undefined, undefined])
    expect(gear(hold(away, reg, L(away), 'Greatsword')!).hands).toEqual(['Greatsword', 'Greatsword'])
  })
})

describe('what it takes in turn-based mode', () => {
  const start = has(['+Longsword@hand0', '+Dagger@side', '+Club@side', 'Shield'], {}, { turnBased: true })
  const move = (c: Character, next: Character, attack = false) => payFor(next, compute(c, reg), handling(c, next, reg, L(c)), attack)
  it('draws with the free interaction, then the next attack, then not at all', () => {
    let c = takeOff(start, reg, L(start), 'Longsword')
    let p = move(c, hold(c, reg, L(c), 'Dagger')!)
    expect(p).toMatchObject({ ok: true, note: 'Used your free object interaction' })
    c = p.char; p = move(c, hold(c, reg, L(c), 'Club')!)
    expect(p).toMatchObject({ ok: true, note: 'Used part of your next attack' })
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
    expect(p.note).toBe('Used part of your last attack'); expect(p.char.turnUsed?.object).toBeUndefined()
  })
  it('counts a swap before the attack as part of it', () => {
    // sword away and dagger out with the free interaction and the attack to come, which keeps the action for it
    const p = move(start, hold(start, reg, L(start), 'Dagger', 0)!)
    expect(p).toMatchObject({ ok: true, note: 'Used your free object interaction and part of your next attack' })
    expect(p.char.turnUsed).toMatchObject({ object: 1, attackSwap: -1 })
    // the attack then has none to spare, and there's no action for a Shield as well
    expect(move(p.char, hold(p.char, reg, L(start), 'Shield')!).ok).toBe(false)
    expect(attacked(p.char).turnUsed).toMatchObject({ object: 1, attackSwap: 0 })
  })
  it('gives the free interaction back when the attack covers the draw', () => {
    const bare = takeOff(start, reg, L(start), 'Longsword'), p = move(bare, hold(bare, reg, L(bare), 'Dagger')!)
    expect(p.char.turnUsed?.object).toBe(1)
    expect(attacked(p.char).turnUsed?.object).toBe(0)
  })
  it('lets the attack before cover the stowing with Extra Attack', () => {
    const c = attacked({ ...start, turnUsed: { object: 1 } }), p = move(c, hold(c, reg, L(c), 'Dagger', 0)!, true)
    expect(p).toMatchObject({ ok: true, note: 'Used part of the attack and part of your last attack' })
  })
  it('takes the Utilize action for a Shield, and nothing outside a fight', () => {
    expect(move(start, hold(start, reg, L(start), 'Shield')!).note).toBe('Used the Utilize action')
    const calm = { ...start, turnBased: undefined }
    expect(move(calm, hold(calm, reg, L(calm), 'Shield')!)).toMatchObject({ ok: true, note: '' })
  })
  it('takes nothing but for a Shield when drawing is handwaved', () => {
    let c = has(['+Longsword@hand0', '+Dagger@side', '+Club@side', 'Shield'], { freeDrawing: true }, { turnBased: true })
    for (const [u, attack] of [['Dagger', false], ['Club', true], ['Longsword', false], ['Dagger', true]] as const) {
      const p = move(c, hold(c, reg, L(c), u, 0)!, attack)
      expect(p).toMatchObject({ ok: true, note: '' }); expect(p.char.turnUsed).toBeUndefined()
      c = p.char
    }
    const p = move(c, hold(c, reg, L(c), 'Shield')!)
    expect(p.note).toBe('Used the Utilize action')
    expect(move(p.char, takeOff(p.char, reg, L(c), 'Shield')).ok).toBe(false)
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
    const c = { ...has([], { attuneHours: 0 }), inventory: [ring('a', true), ring('b', true), ring('c', true), ring('d')] }
    expect(attune(c, reg, 3, 'd')).toBeNull()
    expect(attunedTo(attune(c, reg, 3, 'd', 'b')!, reg).map((e) => e.uid)).toEqual(['a', 'c', 'd'])
    expect(attunedTo(attune(c, reg, 4, 'd')!, reg)).toHaveLength(4)
  })
  const names = (c: Character) => [attunedTo(c, reg).map((e) => e.uid).join(), attuningTo(c).map((a) => `${a.uid}:${a.done / 3600}/${a.need / 3600}`).join()]
  it('takes a Short Rest by default, one item after the other as time passes', () => {
    let c: Character = { ...has([]), inventory: [ring('a'), ring('b')] }
    c = attune(attune(c, reg, 3, 'a')!, reg, 3, 'b')!
    expect(names(c)).toEqual(['', 'a:0/1,b:0/1'])
    c = passTime(c, 1800, reg); expect(names(c)).toEqual(['', 'a:0.5/1,b:0/1'])
    c = passTime(c, 5400 - 900, reg); expect(names(c)).toEqual(['a', 'b:0.75/1'])
    expect(names(endAttunement(c, 'b'))).toEqual(['a', ''])
  })
  it('goes by the rule and the item, and holds its slot meanwhile', () => {
    const c: Character = { ...has([], { attuneHours: 8 }), inventory: [ring('a'), { ...ring('b'), edits: { attuneHours: 2 } }, ring('c')] }
    const on = attune(attune(c, reg, 2, 'a')!, reg, 2, 'b')!
    expect(names(on)[1]).toBe('a:0/8,b:0/2'); expect(attune(on, reg, 2, 'c')).toBeNull()
  })
  it('refuses a second of the same item', () => {
    const c: Character = { ...has(['Ring of Protection #1', 'Ring of Protection #2'], { attuneHours: 0 }) }, one = attune(c, reg, 3, 'Ring of Protection #1')!
    expect(attune(one, reg, 3, 'Ring of Protection #2')).toBeNull()
    expect(names(attune(one, reg, 3, 'Ring of Protection #2', 'Ring of Protection #1')!)[0]).toBe('Ring of Protection #2')
  })
  it('happens over a rest, picked ones first, also when the rest moves no clock', () => {
    const c: Character = attune({ ...has([]), inventory: [ring('a'), ring('b')] }, reg, 3, 'a')!
    const plan: RestPlan = { kind: 'short', hours: 1, hp: 0, back: 0, spent: 0, exh: 0, res: [], mods: [], effects: [], temps: null, partial: false, counts: false, maxHp: 10, attune: ['b'] }
    for (const still of [false, true]) expect(names(takeRest(c, plan, reg, still))).toEqual(['b', 'a:0/1'])
  })
  it('is not needed with the rule off, and what was attuned stays so', () => {
    const at = (attunement: boolean) => compute({ ...has([], { attunement }), inventory: [ring('a', true), ring('b', true), ring('c', true), ring('d', true), ring('e')] }, reg)
    const on = at(true), off = at(false)
    expect(off.stat('ac')).toBe(on.stat('ac') + 1)
    expect(on.warnings.some((w) => w.includes('attunement slots'))).toBe(true)
    expect(off.warnings.some((w) => w.includes('attunement slots'))).toBe(false)
  })
})

describe('slots of your own', () => {
  it('robes take the place of armor as intended, and bracers go with gloves', () => {
    const items = ['+Chain Mail', 'Robe of Stars', '+Gauntlets of Ogre Power', 'Bracers of Defense']
    const swap = (equipSlots: string) => { let c = has(items, { equipSlots }); for (const u of ['Robe of Stars', 'Bracers of Defense']) c = toggle(c, reg, L(c), u).char; return on(c) }
    expect(swap('rai')).toEqual(['Robe of Stars', 'Gauntlets of Ogre Power', 'Bracers of Defense'])
    expect(swap('rules')).toHaveLength(4)
  })
  it('casual wear goes with armor', () => {
    let c = has(['+Chain Mail', 'Fine Clothes', 'Costume'])
    for (const u of ['Fine Clothes', 'Costume']) c = toggle(c, reg, L(c), u).char
    expect(on(c)).toEqual(['Chain Mail', 'Costume'])
  })
  it('take an item that names one of them, even a weapon', () => {
    const c = custom(has(['Greatsword', '+Longsword']), { slots: [...LAYOUTS.homebrew.slots, { id: 's1', name: 'Back', accepts: [], count: 1, at: 'right' }] })
    c.inventory[0].edits = { slot: 's1' }
    const next = toggle(c, reg, L(c), 'Greatsword').char
    expect(gear(next)).toMatchObject({ hands: ['Longsword', undefined], worn: { s1: ['Greatsword'] } })
  })
  it('take what they say, where you put it, and keep what no longer fits', () => {
    const two = { slots: [{ id: 'a', name: 'Left hand', accepts: ['ring' as const], count: 1, at: 'left' as const }, { id: 'b', name: 'Trinkets', accepts: ['ring' as const, 'neck' as const], count: 2, at: 'right' as const }] }
    let c = custom(has(['Ring of Protection', 'Ring of Warmth', 'Amulet of Health', '+Boots of Speed']), two)
    c = wear(c, reg, L(c), 'Ring of Protection', 'b')!
    c = toggle(c, reg, L(c), 'Ring of Warmth').char; c = toggle(c, reg, L(c), 'Amulet of Health').char
    expect(gear(c)).toMatchObject({ worn: { a: ['Ring of Warmth'], b: ['Ring of Protection', 'Amulet of Health'] }, loose: ['Boots of Speed'] })
    expect(compute(c, reg).warnings).toContain('Boots of Speed: no slot takes it')
    expect(toggle(custom(has(['Boots of Speed']), two), reg, L(c), 'Boots of Speed').why).toMatch(/No slot takes this/)
    expect(on({ ...c, settings: { options: {} } as Character['settings'] })).toHaveLength(4)
  })
})

describe('items with the same name', () => {
  const ac = (items: string[], options = {}, change = (c: Character) => c) => compute(change({ ...has(items, options), inventory: has(items, options).inventory.map((e) => ({ ...e, attuned: true })) }), reg)
  it('work once, whatever they were renamed to, unless the rule lets them stack', () => {
    const none = ac([]).stat('ac'), two = ['+Ring of Protection #1', '+Ring of Protection #2']
    expect(ac(two).stat('ac')).toBe(none + 1)
    expect([...ac(two).sameNamed]).toEqual(['Ring of Protection #2'])
    expect(ac(two, {}, (c) => { c.inventory[1].edits = { name: 'Bob' }; return c }).stat('ac')).toBe(none + 1)
    expect(ac(two, { sameNameItems: true }).stat('ac')).toBe(none + 2)
  })
  it('use the one that does the most: attuned before not, and the higher bonus', () => {
    const none = ac([]).stat('ac'), two = ['+Ring of Protection #1', '+Ring of Protection #2']
    expect(ac(two, {}, (c) => { c.inventory[0].attuned = undefined; return c }).stat('ac')).toBe(none + 1)
    expect(ac(two, {}, (c) => { c.inventory[1].edits = { effects: [{ add: { ac: 3 } }] }; return c }).stat('ac')).toBe(none + 3)
  })
  it('stack, or not, where the item says so', () => {
    const none = ac([]).stat('ac'), two = ['+Ring of Protection #1', '+Ring of Protection #2'], say = (stacks: boolean) => (c: Character) => { for (const e of c.inventory) e.edits = { stacks }; return c }
    expect(ac(two, {}, say(true)).stat('ac')).toBe(none + 2)
    expect(ac(two, { sameNameItems: true }, say(false)).stat('ac')).toBe(none + 1)
    const c = say(true)(has(two.map((x) => x.slice(1)), { attuneHours: 0 }))
    expect(attune(attune(c, reg, 3, 'Ring of Protection #1')!, reg, 3, 'Ring of Protection #2')).not.toBeNull()
  })
  it('leaves different ones alone', () => { expect(ac(['+Ring of Protection', '+Ring of Warmth', '+Dagger #1', '+Dagger #2']).sameNamed.size).toBe(0) })
})
