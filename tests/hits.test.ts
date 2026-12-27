import { describe, expect, it } from 'vitest'
import { gainBack } from '../src/engine/casts'
import { compute } from '../src/engine/compute'
import { roll } from '../src/engine/dice'
import { against, attackHits, hitOptions, saveText, spendHit } from '../src/engine/hits'
import { versionsOf } from '../src/engine/items'
import { buildRegistry } from '../src/engine/loader'
import { guessPower } from '../src/engine/marks'
import { costOf, powersOf, rollOf, usePower } from '../src/engine/powers'
import type { Character, ForcedSave, InventoryEntry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry([]), abilities = reg.rules.abilities.map((a) => a.id)
const make = (name: string, more: Partial<InventoryEntry> = {}): Character => {
  const it = Object.values(reg.items).find((i) => i.name === name)!
  return { ...newCharacter(abilities), ownRules: true, level: 5, classId: 'fighter', speciesId: 'human', inventory: [{ uid: 'a', itemId: it.id, baseId: it.baseOptions?.[0], qty: 1, equipped: true, attuned: true, ...more }], clock: { day: 0, sec: 12 * 3600 } }
}
const comp = (c: Character) => compute(c, reg)
const hits = (c: Character) => { const m = comp(c); return attackHits(c, m, reg, m.attacks.find((a) => a.itemUid)!) }
const use = (c: Character, name: string, n?: number) => { const m = comp(c); return usePower(c, m, m.powers.find((x) => x.p.name === name)!, n) }

describe('what items do to others', () => {
  it('has dice that roll and saves that exist, on every item', () => {
    let extras = 0, saves = 0
    const save = (s: string | ForcedSave | undefined, label: string) => { if (typeof s === 'object') { saves++; expect(abilities, label).toContain(s.ability); expect(s.dc, label).toBeGreaterThan(9); expect(saveText(reg, s)).toContain(`DC ${s.dc}`) } }
    for (const fam of Object.values(reg.items)) for (const v of versionsOf(reg, fam)) {
      const powers = powersOf(v)
      for (const h of [v.onHit ?? []].flat()) {
        extras++; save(h.save, v.name)
        if (h.dice) expect(roll(h.dice.replace(/\{[^}]*\}/g, '3'), '').total, `${v.name}: ${h.name}`).toBeGreaterThan(0)
        if (h.during) expect(powers.map((p) => p.id), v.name).toContain(h.during)
      }
      for (const p of powers) {
        save(p.forces, `${v.name}: ${p.name}`)
        const m = comp(make('Longsword')), x = { uid: 'a', it: v, p, id: '', on: false, works: true }
        if (p.risk) { expect(roll(rollOf(m, x, p.risk.roll, 1, 5), '').total, v.name).toBeGreaterThan(0); if (p.risk.chance) expect(p.risk.chance, v.name).toBeLessThan(100) }
        if (p.roll) expect(roll(rollOf(m, x, p.roll, Math.max(1, costOf(p)[0]), 5), '').total, `${v.name}: ${p.name}`).toBeGreaterThan(0)
      }
    }
    expect(extras).toBeGreaterThan(35); expect(saves).toBeGreaterThan(40)
  })
  it('reads the save from the words of an action you mark', () => {
    expect(guessPower('Boom', 'Each creature makes a DC 14 Dexterity saving throw, taking 2d6 Fire damage on a failed save or half as much damage on a successful one.').forces).toEqual({ ability: 'dex', dc: 14, saved: 'half' })
    expect(guessPower('Drink', 'You must make a DC 13 Constitution saving throw or be Poisoned.').forces).toBeUndefined()
  })
})

