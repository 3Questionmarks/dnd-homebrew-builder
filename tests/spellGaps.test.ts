import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyCast, undoCast, type Cast } from '../src/engine/casts'
import { compute } from '../src/engine/compute'
import { effectDef } from '../src/engine/effects'
import { buildRegistry } from '../src/engine/loader'
import { ongoingOf, settleMade, useLater as doLater } from '../src/engine/ongoing'
import { formOf } from '../src/engine/spellEffects'
import { castSpell, spellsOf, type CastHow } from '../src/engine/spells'
import { rollTable, rowFor, tablesFor } from '../src/engine/spellTables'
import { newTurn } from '../src/engine/turns'
import type { Character } from '../src/engine/types'
import { newCharacter } from '../src/state'
import { burst } from '../src/ui/spells/rollSpell'

const reg = buildRegistry(), comp = (c: Character) => compute(c, reg)
const own = (spell: string, more: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), ownRules: true, level: 9, classId: 'fighter', abilities: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 },
  settings: { options: {}, spells: { list: [{ id: 'a', spell, ability: 'int' }] } } as unknown as Character['settings'], ...more })
const cast = (c: Character, more: Partial<CastHow> = {}) => { const s = spellsOf(c, comp(c), reg).find((x) => x.key === 'own:a')!; return castSpell(c, comp(c), reg, s, { pay: { by: 'none' }, level: s.def.level, id: 'x', self: true, ...more }) }
const on = (id: string, more: Partial<Character> = {}) => own('guidance', { activeEffects: [id], ...more })
afterEach(() => { vi.restoreAllMocks() })

describe('buffs', () => {
  it('adds Guidance to the skill picked', () => {
    const c = cast(own('guidance'), { pick: 'stealth' })
    expect(effectDef(reg, c.activeEffects!.find((x) => x.startsWith('spell:'))!)?.name).toBe('Guidance (Stealth)')
    expect(comp(c).rollMods(['skill.stealth']).bonus.map((b) => b.expr)).toEqual(['1d4']); expect(comp(c).rollMods(['skill.arcana']).bonus).toEqual([])
  })
  it('lowers damage of the type picked for Resistance', () => { expect(comp(cast(own('resistance'), { pick: 'fire' })).lessDamage).toMatchObject([{ types: ['fire'], reduce: '1d4' }]) })
  it('gives Temporary Hit Points each turn with Heroism', () => {
    const c = cast(own('heroism'), { amount: 3 }); expect(c.activeEffects).toContain('spell:heroism@1+3')
    expect(newTurn(c, reg).hp.temp).toBe(3)
  })
  it('heals each turn with Regenerate, but only at 0 with Aura of Life', () => {
    const hp = (id: string, current: number) => newTurn(on(id, { hp: { current, temp: 0 } }), reg).hp.current
    expect([hp('spell:regenerate', 5), hp('spell:regenerate', 0), hp('spell:aura_of_life', 5), hp('spell:aura_of_life', 0)]).toEqual([6, 1, 5, 1])
  })
  it('makes a creature larger or smaller', () => {
    const big = comp(cast(own('enlarge_reduce'), { pick: 'enlarge' })), small = comp(cast(own('enlarge_reduce'), { pick: 'reduce' }))
    expect(big.rollMods(['check.str']).adv).toHaveLength(1); expect(small.rollMods(['check.str']).dis).toHaveLength(1)
    const hit = (c: typeof big) => JSON.stringify(c.attacks.find((a) => a.name === 'Unarmed Strike')); expect(hit(big)).toContain('1d4'); expect(hit(small)).toContain('1 - 1d4')
  })
  it('changes form with Alter Self without ending it', () => {
    const c = cast(own('alter_self'), { pick: 'aquatic', amount: 3 }), swim = comp(c); expect(swim.stat('speed.swim')).toBe(swim.stat('speed'))
    const o = ongoingOf(c, comp(c), reg)[0]; expect(o.acts.map((a) => a.l.name)).toEqual(['Change Appearance', 'Natural Weapons'])
    const next = doLater(c, comp(c), reg, o, o.acts[1].l), claws = comp(next).attacks.find((a) => a.name === 'Natural Weapons')
    expect(claws?.toHit).toBe(7); expect(claws?.damage).toContain('1d6'); expect(next.activeEffects).toContain('concentrating'); expect(next.effectRounds!['spell:alter_self~weapons@2+3']).toBe(600)
    expect(next.concentratingOn?.holds).toEqual(['spell:alter_self~weapons@2+3']); expect(ongoingOf(next, comp(next), reg)[0].acts.map((a) => a.l.name)).toEqual(['Aquatic Adaptation', 'Change Appearance'])
  })
  it('raises the maximum and what is left with Heroes’ Feast, and takes it back', () => {
    const c = own('guidance'), max = comp(c).stat('hp'), x: Cast = { id: 'k', by: 'Mira', what: { name: "Heroes' Feast", effect: "spell:heroes_feast@6+11", heal: 11, rounds: 14400 } }
    const id = Object.values(reg.spells).find((s) => s.name === "Heroes' Feast")!.id; x.what.effect = `spell:${id}@6+11`
    const { char, undo } = applyCast({ ...c, hp: { current: max, temp: 0 } }, x, reg, max, 'standard'); expect([comp(char).stat('hp'), char.hp.current]).toEqual([max + 11, max + 11])
    expect(undoCast(char, x, undo, reg, max + 11, 'standard').hp.current).toBe(max)
  })
  it('keeps the double of Mislead when its caster is seen again', () => {
    const c = cast(own('mislead')); expect(comp(c).conditions.map((x) => x.id)).toContain('invisible'); expect(c.concentratingOn?.holds).toHaveLength(2)
    const seen = { ...c, activeEffects: c.activeEffects!.filter((x) => !x.startsWith('spell:')) }; expect(ongoingOf(seen, comp(seen), reg)[0].name).toBe('Mislead')
  })
  it('makes berries that go when Goodberry ends', () => {
    const c = cast(own('goodberry')); expect(c.inventory.at(-1)).toMatchObject({ qty: 10, custom: { name: 'Goodberry' } }); expect(settleMade(c)).toBe(c)
    expect(settleMade({ ...c, activeEffects: [] }).inventory).toEqual([]); expect(settleMade({ ...c, id: 'other', activeEffects: [] }).inventory).toHaveLength(1)
  })
})

