import { describe, expect, it } from 'vitest'
import { attune, attunedTo, attuneInRest, attuningTo, becomes, busyWith, identify, identifyNow, IDENTIFY, offersAttunement, tickAttuning } from '../src/engine/attunement'
import { passTime } from '../src/engine/clock'
import { compute, itemOf } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { restResult, takeRest, type RestPlan } from '../src/engine/restPlan'
import { store } from '../src/engine/moveItems'
import type { Character, InventoryEntry } from '../src/engine/types'
import { newCharacter } from '../src/state'
import { looksLike } from '../src/ui/Identify'

const reg = buildRegistry([])
const unid = (uid: string, u: object = { base: 'greatsword' }): InventoryEntry => ({ uid, itemId: 'unidentified', qty: 1, unid: { id: `id-${uid}-00000`, ...u } })
const has = (inventory: InventoryEntry[], options = {}): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), ownRules: true, settings: { options }, inventory })
const rest = (attuneTo: string[]): RestPlan => ({ kind: 'short', hours: 1, hp: 0, back: 0, spent: 0, exh: 0, res: [], mods: [], effects: [], temps: null, partial: false, counts: false, maxHp: 10, attune: attuneTo })

describe('unidentified items', () => {
  it('look like what they are made from and work as that, and say nothing else', () => {
    const it = itemOf(reg, unid('a'))!
    expect(it).toMatchObject({ name: 'Unidentified magic item (Greatsword)', damage: '2d6', type: 'weapon', weight: 6 })
    expect(it.rarity ?? it.cost ?? it.attunement ?? it.bonus).toBeUndefined()
    expect(itemOf(reg, unid('a', { kind: 'ring' }))).toMatchObject({ name: 'Unidentified magic item (Ring)', type: 'ring' })
    expect(itemOf(reg, unid('a', { kind: 'wondrous', look: 'Cloak' }))!.name).toBe('Unidentified magic item (Cloak)')
    expect(compute({ ...has([{ ...unid('a'), equipped: true }]) }, reg).attacks.some((a) => a.name.includes('Greatsword'))).toBe(true)
  })
  it('are identified by an hour of study, one after another', () => {
    let c = identify(identify(has([unid('a'), unid('b')]), reg, 'a'), reg, 'b')
    expect(attuningTo(c)).toEqual([]); expect(busyWith(c)).toHaveLength(2)
    c = passTime(c, 5400, reg)
    expect(c.inventory.map((e) => !!e.unid!.done)).toEqual([true, false]); expect(busyWith(c)).toMatchObject([{ uid: 'b', done: 1800 }])
    expect(c.inventory[0].attuned).toBeUndefined()
  })
  it('are identified in a rest, or by attuning to them in one', () => {
    const c = has([unid('a'), unid('b')]), one = takeRest(c, rest([IDENTIFY + 'b']), reg), two = takeRest(c, rest(['a']), reg)
    expect(one.inventory.map((e) => !!e.unid!.done)).toEqual([false, true]); expect(attunedTo(one, reg)).toEqual([])
    expect(restResult(c, one, reg)).toContain('Identified: Unidentified magic item (Greatsword)')
    expect(two.inventory[0]).toMatchObject({ attuned: true, unid: { done: true } })
  })
  it('take an attunement slot only when attuned to, and two that look alike can both be', () => {
    const c = attune(identify(has([unid('a'), unid('b'), unid('c')]), reg, 'a'), reg, 2, 'b')!
    expect(attune(c, reg, 1, 'c')).toBeNull(); expect(attuningTo(attune(c, reg, 2, 'c')!)).toHaveLength(2)
    // attuning instead of studying: it's in the list once
    expect(busyWith(attune(c, reg, 3, 'a')!).filter((x) => x.uid === 'a')).toMatchObject([{ uid: 'a' }])
  })
  it('become what they are where they are', () => {
    const c = has([{ ...unid('a'), equipped: true, notes: 'from the crypt', edits: { name: 'Shiny' }, attuned: true }])
    const now = becomes(identifyNow(c, 'a'), reg, 'a', { itemId: 'longsword' }).inventory[0]
    expect(now).toEqual({ uid: 'a', itemId: 'longsword', qty: 1, equipped: true, notes: 'from the crypt', attuned: undefined })
  })
  it('do not stack with others that look the same', () => {
    const potion = (uid: string) => unid(uid, { kind: 'potion' }), box: InventoryEntry = { uid: 'box', itemId: 'backpack', qty: 1 }
    expect(store([box, { ...potion('a'), in: 'box' }, potion('b')], 'b', 1, 'box', reg, 'n')).toHaveLength(3)
  })
  it('are not offered for attuning with the rule off', () => {
    const e = unid('a'); expect(offersAttunement(has([e]), reg, e)).toBe(true); expect(offersAttunement(has([e], { unidentified: false }), reg, e)).toBe(false)
  })
  it('ignore a rest plan for something that is gone', () => {
    const c = has([unid('a')]); expect(busyWith(attuneInRest(c, [IDENTIFY + 'x'], reg))).toEqual([]); expect(tickAttuning(c, 100)).toBe(c)
  })
  it('take their looks from the real item', () => {
    const it = (id: string) => reg.items[id], all = Object.values(reg.items)
    const cloak = all.find((x) => x.name === 'Cloak of Protection')!, ring = all.find((x) => x.name === 'Ring of Protection')!
    expect(looksLike(cloak, reg)).toEqual({ kind: 'wondrous', look: 'Cloak' }); expect(looksLike(ring, reg)).toEqual({ kind: 'ring' })
    expect(looksLike({ id: 'x', name: 'Flametongue', type: 'weapon', baseId: 'greatsword', rarity: 'rare' }, reg)).toEqual({ base: 'greatsword' }); expect(it('greatsword')).toBeDefined()
    // every magic item can pass for something
    for (const x of all.filter((i) => i.rarity)) { const l = looksLike(x, reg), n = itemOf(reg, unid('a', l))!.name; expect(n).toMatch(/^Unidentified magic item \(.+\)$/) }
  })
})