describe('extra damage on a hit', () => {
  it('is offered with the weapon, in its type if it says none', () => {
    expect(hits(make('Holy Avenger')).map((h) => [h.name, h.dice])).toEqual([['Against Fiends and Undead', '2d10 radiant']])
    expect(hits(make('Dragon Slayer', { baseId: 'longsword' }))[0].dice).toBe('3d6 slashing')
    expect(hits(make('Giant Slayer', { baseId: 'longsword' }))[0].save).toBe('DC 15 Strength save or Prone')
  })
  it('needs the attunement', () => { expect(hits(make('Holy Avenger', { attuned: false }))).toEqual([]) })
  it('is for a 20 only where the item says so', () => {
    expect(hits(make('Vorpal Sword', { baseId: 'longsword' })).every((h) => h.on20)).toBe(true)
    expect(hits(make('Mace of Smiting')).map((h) => h.on20)).toEqual([20, 20])
  })
  it('of the Mace of Smiting against Constructs counts for the attack roll too, and is explained', () => {
    const c = make('Mace of Smiting'), a = comp(c).attacks.find((x) => x.itemUid)!, foe = against(a, () => true, comp(c)), sum = (l: { amount: number }[]) => l.reduce((n, p) => n + p.amount, 0)
    expect(against(a, () => false, comp(c))).toBe(a)
    expect(foe.toHit).toBe(a.toHit! + 2); expect(sum(foe.hitParts) - sum(a.hitParts)).toBe(2); expect(sum(foe.damageParts) - sum(a.damageParts)).toBe(2)
    expect(against({ ...a, damage: '1d6+4 bludgeoning' }, () => true, comp(c)).damage).toBe('1d6+6 bludgeoning'); expect(against({ ...a, damage: '1d6-1' }, () => true, comp(c)).damage).toBe('1d6+1')
  })
  it('of a coated dagger is there while it is coated, and ends it', () => {
    const c = make('Dagger of Venom'), coated = use(c, 'Coat Blade in Poison'), [h] = hits(coated)
    expect(hits(c)).toEqual([]); expect(h.dice).toBe('2d10 poison')
    const after = spendHit(coated, comp(coated), h)
    expect(after.activeEffects).toEqual([]); expect(hits(after)).toEqual([])
  })
  it('stays while the sworn enemy lasts', () => {
    const c = use(make('Oathbow', { baseId: 'longbow' }), 'Name Sworn Enemy'), [h] = hits(c)
    expect(spendHit(c, comp(c), h)).toBe(c)
  })
  it('takes the charges you pick, no more than are left', () => {
    const c = make('Staff of Striking'), all = hits(c)
    expect(all.map((h) => h.dice)).toEqual(['1d6 force', '2d6 force', '3d6 force']); expect(new Set(all.map((h) => h.group)).size).toBe(1)
    expect(spendHit(c, comp(c), all[2]).inventory[0].chargesUsed).toBe(3)
    expect(hits(make('Staff of Striking', { chargesUsed: 8 })).map((h) => h.n)).toEqual([1, 2])
    expect(hits(make('Staff of Striking', { chargesUsed: 10 }))[0].stop).toBe('No charges left')
  })
  it('gives Temporary Hit Points or half as many Hit Points', () => {
    const c = { ...make('Longsword'), hp: { current: 10, temp: 0 } }
    expect(gainBack(c, 'temp', 9, 'Axe', reg, 40, 'highest' as never).hp.temp).toBe(9)
    expect(gainBack(c, 'halfHeal', 9, 'Rod', reg, 40, 'highest' as never).hp.current).toBe(14)
    expect(gainBack(c, undefined, 9, 'Rod', reg, 40, 'highest' as never)).toBe(c)
  })
  it('comes with ammunition too', () => {
    const c = make('Longbow'), it = versionsOf(reg, Object.values(reg.items).find((i) => i.name === 'Ammunition of Slaying')!)[0]
    expect(hitOptions(c, comp(c), reg, [it.onHit!].flat())[0]).toMatchObject({ dice: '6d10 force', save: 'half on a DC 17 Constitution save' })
  })
  it('of the Hand of Vecna is for melee weapons', () => {
    const v = Object.values(reg.items).find((i) => i.name === 'Eye and Hand of Vecna')!, dmg = (w: string) => { const c = make(w); c.inventory.push({ uid: 'v', itemId: v.id, variant: 'hand_of_vecna', qty: 1, equipped: true, attuned: true }); return comp(c).attacks.find((a) => a.itemUid === 'a')!.damage }
    expect(dmg('Longsword')).toContain('2d8 cold'); expect(dmg('Longbow')).not.toContain('cold')
  })
})
