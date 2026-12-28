import { describe, expect, it } from 'vitest'
import { applyCast, undoCast, type Cast } from '../src/engine/casts'
import { compute } from '../src/engine/compute'
import { choicesOf, resolveBlock } from '../src/engine/extras'
import { buildRegistry } from '../src/engine/loader'
import { ongoingOf, useLater as doLater } from '../src/engine/ongoing'
import { crOf, endShape, formsFor, multiattack, settleShape, speedsOf, takeForm } from '../src/engine/shape'
import { castSpell, spellsOf, type CastHow } from '../src/engine/spells'
import type { Character, ItemDef } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry(), comp = (c: Character) => compute(c, reg), settle = (c: Character) => settleShape(c, reg)
const own = (spell: string, more: Partial<Character> = {}): Character => { const c = newCharacter(reg.rules.abilities.map((a) => a.id)); return { ...c, ownRules: true, level: 9, classId: 'fighter', speciesId: 'dwarf', baseScores: { str: 16, dex: 12, con: 14, int: 17, wis: 8, cha: 10 }, settings: { ...c.settings, options: {}, spells: { list: [{ id: 'a', spell, ability: 'int' }] } } as unknown as Character['settings'], ...more } }
const cast = (c: Character, pick?: string, more: Partial<CastHow> = {}) => { const s = spellsOf(c, comp(c), reg).find((x) => x.key === 'own:a')!; return settle(castSpell(c, comp(c), reg, s, { pay: { by: 'none' }, level: s.def.level, id: 'x', self: true, pick, ...more })) }

describe('forms', () => {
  it('offers what the spell allows', () => {
    const ids = (s: string, level: number) => formsFor(reg.spells[s].shape!, reg, level).map((x) => reg.creatures[x.id])
    expect(ids('polymorph', 2).every((d) => d.type!.startsWith('Beast') && crOf(d.cr) <= 2)).toBe(true); expect(ids('polymorph', 8).some((d) => d.name === 'Tyrannosaurus Rex')).toBe(true); expect(ids('polymorph', 7).some((d) => d.name === 'Tyrannosaurus Rex')).toBe(false)
    expect(ids('animal_shapes', 20).every((d) => crOf(d.cr) <= 4 && !/Huge|Gargantuan/.test(d.size!))).toBe(true)
    expect(ids('shapechange', 17).some((d) => /Construct|Undead/.test(d.type!))).toBe(false); expect(ids('shapechange', 17).some((d) => d.name === 'Adult Red Dragon')).toBe(true)
    expect(choicesOf(reg.spells.true_polymorph, reg).every((d) => crOf(d.cr) <= 9)).toBe(true); expect(ids('magic_jar', 1).some((d) => d.name === 'Commoner')).toBe(true)
  })
  it('reads speeds and Multiattack', () => {
    expect(speedsOf({ speed: '40 ft., Climb 30 ft., Fly 80 ft. (hover)' })).toEqual({ walk: 40, climb: 30, fly: 80 })
    expect(multiattack(resolveBlock(reg.creatures.brown_bear))).toBe(2); expect(multiattack(resolveBlock(reg.creatures.wolf))).toBe(1); expect(multiattack(resolveBlock(reg.creatures.tarrasque))).toBe(4)
  })
})

describe('Polymorph', () => {
  const plain = own('polymorph'), before = comp(plain), bear = cast({ ...plain, hp: { current: 20, temp: 3 } }, 'brown_bear'), b = comp(bear), def = reg.creatures.brown_bear
  it('puts the stat block in place of the character', () => {
    for (const a of ['str', 'dex', 'con', 'int', 'wis', 'cha']) expect(b.stat(`score.${a}`)).toBe(def.scores![a])
    expect([b.stat('ac'), b.stat('speed'), b.stat('speed.climb'), b.stat('sense.darkvision'), b.stat('initiative')]).toEqual([def.ac, 40, 30, 60, def.init])
    expect(b.stat('hp')).toBe(before.stat('hp')); expect(b.attacks.map((a) => [a.name, a.toHit])).toEqual([['Bite', 5], ['Claw', 5]]); expect(b.attacksPerAction).toBe(2)
    expect(b.noSpells).toContain('Polymorph'); expect(b.actions).toEqual([]); expect(b.stat('save.str')).toBe(3); expect(b.stat('skill.perception')).toBe(3); expect(b.errors).toEqual([])
    expect(b.features.length).toBe(before.features.length)
    expect(b.explain('ac').map((p) => [p.label, p.amount])).toEqual([['Brown Bear', def.ac]])
  })
  it('still counts other spells', () => { const c = comp({ ...bear, activeEffects: [...bear.activeEffects!, 'spell:shield', 'hasted'] }); expect(c.stat('ac')).toBeGreaterThan(b.stat('ac')); expect(c.stat('speed')).toBe(80) })
  it('leaves items without effect', () => { const armor = { id: 'p', name: 'Plate', type: 'armor', armorType: 'heavy', ac: 18, weight: 65 } as unknown as ItemDef; const c = { ...bear, inventory: [{ uid: 'p', custom: armor, qty: 1, equipped: true }] } as Character; expect(comp(c).stat('ac')).toBe(def.ac); expect(comp(c).stat('carried')).toBe(0); expect(compute(endShape({ ...c, activeEffects: [] }, reg), reg).stat('ac')).toBe(18) })
  it('gives Temporary Hit Points, and ends without them', () => {
    expect(bear.hp).toMatchObject({ current: 20, temp: def.hp })
    const over = settle({ ...bear, hp: { current: 20, temp: 0 } }); expect(over.activeEffects?.some((x) => x.includes('polymorph'))).toBe(false); expect(over.settings?.shape).toBeUndefined()
    const ended = settle({ ...bear, activeEffects: [], hp: { current: 20, temp: 9 } }); expect(ended.hp).toMatchObject({ current: 20, temp: 0 }); expect(settle(ended)).toBe(ended)
  })
  it('comes from someone else, and can be taken back', () => {
    const x: Cast = { id: 'k', by: 'Mira', what: { name: 'Polymorph', effect: 'spell:polymorph~wolf', rounds: 600 } }, r = applyCast(plain, x, reg, 60, 'standard'), wolf = settle(r.char)
    expect(comp(wolf).shape?.block.name).toBe('Wolf'); expect(wolf.hp.temp).toBe(reg.creatures.wolf.hp)
    const back = settle(undoCast(wolf, x, r.undo, reg, 60, 'standard')); expect(comp(back).shape).toBeUndefined(); expect(back.hp.temp).toBe(0)
    // another one takes its place, with its own Hit Points
    const two = settle(applyCast({ ...wolf, hp: { ...wolf.hp, temp: 1 } }, { id: 'l', by: 'Mira', what: { name: 'Polymorph', effect: 'spell:polymorph~brown_bear' } }, reg, 60, 'standard').char); expect(two.activeEffects).toEqual(['spell:polymorph~brown_bear']); expect(two.hp.temp).toBe(def.hp)
  })
  it('ends Concentration with it', () => { expect(bear.concentratingOn).toMatchObject({ name: 'Polymorph', by: 'spell:polymorph~brown_bear' }) })
})

