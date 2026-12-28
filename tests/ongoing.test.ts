import { describe, expect, it } from 'vitest'
import { applyCast, tidyCasts } from '../src/engine/casts'
import { compute } from '../src/engine/compute'
import { effectDef } from '../src/engine/effects'
import { buildRegistry } from '../src/engine/loader'
import { atLevel, concentratingApart, endEarly, endOngoing, forget, laterOf, ongoingOf, toEnd, useLater as doLater } from '../src/engine/ongoing'
import { lasting, spellEffectId } from '../src/engine/spellEffects'
import { castSpell, rollsAt, roundsIn, spellsOf, type CastHow } from '../src/engine/spells'
import { newCharacter } from '../src/state'
import type { Character, SpellDef } from '../src/engine/types'

const reg = buildRegistry(), spells = Object.values(reg.spells), comp = (c: Character) => compute(c, reg)
const own = (list: { id: string; spell?: string; custom?: Partial<SpellDef> }[], more: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), ownRules: true, level: 9, classId: 'fighter',
  statAdjust: { override: Object.fromEntries([1, 2, 3, 4, 5].map((n) => [`slots.${n}`, 3])) }, settings: { options: {}, spells: { list: list.map((x) => ({ ability: 'int', ...x })) } } as unknown as Character['settings'], ...more })
const cast = (c: Character, i: string, level: number, more: Partial<CastHow> = {}) => { const s = spellsOf(c, comp(c), reg).find((x) => x.key === `own:${i}`)!; return castSpell(c, comp(c), reg, s, { pay: { by: 'slot', level }, level, id: 'x', ...more }) }
const ID = spells.find((d) => d.name === "Dragon's Breath")!.id
const going = (c: Character) => ongoingOf(c, comp(c), reg)

describe('spells that last', () => {
  it('give the caster an effect of their own when cast on something else', () => {
    const c = cast(own([{ id: 'p', spell: 'polymorph' }]), 'p', 4)
    expect(c.activeEffects).toEqual(['concentrating', 'caster:polymorph@4'])
    expect(effectDef(reg, 'caster:polymorph@4')?.name).toBe('Polymorph - Caster')
    expect(c.effectRounds?.['caster:polymorph@4']).toBe(600)
    // each ends with the other
    expect(tidyCasts(endOngoing(c, 'caster:polymorph@4')).activeEffects).toEqual([])
    expect(tidyCasts({ ...c, activeEffects: ['caster:polymorph@4'] }).activeEffects).toEqual([])
  })
  it("but not when it's on the caster already", () => {
    const c = cast(own([{ id: 'h', spell: 'hex' }]), 'h', 1, { self: true })
    expect(c.activeEffects).toEqual(['concentrating', 'spell:hex'])
    expect(going(c)[0].acts.map((a) => a.l.name)).toEqual(['Move Curse'])
    expect(tidyCasts(endOngoing(c, 'spell:hex')).activeEffects).toEqual([])
  })
  it('two casts at once, and what they put on others ends with them', () => {
    let c = own([{ id: 'c', spell: 'charm_person' }, { id: 'a', spell: 'aid' }])
    c = cast(cast(c, 'c', 1), 'c', 1)
    expect(c.activeEffects).toEqual(['caster:charm_person@1', 'caster:charm_person@1#2'])
    c = cast(c, 'a', 2, { others: true, id: 'group', to: 'Mira' })
    expect(toEnd(c)).toEqual([])
    c = endOngoing(c, 'caster:aid@2')
    expect(toEnd(c)).toEqual([{ id: 'caster:aid@2', group: 'group' }])
    expect(toEnd(forget(c, ['caster:aid@2']))).toEqual([])
  })
  it('longer at higher levels, some without Concentration', () => {
    expect(atLevel(reg.spells.hex, 4).rounds).toBe(4800)
    expect(atLevel(reg.spells.bestow_curse, 6)).toMatchObject({ rounds: 4800, concentration: false })
    expect(atLevel(reg.spells.bestow_curse, 3)).toBe(reg.spells.bestow_curse)
    expect(cast(own([{ id: 'b', spell: 'bestow_curse' }]), 'b', 5).activeEffects).toEqual(['caster:bestow_curse@5'])
    expect(roundsIn('Concentration, up to 10 minutes')).toBe(100)
  })
  it('an instant one leaves nothing', () => expect(cast(own([{ id: 'f', spell: 'fireball' }]), 'f', 3).activeEffects ?? []).toEqual([]))
})

