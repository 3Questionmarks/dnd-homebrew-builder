import { describe, expect, it } from 'vitest'
import { attuneNow, attuneAsks, attuneStop, braved, drained, endAttunement, settleAlone } from '../src/engine/attunement'
import { bodyTakes, hurtItem, setBodyHp, wornBodies } from '../src/engine/body'
import { passTime } from '../src/engine/clock'
import { compute, itemOf } from '../src/engine/compute'
import { effectDef } from '../src/engine/effects'
import { toggle, wearStop } from '../src/engine/equipment'
import { buildRegistry } from '../src/engine/loader'
import { chargesLeft, entriesOf, powerStop, usePower } from '../src/engine/powers'
import type { Character, InventoryEntry, ItemDef } from '../src/engine/types'
import { fillPick, missing, PROPERTY_KINDS, rollTrait, withTraits } from '../src/engine/traits'
import { newCharacter } from '../src/state'

const reg = buildRegistry([])
const item = (id: string, more: Partial<InventoryEntry> = {}): InventoryEntry => ({ uid: id, itemId: id, qty: 1, equipped: true, attuned: true, ...more })
const make = (...inventory: InventoryEntry[]): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), level: 5, classId: 'fighter', speciesId: 'human', inventory, clock: { day: 3, sec: 36000 } })
const comp = (c: Character) => compute(c, reg)

describe('Hammer of Thunderbolts', () => {
  const hammer = (more = {}) => item('hammer_of_thunderbolts', { baseId: 'maul', ...more }), belt = (variant: string, more = {}) => item('belt_of_giant_strength', { variant, ...more })
  const str = (...l: InventoryEntry[]) => comp(make(...l)).stat('score.str')
  it('raises the Strength a belt or gauntlets give, to 30 at most', () => {
    expect(str(belt('belt_of_hill_giant_strength'))).toBe(21); expect(str(hammer(), belt('belt_of_hill_giant_strength'))).toBe(25)
    expect(str(hammer({ equipped: false }), item('gauntlets_of_ogre_power'))).toBe(23)
    expect(str(hammer(), belt('belt_of_giant_strength_storm'))).toBe(30)
    expect(str(hammer({ attuned: false }), belt('belt_of_hill_giant_strength'))).toBe(21); expect(str(hammer(), belt('belt_of_hill_giant_strength', { attuned: false }))).toBeLessThan(21)
    expect(JSON.stringify(comp(make(hammer(), belt('belt_of_hill_giant_strength'))).explain('score.str'))).toContain('with Hammer of Thunderbolts')
  })
  it('is only Giants\' Bane with one of them', () => {
    const hits = (...l: InventoryEntry[]) => comp(make(...l)).attacks.find((a) => a.itemUid === 'hammer_of_thunderbolts')!.hits?.map((h) => h.name) ?? []
    expect(hits(hammer())).not.toContain('Against a Giant'); expect(hits(hammer(), item('gauntlets_of_ogre_power'))).toContain('Against a Giant')
  })
})

describe('Eye and Hand of Vecna', () => {
  it('has charges for each, back at dawn', () => {
    let c = make(item('eye_and_hand_of_vecna', { variant: 'eye_and_hand_of_vecna' }))
    const it2 = itemOf(reg, c.inventory[0])!, left = () => ['eye', 'hand'].map((p) => chargesLeft(it2, c.inventory[0], p)), find = (n: string) => comp(c).powers.find((x) => x.p.name === n)!
    const cast = (n: string) => { c = usePower(c, comp(c), find(n)) }
    cast('Dominate Monster'); expect(left()).toEqual([3, 8]); expect(powerStop(c, comp(c), find('Dominate Monster'))).toBe('It has 3 charges left')
    cast('Finger of Death'); expect(left()).toEqual([3, 3])
    c = passTime(c, 86400, reg)
    for (const n of left()) expect(n).toBe(8)
    const names = entriesOf(it2, comp(c).powers.filter((x) => x.p.spell).map((x) => x.p))
    expect(names.map((x) => [x.name, x.ids.length])).toEqual([['Cast a Spell (Eye)', 5], ['Cast a Spell (Hand)', 4]])
    expect(names[0].text).toContain('Clairvoyance'); expect(names[0].text).not.toContain('Teleport')
  })
})