describe('Shapechange', () => {
  const c = own('shapechange', { level: 17 }), was = comp(c), d = cast(c, 'adult_red_dragon'), s = comp(d)
  it('keeps the mind, proficiencies and spells', () => { expect([s.stat('score.int'), s.stat('score.str')]).toEqual([was.stat('score.int'), 27]); expect(s.noSpells).toEqual([]); expect(s.stat('spell.dc.int')).toBe(was.stat('spell.dc.int')); expect(s.stat('save.con')).toBeGreaterThanOrEqual(s.stat('con') + s.stat('prof')) })
  it('changes form without more Hit Points', () => {
    const o = ongoingOf(d, s, reg)[0], act = o.acts.find((a) => a.l.forms)!, next = settle(doLater({ ...d, hp: { ...d.hp, temp: 7 } }, s, reg, o, { ...act.l, pick: 'mammoth' }))
    expect(comp(next).shape?.block.name).toBe('Mammoth'); expect(next.hp.temp).toBe(7); expect(next.effectRounds?.['spell:shapechange~mammoth']).toBe(600); expect(next.concentratingOn?.by).toBe('spell:shapechange~mammoth'); expect(ongoingOf(next, comp(next), reg)).toHaveLength(1)
  })
})
describe('Animal Shapes', () => { it('keeps the mind', () => { const c = own('animal_shapes'), s = comp(cast(c, 'wolf')); expect(s.stat('score.int')).toBe(comp(c).stat('score.int')); expect(s.stat('score.str')).toBe(14); expect(s.noSpells).toContain('Animal Shapes') }) })

describe('Magic Jar', () => {
  const start = own('magic_jar', { hp: { current: 31, temp: 4 } }), jar = cast(start), names = (c: Character) => ongoingOf(c, comp(c), reg)[0].acts.map((a) => a.l.name)
  it('holds the soul in the container until it possesses someone', () => {
    expect(comp(jar).stat('speed')).toBe(0); expect(comp(jar).economyBlocked.reaction).toBeTruthy(); expect(names(jar)).toEqual(['Possess', 'Return to Your Body'])
    const guard = settle(takeForm(jar, reg.spells.magic_jar, 'guard')), g = comp(guard), was = comp(start)
    expect([g.stat('hp'), g.stat('score.str'), g.stat('score.int'), g.stat('speed'), g.stat('ac')]).toEqual([11, 13, was.stat('score.int'), 30, 16]); expect(guard.hp).toEqual({ current: null, temp: 0 }); expect(g.economyBlocked.reaction).toBeUndefined(); expect(g.actions.length).toBe(was.actions.length); expect(names(guard)).toEqual(['Return to Container'])
    const o = ongoingOf(guard, g, reg)[0], back = settle(doLater({ ...guard, hp: { current: 2, temp: 0 } }, g, reg, o, o.acts[0].l)); expect(back.hp).toEqual(start.hp); expect(comp(back).stat('speed')).toBe(0)
    // the body dies, or the spell ends
    expect(settle({ ...guard, hp: { current: 0, temp: 0 } }).hp).toEqual(start.hp); expect(settle({ ...guard, activeEffects: guard.activeEffects!.filter((x) => !x.startsWith('caster:')) }).activeEffects).toEqual([])
  })
})
