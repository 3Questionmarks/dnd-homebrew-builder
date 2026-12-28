import { describe, expect, it } from 'vitest'
import { applyCast, asksFirst, heal, undoCast, type Cast } from '../src/engine/casts'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { countered, dispel, isDead, kill, restore, restRaised, revive, spellsAmong, timesRevived, undie } from '../src/engine/restore'
import { castSpell, slotName, spellsOf } from '../src/engine/spells'
import { spellEffectId } from '../src/engine/spellEffects'
import { cardOf } from '../src/online/campaigns'
import { newCharacter } from '../src/state'
import type { Character } from '../src/engine/types'

const reg = buildRegistry([])
const make = (more: Partial<Character> = {}): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), ownRules: true, level: 5, ...more })
const does = (c: Character, spell: string, pick?: string, level?: number) => restore(c, reg.spells[spell], pick, level ?? reg.spells[spell].level, reg, 40)
const sent = (spell: string, pick?: string): Cast => ({ id: 'k', by: 'Mira', what: { name: reg.spells[spell].name, effect: spellEffectId(reg.spells[spell], reg.spells[spell].level, pick) } })
const at0 = (fail = 0): Partial<Character> => ({ hp: { current: 0, temp: 0 }, deathSaves: { success: 0, fail } })

describe('death', () => {
  it('is a status of its own, at three failed saves or too much Exhaustion', () => {
    const on = (c: Character) => compute(c, reg).activeEffects.includes('dead')
    expect([on(make()), on(make(at0(2))), on(make(at0(3))), on(make({ exhaustion: 6 }))]).toEqual([false, false, true, true])
    for (const c of [make(at0(3)), make({ exhaustion: 6 })]) { expect(isDead(c, reg)).toBe(true); expect(cardOf(c, reg).dying).toBe('Dead'); expect(cardOf(c, reg).tags?.some((t) => t.id === 'e:dead')).toBe(true) }
  })
  it('counts coming back, but not a mistake put right', () => {
    const c = kill(make({ exhaustion: 2 }))
    expect(timesRevived(undie(c, reg))).toBe(0)
    const back = heal(c, 5, 40, reg)
    expect(back).toMatchObject({ hp: { current: 5 }, exhaustion: 1 }); expect(timesRevived(back)).toBe(1); expect(timesRevived(revive(kill(back), 40, 40, reg))).toBe(2)
    expect(compute(back, reg).evalF('revived * 2')).toBe(2)
  })
  it('takes the penalty of Raise Dead down with each Long Rest', () => {
    let c = does(kill(make({ conditions: ['poisoned'] })), 'raise_dead')
    expect(c).toMatchObject({ hp: { current: 1 }, conditions: [] })
    expect(compute(c, reg).rollMods(['d20', 'save']).bonus.map((b) => b.expr)).toEqual(['-4'])
    expect(restRaised(c, 'short').settings?.raised).toBe(4)
    for (let i = 0; i < 4; i++) c = restRaised(c, 'long')
    expect(compute(c, reg).activeEffects).not.toContain('raised'); expect(c.settings?.raised).toBeUndefined()
  })
  it('only brings back the dead', () => {
    const c = make({ hp: { current: 7, temp: 0 } }); expect(does(c, 'revivify')).toBe(c); expect(does(make(at0(3)), 'spare_the_dying').deathSaves).toEqual({ success: 0, fail: 3 })
    expect(compute(does(make(at0(1)), 'spare_the_dying'), reg).activeEffects).toContain('stable')
    expect(does(kill(make()), 'true_resurrection').hp.current).toBeNull()
  })
})