describe('Book of Vile Darkness', () => {
  it('asks for a save each time someone attunes to it', () => {
    const c = attuneNow(make(item('book_of_vile_darkness', { attuned: false, equipped: false })), 'book_of_vile_darkness'), due = attuneAsks(c, reg)
    expect(due.map((d) => d.save!.dc)).toEqual([17])
    expect(attuneAsks(braved(c, due[0]), reg)).toEqual([]); expect(braved(c, due[0]).activeEffects ?? []).toEqual([])
    const bad = braved(c, due[0], true)
    expect(bad.activeEffects!.map((id) => effectDef(reg, id)?.name)).toEqual(['Transformed into a Larva']); expect(bad.activeEffects![0].length).toBeLessThanOrEqual(60)
    expect(attuneAsks(attuneNow(endAttunement(braved(c, due[0]), due[0].uid), due[0].uid), reg)).toHaveLength(1)
    const undead = { ...reg, species: { ...reg.species, human: { ...reg.species.human, creatureType: 'Undead' } } }
    expect(attuneAsks(c, undead)).toEqual([])
  })
})

describe('Ioun Stones', () => {
  const stone = (v: string, on = true) => item('ioun_stone', { uid: v, variant: `ioun_stone_${v}`, equipped: on })
  it('are three at most', () => {
    const c = make(stone('agility'), stone('awareness'), stone('fortitude'), stone('protection', false)), m = comp(c), t = toggle(c, reg, m.gear!.limits, 'protection')
    expect(t.char).toBe(c); expect(t.why).toBe('You can only have 3 Ioun Stones in use at once'); expect(wearStop(c, reg, 'protection', ['agility'])).toBe('')
    const less = toggle(c, reg, m.gear!.limits, 'agility').char
    expect(toggle(less, reg, m.gear!.limits, 'protection').char.inventory[3].equipped).toBe(true)
  })
})

describe('items with Hit Points', () => {
  const body = { ac: 24, hp: 10, resist: ['all'] }, custom: ItemDef = { id: 'c', name: 'Homebrew Ioun Stone', type: 'wondrous', attunement: 'Requires Attunement', body, effects: [{ add: { ac: 1 } }] }
  const c = make({ uid: 's', custom, qty: 1, equipped: true, attuned: true })
  it('are none of the book\'s Ioun Stones', () => { expect(wornBodies(make(item('ioun_stone')), reg)).toEqual([]) })
  it('take the damage with their own defences', () => {
    expect(wornBodies(c, reg).map((w) => w.e.uid)).toEqual(['s'])
    const src = { from: 'save' as const, save: 'dex', half: true }
    expect(bodyTakes(body, [{ amount: 28, type: 'fire' }], src)).toBe(14); expect(bodyTakes(body, [{ amount: 28, type: 'fire' }], { ...src, saved: true })).toBe(7)
    expect(bodyTakes({ ac: 20, hp: 20, immune: ['poison'] }, [{ amount: 9, type: 'poison' }, { amount: 5 }], { from: 'attack' })).toBe(5)
  })
  it('are destroyed at 0: no benefit, and the attunement is over', () => {
    const hurt = hurtItem(c, reg, 's', 7), dead = hurtItem(hurt, reg, 's', 3), ac = comp(c).stat('ac')
    expect(hurt.inventory[0].hpLost).toBe(7); expect(comp(hurt).stat('ac')).toBe(ac)
    expect(comp(dead).stat('ac')).toBe(ac - 1); expect(dead.inventory[0].attuned).toBeUndefined()
    expect(attuneStop(dead, reg, 3, 's')).toBe("It's destroyed"); expect(toggle(dead, reg, comp(dead).gear!.limits, 's').why).toBe("It's destroyed")
    expect(attuneStop(setBodyHp(dead, reg, 's', 10), reg, 3, 's')).toBe('')
    expect(hurtItem({ ...c, inventory: [{ ...c.inventory[0], qty: 3 }] }, reg, 's', 50).inventory[0]).toMatchObject({ qty: 2, equipped: true })
  })
  it('can mend themselves', () => {
    const rope = (lost: number) => passTime(make(item('rope_of_climbing', { equipped: false, hpLost: lost })), 1500, reg).inventory[0].hpLost
    expect(rope(12)).toBe(7); expect(rope(3)).toBeUndefined(); expect(rope(20)).toBe(20)
  })
})

