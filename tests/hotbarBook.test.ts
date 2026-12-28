// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { findEntry } from '../src/engine/hotbar'
import { buildRegistry } from '../src/engine/loader'
import type { Character } from '../src/engine/types'
import { newCharacter } from '../src/state'
import { useActs } from '../src/ui/acts'
import { bookOf, type Entry } from '../src/ui/hotbar/book'
import { EntryTip } from '../src/ui/hotbar/EntryTip'
import { RichCtx } from '../src/ui/RichText'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const reg = buildRegistry()
const book = (p: Partial<Character>, can = true) => {
  const char: Character = { ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), hp: { current: 10, temp: 0 }, turnBased: true, ...p }, comp = compute(char, reg)
  let out: Entry[] = []
  const Sheet = () => {
    const acts = useActs({ char, comp, reg, update: () => {}, roller: { mode: 'normal', push: () => {}, roll: () => {}, last: () => undefined } as never, onRoll: () => {}, say: () => {} })
    out = bookOf({ char, comp, reg }, acts, () => ({ two: false, can }))
    return null
  }
  act(() => createRoot(document.createElement('div')).render(createElement(Sheet)))
  return { list: out, comp, get: (id: string) => out.find((e) => e.id === id) }
}
const bag: Character['inventory'] = [
  { uid: 'a', itemId: 'longsword', qty: 1, equipped: true }, { uid: 'p', itemId: 'potion_of_healing', variant: 'potion_of_healing', qty: 2 },
]

