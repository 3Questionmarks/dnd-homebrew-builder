import { describe, expect, it } from 'vitest'
import { costlyOf, fitsFor, focusFor, focusKinds, focusNames, materialsFor } from '../src/engine/components'
import { compute, itemOf } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { castStops, componentsUsed, castSpell, spellsOf } from '../src/engine/spells'
import { newCharacter } from '../src/state'
import type { Character, InventoryEntry } from '../src/engine/types'

const reg = buildRegistry(), item = (itemId: string, more: Partial<InventoryEntry> = {}): InventoryEntry => ({ uid: itemId, itemId, qty: 1, ...more })
const make = (inventory: InventoryEntry[], spell = 'fireball', cls: string | undefined = 'wizard', options = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), ownRules: true, level: 9, classId: 'fighter', inventory,
  statAdjust: { override: { 'slots.3': 2, 'slots.5': 2 } }, settings: { options, spells: { list: [{ id: 'a', spell, cls }] } } as unknown as Character['settings'] })
const stops = (c: Character) => { const comp = compute(c, reg), s = spellsOf(c, comp, reg)[0]; return castStops(c, comp, reg, s, { by: 'slot', level: s.def.level }) }

describe('ordinary Material components', () => {
  it('need a pouch at hand, not in a backpack', () => {
    expect(stops(make([]))).toEqual(['No Component Pouch or Arcane Focus at hand (Material)'])
    expect(stops(make([item('component_pouch')]))).toEqual([])
    expect(stops(make([item('backpack'), item('component_pouch', { in: 'backpack' })]))).toHaveLength(1)
    expect(stops(make([], 'fireball', 'wizard', { spellComponents: false }))).toEqual([])
  })
  it('or an equipped focus for that class', () => {
    expect(stops(make([item('arcane_focus_orb', { equipped: true })]))).toEqual([])
    expect(stops(make([item('arcane_focus_orb')]))).toHaveLength(1)
    expect(stops(make([item('druidic_focus_yew_wand', { equipped: true })]))).toHaveLength(1)
    expect(stops(make([item('druidic_focus_yew_wand', { equipped: true })], 'fireball', 'druid'))).toEqual([])
    expect(stops(make([item('flute', { equipped: true })], 'fireball', 'bard'))).toEqual([])
    expect(stops(make([item('arcane_focus_orb', { equipped: true })], 'fireball', undefined))).toHaveLength(0)
    expect(focusFor(reg.items.holy_symbol, 'cleric', ['holy'], reg)).toBe(true)
    expect(focusFor(reg.items.holy_symbol, 'wizard', ['arcane'], reg)).toBe(false)
  })
  it('a magic staff is an Arcane and Druidic Focus, a plain Quarterstaff is neither', () => {
    for (const [id, want] of [['quarterstaff', [false, false, false]], ['staff_of_fire', [true, true, false]]] as const) {
      const it = itemOf(reg, item(id))!
      expect(['wizard', 'druid', 'cleric'].map((c) => focusFor(it, c, focusKinds(make([]), reg, c), reg)), id).toEqual(want)
    }
    expect(stops(make([item('quarterstaff', { equipped: true })]))).toHaveLength(1)
  })
  it("tools, class focuses and the player's own tags", () => {
    const smith = itemOf(reg, item('smiths_tools'))!, kinds = (c: string) => focusKinds(make([]), reg, c)
    expect(focusFor(smith, 'artificer', kinds('artificer'), reg)).toBe(true)
    expect(focusFor(smith, 'wizard', kinds('wizard'), reg)).toBe(false)
    expect(focusNames(reg.items.dark_shard_amulet, reg)).toEqual(['Focus for Warlock spells'])
    expect(stops(make([item('dagger', { equipped: true, edits: { focus: ['arcane'] } })]))).toEqual([])
    expect(stops(make([item('arcane_focus_orb', { equipped: true, edits: { focus: [] } })]))).toHaveLength(1)
  })
  it('rods and wands are Arcane Focuses, unless the item says otherwise', () => {
    for (const id of ['wand_of_secrets', 'immovable_rod']) {
      expect(focusNames(itemOf(reg, item(id))!, reg), id).toEqual(['Arcane Focus'])
      expect(stops(make([item(id, { equipped: true })])), id).toEqual([])
      expect(stops(make([item(id, { equipped: true, edits: { focus: [] } })])), id).toHaveLength(1)
    }
  })
  it('a subclass can add a kind', () => {
    const knights = { ...reg, subclasses: { ...reg.subclasses, ek: { id: 'ek', name: 'Eldritch Knight', class: 'fighter', spellcasting: 'int', spellFocus: ['arcane'], features: [] } } }
    expect(focusKinds({ ...make([]), subclassId: 'ek' }, knights, 'fighter')).toEqual(['arcane'])
    expect(focusKinds(make([]), knights, 'fighter')).toEqual([])
    for (const f of reg.rules.focuses!) expect(f.classes?.length, f.id).toBeGreaterThan(0)
  })
  it('a worn symbol needs no hand', () => {
    const c = make([item('holy_symbol_amulet', { equipped: true }), item('holy_symbol_emblem', { equipped: true })], 'bless', 'cleric', { equipSlots: 'rules' })
    expect(materialsFor(c, compute(c, reg), reg, reg.spells.fireball, 'cleric')).toEqual({ ok: true, worn: true })
  })
})
describe('components with a price', () => {
  it('are read from every spell', () => {
    const all = Object.values(reg.spells).filter((s) => /GP/.test(s.material ?? ''))
    expect(all.length).toBeGreaterThan(50)
    for (const s of all) { const l = costlyOf(s.material); expect(l.length, s.name).toBeGreaterThan(0); for (const x of l) { expect(x.what.length, s.name).toBeGreaterThan(2); expect(x.gp).toBeGreaterThan(0) } }
    expect(costlyOf(reg.spells.legend_lore.material)).toEqual([{ what: 'incense', gp: 250, used: true }, { what: 'four ivory strips', gp: 50, used: false }])
    expect(costlyOf(reg.spells.astral_projection.material).map((x) => x.used)).toEqual([true, true])
    expect(costlyOf(reg.spells.create_undead.material)).toEqual([{ what: 'black onyx stone', gp: 150, used: false }])
  })
  const diamond = (gp: number, more: Partial<InventoryEntry> = {}): InventoryEntry => ({ uid: `d${gp}`, qty: 2, custom: { id: 'own_d', name: 'Diamond', type: 'gear', cost: `${gp} gp` }, ...more })
  it('need the thing itself, whatever focus there is', () => {
    const focus = item('holy_symbol_reliquary', { equipped: true })
    expect(stops(make([focus], 'revivify', 'cleric'))).toEqual(["You don't have a diamond worth 300+ GP at hand"])
    expect(stops(make([focus, diamond(100)], 'revivify', 'cleric'))).toHaveLength(1)
    expect(stops(make([diamond(300)], 'revivify', 'cleric'))).toEqual([])
  })
  it('take the cheapest that will do, and use it up when the spell does', () => {
    const c = make([diamond(5000), diamond(300)], 'revivify', 'cleric'), comp = compute(c, reg), s = spellsOf(c, comp, reg)[0], uses = componentsUsed(c, reg, s)
    expect(uses).toEqual([{ uid: 'd300', n: 1 }])
    expect(componentsUsed(c, reg, s, { 0: '' })).toEqual([])
    expect(castSpell(c, comp, reg, s, { pay: { by: 'slot', level: 3 }, level: 3, id: 'x', uses }).inventory.map((e) => e.qty)).toEqual([2, 1])
    expect(fitsFor(make([diamond(20, { qty: 9 })]), reg, { what: 'diamond dust', gp: 100, used: true })[0].n).toBe(5)
  })
})