describe('beneficial and detrimental properties', () => {
  const table = reg.rules.itemProperties!, axe = (...traits: InventoryEntry['traits'] & object) => make(item('axe_of_the_dwarvish_lords', { traits })), on = (id: string, pick?: string) => comp(axe({ id, pick }))
  it('cover every roll once', () => {
    for (const [kind] of PROPERTY_KINDS) expect(table.filter((p) => p.kind === kind).flatMap((p) => Array.from({ length: p.to - p.from + 1 }, (_, i) => p.from + i)), kind).toEqual(Array.from({ length: 100 }, (_, i) => i + 1))
  })
  it('all work without errors', () => {
    const picks = { skill: 'arcana', damage: 'cold', ability: 'wis', creature: 'fey', spell: 'Light' }
    for (const p of table) { const m = on(p.id, p.pick && picks[p.pick]); expect(m.errors, p.id).toEqual([]); for (const a of m.attacks) expect([...a.hitParts, ...a.damageParts].filter((q) => q.label === 'Other'), p.id).toEqual([]) }
  })
  it('do what they say while attuned, held or not', () => {
    const plain = on('own')
    expect(on('minorGood_armor').stat('ac')).toBe(plain.stat('ac') + 1); expect(on('majorGood_speed').stat('speed')).toBe(plain.stat('speed') + 10)
    expect(on('majorGood_ability', 'int').stat('score.int')).toBe(plain.stat('score.int') + 2); expect(on('majorGood_ability').stat('score.int')).toBe(plain.stat('score.int'))
    expect(on('minorGood_resistance', 'cold').defenses.some((d) => d.key === 'resist.cold')).toBe(true)
    expect(on('majorBad_vulnerable').defenses.filter((d) => d.key.startsWith('vulnerable.'))).toHaveLength(13)
    expect(on('majorGood_force').attacks.find((a) => a.itemUid)!.damage).toContain('1d6')
    const away = make(item('axe_of_the_dwarvish_lords', { equipped: false, traits: [{ id: 'minorGood_armor' }] })); expect(comp(away).stat('ac')).toBe(comp(make()).stat('ac') + 1)
    expect(comp({ ...away, inventory: [{ ...away.inventory[0], attuned: false }] }).stat('ac')).toBe(comp(make()).stat('ac'))
  })
  it('cast a spell until dawn', () => {
    let c = axe({ id: 'minorGood_spell_1', pick: 'Shield' }); const x = comp(c).powers.find((y) => y.p.name === 'Cast Shield')!
    expect(x.p.again).toBe(6); c = usePower(c, comp(c), x)
    expect(powerStop(c, comp(c), x)).toBe('Used until dawn'); c = passTime(c, 86400, reg); expect(powerStop(c, comp(c), x)).toBe('')
  })
  it('do nothing before the quest is done', () => {
    const c = (done?: boolean) => comp(axe({ id: 'majorBad_quest', done }, { id: 'minorGood_armor' }))
    expect(c(true).stat('ac')).toBe(c().stat('ac') + 1)
  })
  it('allow no other attunement', () => {
    const c = make(item('axe_of_the_dwarvish_lords', { traits: [{ id: 'majorBad_alone' }] }), item('ring_of_protection'), item('cloak_of_protection', { attuned: false }))
    expect(attuneStop(c, reg, 3, 'cloak_of_protection')).toBe('Axe of the Dwarvish Lords lets you attune to nothing else')
    const after = settleAlone(c, reg); expect(after.inventory.map((e) => !!e.attuned)).toEqual([true, false, false]); expect(settleAlone(after, reg)).toBe(after)
  })
  it('ask for what attuning brings', () => {
    const c = axe({ id: 'majorBad_shock' }, { id: 'majorBad_psychic' }, { id: 'majorBad_god' }), due = attuneAsks(c, reg)
    expect(due.map((d) => [d.save?.dc, d.damage, d.chance])).toEqual([[10, undefined, undefined], [undefined, '8d10 psychic', undefined], [undefined, undefined, 10]])
    expect(due.reduce((x, d) => braved(x, d), c).inventory[0].braved!.did).toHaveLength(3); expect(attuneAsks(braved(c, due[1]), reg)).toHaveLength(2)
    expect(effectDef(reg, braved(c, due[0], true).activeEffects![0])?.name).toBe('Transformed into a Wight')
    const s = make(), low = drained(s, 'cha'); expect(comp(low).stat('score.cha')).toBe(comp(s).stat('score.cha') - 2)
    expect(comp(drained({ ...s, baseScores: { ...s.baseScores, cha: 4 } }, 'cha')).stat('score.cha')).toBe(3)
  })
  it('are rolled, never the same twice', () => {
    const it2 = itemOf(reg, item('eye_and_hand_of_vecna', { variant: 'eye_and_hand_of_vecna' }))!
    let n = 0; const d = () => (n = (n % 100) + 1), a = rollTrait(reg, [], 'minorGood', d)!, b = rollTrait(reg, [a], 'minorGood', d)!
    expect([a.id, b.id]).toEqual(['minorGood_skill', 'minorGood_no_poison']); expect(missing(reg, it2, [a], 'minorGood')).toBe(1); expect(missing(reg, it2, [], 'majorBad')).toBe(0)
    expect(fillPick({ a: ['x.{pick}'] }, 'y')).toEqual({ a: ['x.y'] }); expect(withTraits(reg, it2, [{ id: 'gone' }])).toBe(it2)
  })
})