describe('rolls', () => {
  const spell = (id: string) => reg.spells[id]
  it('has a result for every number on each table', () => {
    for (const s of Object.values(reg.spells)) for (const t of [...(s.tables ?? []), ...(s.later ?? []).flatMap((l) => l.tables ?? [])]) if (t.rows) {
      const m = t.dice.match(/^1d(\d+)$/)!; for (const pick of s.picks ?? [undefined]) for (let n = 1; n <= +m[1]; n++) expect(rowFor(t, n, pick), `${s.name} ${pick} ${n}`).toBeTruthy()
    }
  })
  it('finds where Teleport goes by how well the place is known', () => {
    const t = spell('teleport').tables![0], at = (n: number, p: string) => rowFor(t, n, p)?.name
    expect([at(1, 'circle'), at(5, 'very'), at(24, 'very'), at(33, 'casual'), at(74, 'once'), at(51, 'false_place'), at(100, 'false_place')]).toEqual(['On Target', 'Mishap', 'Off Target', 'Mishap', 'On Target', 'Similar Area', 'Similar Area'])
  })
  it('rolls two more rays, without another Special', () => {
    for (let i = 0; i < 200; i++) { const l = rollTable(spell('prismatic_spray').tables![0], 'x'); expect(l.length).toBe(l[0].roll.total === 8 ? 3 : 1); expect(l.slice(1).every((x) => x.roll.total !== 8)).toBe(true) }
  })
  it('only rolls the stress of Wish when it is called for', () => { expect(tablesFor(spell('wish').tables, 'copy')).toEqual([]); expect(tablesFor(spell('wish').tables, 'other')).toHaveLength(2) })
  it('has a save of its own for each Symbol', () => { const s = spell('symbol'); expect([formOf(s, 'death').save, formOf(s, 'fear').save, !!formOf(s, 'fear').damage]).toEqual(['con', 'wis', false]) })
  it('takes a die off Tsunami each round', () => {
    const c = cast(own('tsunami'), { self: false }), id = c.activeEffects!.find((x) => x.startsWith('caster:'))!, dmg = (left: number) => { const x = { ...c, effectRounds: { ...c.effectRounds, [id]: left } }; return ongoingOf(x, comp(x), reg)[0].acts[0].rolls?.parts[0].damage }
    expect([dmg(5), dmg(4), dmg(1)]).toEqual(['5d10 bludgeoning', '4d10 bludgeoning', '1d10 bludgeoning'])
  })
  it('adds a d8 for each 8, up to the modifier', () => {
    const r = { id: 1, label: 'x', expr: '2d8 fire', total: 16, detail: '2d8\n2d8[8, 8]', time: 0, split: [{ type: 'fire', total: 16 }], dice: [{ sides: 8, value: 8 }, { sides: 8, value: 8 }] }
    expect(burst(r, 0)).toBe(r); const x = burst(r, 1); expect(x.dice).toHaveLength(3); expect(x.total).toBe(16 + x.dice![2].value); expect(x.split![0].total).toBe(x.total)
  })
})