describe('cures', () => {
  it('ends what each spell says', () => {
    const c = make({ conditions: ['poisoned', 'blinded', 'charmed'], exhaustion: 3, hp: { current: 3, temp: 0 } })
    expect(does(c, 'lesser_restoration', 'poisoned').conditions).toEqual(['blinded', 'charmed'])
    expect(does(c, 'greater_restoration', 'exhaustion')).toMatchObject({ exhaustion: 2, conditions: c.conditions })
    expect(does(c, 'heal').conditions).toEqual(['charmed'])
    expect(does(c, 'power_word_heal')).toMatchObject({ hp: { current: null }, conditions: ['blinded'] })
    const low = make({ activeEffects: ['drain:str'], abilityAdjust: { others: { str: [{ amount: -2, note: '' }, { amount: 1, note: '' }] } }, statAdjust: { others: { hp: [{ amount: -5, note: '' }], ac: [{ amount: -1, note: '' }] } } })
    expect(does(low, 'greater_restoration', 'scores')).toMatchObject({ activeEffects: [], abilityAdjust: { others: { str: [{ amount: 1 }] } } })
    expect(does(low, 'greater_restoration', 'max').statAdjust?.others).toEqual({ hp: [], ac: [{ amount: -1, note: '' }] })
  })
  it('works on an ally, leaves nothing on them, and can be undone', () => {
    const c = make({ conditions: ['poisoned', 'prone'] }), x = sent('lesser_restoration', 'poisoned')
    expect(asksFirst(x.what, c, reg)).toBe(false)
    const { char, undo } = applyCast(c, x, reg, 40, 'standard' as never)
    expect(char.conditions).toEqual(['prone']); expect(char.activeEffects ?? []).toEqual([]); expect(char.effectFrom).toBeUndefined()
    expect(undoCast(char, x, undo, reg, 40, 'standard' as never).conditions?.sort()).toEqual(['poisoned', 'prone'])
    const p = applyCast(c, { ...sent('protection_from_poison'), what: { ...sent('protection_from_poison').what, rounds: 600 } }, reg, 40, 'standard' as never).char
    expect(p.conditions).toEqual(['prone']); expect(p.activeEffects).toEqual(['spell:protection_from_poison'])
  })
  it('asks before a revival, which can be undone too', () => {
    const c = kill(make()), x = sent('raise_dead')
    expect([asksFirst(x.what, c, reg), asksFirst(x.what, c, reg, true)]).toEqual([true, false])
    const { char, undo } = applyCast(c, x, reg, 40, 'standard' as never); expect(char.hp.current).toBe(1); expect(timesRevived(char)).toBe(1)
    const back = undoCast(char, x, undo, reg, 40, 'standard' as never); expect(isDead(back, reg)).toBe(true); expect(timesRevived(back)).toBe(0); expect(back.settings?.raised).toBeUndefined()
  })
})

describe('ending spells', () => {
  const on = ['hasted', 'spell:aid@5', 'spell:mage_armor', 'raging', 'caster:web@2']
  it('knows which effects are spells, and their levels', () => { expect(spellsAmong(reg, on).map((x) => [x.name, x.level])).toEqual([['Haste', 3], ['Aid', 5], ['Mage Armor', 1]]) })
  it('ends those up to the slot, or the one a check was for', () => {
    const c = make({ activeEffects: on })
    expect(dispel(c, reg, 3).activeEffects).toEqual(['spell:aid@5', 'raging', 'caster:web@2']); expect(dispel(c, reg, 3, 'aid').activeEffects).toEqual(['hasted', 'spell:mage_armor', 'raging', 'caster:web@2'])
    const x: Cast = { id: 'k', by: 'Mira', what: { name: 'Dispel Magic', effect: 'spell:dispel_magic@3' } }
    expect(asksFirst(x.what, c, reg)).toBe(true); expect(applyCast(c, x, reg, 40, 'standard' as never).char.activeEffects).toEqual(['spell:aid@5', 'raging', 'caster:web@2'])
  })
  it('gives the slot back when it is countered, but not the action', () => {
    const c = make({ turnBased: true, statAdjust: { override: { 'slots.1': 2 } }, settings: { spells: { list: [{ id: 'a', spell: 'shield_of_faith', ability: 'wis' }] } } as Character['settings'] }), comp = compute(c, reg), s = spellsOf(c, comp, reg).find((x) => x.key === 'own:a')!
    const cast = castSpell(c, comp, reg, s, { pay: { by: 'slot', level: 1 }, level: 1, self: true, id: 'z' }), back = countered(cast, c, cast, slotName(1))
    expect(cast.resourcesUsed[slotName(1)]).toBe(1); expect(cast.activeEffects).toContain('concentrating')
    expect(back.resourcesUsed[slotName(1)]).toBe(0); expect(back.activeEffects ?? []).toEqual([]); expect(back.turnUsed?.slotCast).toBe(0); expect(back.turnUsed?.bonus).toBe(cast.turnUsed?.bonus)
  })
})