describe('what they let you do later', () => {
  it('rolls at the level it was cast at, and takes its action', () => {
    const c = cast(own([{ id: 's', spell: 'spiritual_weapon' }], { turnBased: true }), 's', 4), [o] = going({ ...c, turnUsed: {} }), a = o.acts[0]
    expect(a.rolls!.parts[0]).toMatchObject({ attack: 'melee' })
    expect(a.rolls!.parts[0].damage).toMatch(/^3d8/)
    const after = doLater({ ...c, turnUsed: {} }, comp(c), reg, o, a.l)
    expect(going(after)[0].acts[0].why).toBe('No Bonus Actions left this turn')
  })
  it('Dash and Disengage switch on, and an ending ends it', () => {
    const c = cast(own([{ id: 'r', spell: 'expeditious_retreat' }]), 'r', 1, { self: true }), [o] = going(c)
    expect(doLater(c, comp(c), reg, o, o.acts[0].l).activeEffects).toContain('dashing')
    const f = cast(own([{ id: 'd', spell: 'delayed_blast_fireball' }]), 'd', 7), [b] = going({ ...f, effectRounds: { ...f.effectRounds, 'caster:delayed_blast_fireball@7': 7 } })
    expect(b.acts[0].rolls!.parts[0].damage).toBe('15d6 fire')
    expect(tidyCasts(doLater(f, comp(f), reg, b, b.acts[0].l)).activeEffects).toEqual([])
  })
  it("Dragon's Breath is breathed by whoever has it, at the caster's DC", () => {
    const id = spellEffectId(reg.spells[ID], 3, 'cold', 15)
    expect(id).toBe(`spell:${ID}~cold@3!15`)
    const c = applyCast(own([]), { id: 'k', by: 'Mira', what: { name: "Dragon's Breath", effect: id, rounds: 10 } }, reg, 50, 'highest' as never).char, [o] = going(c)
    expect(o.acts[0].rolls!.parts[0].damage).toBe('4d6 cold')
    expect(o.acts[0].s.dc.total).toBe(15)
    // cast on someone else, its caster can only end it
    expect(going(cast(own([{ id: 'd', spell: ID }]), 'd', 2, { others: true, type: 'fire' }))).toMatchObject([{ name: "Dragon's Breath", acts: [], stop: true }])
  })
  it("a player's own spell rolls again, and keeps its name", () => {
    const c = cast(own([{ id: 'z', custom: { name: 'Frost: Storm!', level: 2, save: 'con', damage: '3d6 cold', duration: '1 minute' } }]), 'z', 2)
    expect(effectDef(reg, c.activeEffects![0])?.name).toBe('Frost: Storm! - Caster')
    expect(c.effectRounds?.[c.activeEffects![0]]).toBe(10)
    expect(going(c)[0].acts[0].l.name).toBe('Roll Again')
  })
  it('every entry works', () => {
    const c = own([]), k = comp(c)
    for (const d of spells) for (const l of laterOf(d)) {
      expect(new Set(laterOf(d).map((x) => x.name)).size, d.id).toBe(laterOf(d).length)
      if (l.gives) expect(effectDef(reg, l.gives), d.id).toBeTruthy()
      if (l.rolls) expect(rollsAt({ def: d, edit: {}, ability: 'int' }, d.level, k, 9).parts.length, d.id).toBeGreaterThan(0)
      if (l.by === 'target') expect(lasting(d), d.id).toBe(true)
      if (l.save) expect(reg.rules.abilities.some((a) => a.id === l.save), d.id).toBe(true)
    }
  })
})

describe('ending early', () => {
  it('lists everything held with Concentration, to end it, and nothing that has to run its course', () => {
    const c = cast(own([{ id: 'h', spell: 'haste' }, { id: 'p', spell: 'charm_person' }]), 'h', 3), list = going(c)
    expect(list).toMatchObject([{ name: 'Haste', acts: [], stop: true }])
    const ended = endEarly(c, list[0])
    expect(ended.activeEffects).toEqual([]); expect(ended.concentratingOn).toBeUndefined()
    expect(going(cast(c, 'p', 1)).map((o) => o.name)).toEqual(['Haste'])
  })
  it('has no End once a higher slot frees it from Concentration', () => {
    const c = own([{ id: 'b', spell: 'bestow_curse' }])
    expect(going(cast(c, 'b', 3))[0]?.stop).toBe(true)
    expect(going(cast(c, 'b', 5))[0]?.stop).toBeUndefined()
  })
  it("ends Concentration that isn't on a spell of this character's", () => {
    const c = { ...own([]), activeEffects: ['concentrating'], effectRounds: { concentrating: 10 }, concentratingOn: { id: 'g', name: 'Inspiring Words' } }
    expect(concentratingApart(c, going(c))).toEqual({ name: 'Inspiring Words', left: 10 })
    const ended = endEarly(c)
    expect(ended.activeEffects).toEqual([]); expect(ended.concentratingOn).toBeUndefined(); expect(ended.why?.at(-1)?.what).toBe('Ended Inspiring Words')
    const h = cast(own([{ id: 'h', spell: 'haste' }]), 'h', 3)
    expect(concentratingApart(h, going(h))).toBeUndefined()
  })
})