describe('the book of actions', () => {
  it('has Stand Up, which works only while Prone', () => {
    expect(book({}).get('std:move:Stand Up')?.why).toBe("you aren't Prone")
    expect(book({ conditions: ['prone'] }).get('std:move:Stand Up')?.why).toBe('')
  })
  it('lists a Versatile weapon once for each grip', () => {
    const { get } = book({ inventory: bag })
    expect([get('atk:a:1')?.name, get('atk:a:2')?.name]).toEqual(['Longsword, one-handed', 'Longsword, two-handed'])
    expect(get('atk:a:1')!.sub).toContain('1d8')
    expect(get('atk:a:2')!.sub).toContain('1d10')
  })
  it('says why two hands can\'t be used', () => {
    const { get } = book({ inventory: bag }, false)
    expect([get('atk:a:1')!.why, get('atk:a:2')!.why]).toEqual(['', 'your other hand is full'])
  })
  it('has your spells by level, with what stops them, and an item\'s with the item as source', () => {
    const { list, get } = book({
      inventory: [{ uid: 'w', itemId: 'wand_of_fireballs', qty: 1, equipped: true, attuned: true }], statAdjust: { override: { 'slots.1': 1 } }, turnUsed: { slotCast: 1 },
      settings: { spells: { list: [{ id: 'a', spell: 'fire_bolt' }, { id: 'b', spell: 'magic_missile' }, { id: 'c', spell: 'misty_step', from: 'Fey Touched', free: { by: 'number', n: 1, per: 'long' } }] } } as never,
    })
    expect(list.filter((e) => e.spell).map((e) => [e.name, e.under, e.kind])).toEqual([['Fire Bolt', 'Cantrips', 'action'], ['Magic Missile', '1st level', 'action'], ['Misty Step', '2nd level', 'bonus'], ['Fireball', '3rd level', 'action']])
    expect(get('spell:own:a')!.why).toBe('')
    expect(get('spell:own:b')).toMatchObject({ why: 'Already cast with a slot this turn', res: 'Level 1 Spell Slots' })
    expect(get('spell:own:c')).toMatchObject({ why: '', count: 1 })
    expect(list.find((e) => e.name === 'Fireball')).toMatchObject({ count: 7, spell: { source: 'Wand of Fireballs' } })
    expect(list.filter((e) => e.tab === 'items')).toEqual([])
  })
  it('has the common actions, and what a feature lets you do as a Bonus Action', () => {
    const { get } = book({ classId: 'rogue', level: 2 })
    expect(get('std:action:Dash')?.kind).toBe('action')
    expect(get('std:action:Dodge')).toBeTruthy()
    expect(get('std:bonus:Dash')?.sub).toBe('Bonus Action · Cunning Action')
    expect(get('std:bonus:Hide')).toBeTruthy()
  })
  it('greys out what has nothing left to pay for it', () => {
    const { get } = book({ classId: 'rogue', level: 2, turnUsed: { action: 1 } })
    expect(get('std:action:Dash')!.why).toMatch(/left this turn/)
    expect(get('std:bonus:Dash')!.why).toBe('')
  })
  it('lets the attacks left in an Attack action be made', () => {
    expect(book({ inventory: bag, turnUsed: { action: 1, attacksLeft: 1 } }).get('atk:a:1')!.why).toBe('')
    expect(book({ inventory: bag, turnUsed: { action: 1 } }).get('atk:a:1')!.why).not.toBe('')
  })
  it('counts what\'s used up', () => {
    expect(book({ inventory: bag }).list.find((e) => e.group === 'Potions and supplies')).toMatchObject({ name: 'Potion of Healing', count: 2, kind: 'bonus' })
  })
  it('has no two entries with the same id', () => {
    const { list, comp } = book({ inventory: bag, classId: 'barbarian', level: 9, speciesId: 'orc' }), ids = list.map((e) => e.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const e of list) expect(renderToStaticMarkup(createElement(RichCtx.Provider, { value: { reg, comp } }, createElement(EntryTip, { e })))).not.toMatch(/undefined|\[object|NaN/)
  })
  it('finds another of the same item once the first is gone', () => {
    const { list } = book({ inventory: [{ ...bag[1], uid: 'new' }] })
    expect(findEntry(list, { id: 'item:old:Drink', name: 'Potion of Healing', item: list.find((e) => e.group === 'Potions and supplies')!.item })?.id).toMatch(/^item:new:/)
  })
  it('has every skill, ability check and save, with what is added to it', () => {
    const { get } = book({ classId: 'fighter', baseScores: { str: 16, dex: 14, con: 10, int: 10, wis: 10, cha: 10 } })
    expect(get('skill:athletics')).toMatchObject({ name: 'Athletics', sub: '+3' })
    expect([get('check:dex')!.test!.mod, get('save:str')!.test!.mod, get('save:dex')!.test!.mod, get('init')!.test!.mod]).toEqual([2, 5, 2, 2])
  })
})

it('puts everything on a page of the book, a class\'s by the level it came at', () => {
  const { get, list } = book({ level: 5, classId: 'fighter', speciesId: 'orc', inventory: bag }), at = (n: string) => { const e = list.find((x) => x.name === n)!; return [e.tab, e.under] }
  expect(at('Second Wind')).toEqual(['class', 'Fighter level 1'])
  expect(at('Action Surge')).toEqual(['class', 'Fighter level 2'])
  expect(at('Adrenaline Rush')).toEqual(['other', 'Orc'])
  expect(get('std:action:Dash')).toMatchObject({ tab: 'common', under: 'Actions' })
  expect(list.filter((e) => e.tab === 'items').map((e) => e.under)).toContain('Potions')
  expect(list.filter((e) => e.tab === 'attacks').map((e) => e.under)).toContain('Weapons')
})

it('says what can be switched off again, and not what using it does', () => {
  const { get, list, comp } = book({ level: 2, classId: 'fighter' })
  const tip = (e: Entry) => renderToStaticMarkup(createElement(RichCtx.Provider, { value: { reg, comp } }, createElement(EntryTip, { e })))
  const surge = tip(list.find((e) => e.name === 'Action Surge')!)
  expect(surge).toContain('Toggleable'); expect(surge).not.toContain('Use it')
  expect(tip(get('std:action:Dodge')!)).toContain('Toggleable')
  // Dash is taken again, not ended
  expect(tip(get('std:action:Dash')!)).not.toContain('Toggleable')
})

it('has damage with no attack roll of its own, such as Sneak Attack', () => {
  const { list } = book({ level: 5, classId: 'rogue', inventory: bag }), e = list.find((x) => x.name === 'Sneak Attack')!
  expect(e).toMatchObject({ tab: 'attacks', under: 'Damage only', attack: { damage: true } })
  expect(e.sub).toContain('3d6')
})
