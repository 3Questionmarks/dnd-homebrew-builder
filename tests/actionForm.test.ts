import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { newCharacter } from '../src/state'
import { actionOf, featureOf } from '../src/engine/brew/actions'

const r = buildRegistry()
const ch = (effects: object[], extra: object = {}) => ({ ...newCharacter(r.rules.abilities.map((a) => a.id)), level: 5, classId: 'wizard',
  baseScores: { str: 10, dex: 16, con: 14, int: 18, wis: 10, cha: 10 }, customFeatures: [{ id: 'f', name: 'Gift', effects }], ...extra })
const atk = (a: object) => compute(ch([{ attack: { name: 'Blast', damage: '2d6', damageType: 'fire', ...a } }]) as never, r).attacks.find((x) => x.name === 'Blast')!

describe('actions that attack', () => {
  it('a spell type uses the spell attack bonus, without the modifier on its damage', () => {
    const comp = compute(ch([]) as never, r), a = atk({ kind: 'spell' })
    expect(a.toHit).toBe(comp.stat('spell.attack'))
    expect(a.damage).toBe('2d6')
  })
  it('a saving throw: its DC, what a failure gives, an area and a long range', () => {
    const comp = compute(ch([]) as never, r)
    const s = atk({ kind: 'spell', save: { ability: 'dex', half: true }, conditions: ['prone'], onSave: 'not pushed', area: { shape: 'cone', size: 15 } })
    expect(s.toHit).toBeNull()
    expect(s.notes).toBe(`DC ${comp.stat('spell.dc')} Dexterity saving throw, half damage on a success; 15-foot cone; on a failure: Prone; on a success: not pushed`)
    expect(atk({ save: { ability: 'con' }, ability: 'con' }).notes).toMatch(/^DC 13 Constitution/)
    expect(atk({ save: { ability: 'con', dc: '10 + prof' } }).notes).toMatch(/^DC 13 /)
    expect(atk({ range: '80 ft.', longRange: '320 ft.' }).range).toBe('80/320 ft.')
  })
  it('Martial Arts: the better of Strength and Dexterity', () => {
    expect(atk({ martialArts: true }).ability).toBe('dex')
  })
})

describe('an action of its own effect', () => {
  const reg = buildRegistry([{ name: 'hb.yaml', text: `kind: feat
name: Surge
category: general
features:
  - name: Surge
    action: bonus
    effect: { duration: 10, effects: [{ add: { ac: 5 } }] }
    effects: [{ resource: { name: Surge, max: prof, reset: long rest } }]
` }])
  it('is added to the effects, and switched on by using it', () => {
    const def = reg.rules.effects!.find((e) => e.id === 'own_feat_surge_surge')!
    expect(def).toMatchObject({ name: 'Surge', duration: 10, group: 'Features' })
    expect(reg.feats.surge.features[0].applies).toBe(def.id)
    const plain = compute(ch([]) as never, reg).stat('ac'), on = compute(ch([], { activeEffects: [def.id] }) as never, reg).stat('ac')
    expect(on).toBe(plain + 5)
  })
})

describe('the editor', () => {
  it('reads and writes the new parts back the same', () => {
    const ft = { name: 'Fury', action: 'bonus', effect: { duration: 10, effects: [{ add: { 'score.str': 2 } }] },
      effects: [{ resource: { name: 'Fury', max: 'prof', reset: 'long rest' } }, { rider: { name: 'Fury', when: 'hit', add: '1d12', to: 'damage', resource: 'Fury', oncePerTurn: true, weapons: ['melee'] } },
        { attack: { name: 'Fury', kind: 'spell', save: { ability: 'wis' }, conditions: ['frightened'], damage: '2d8', damageType: 'psychic' } }] }
    const back = featureOf(actionOf(ft as never))
    expect(back).toEqual(ft)
  })
  it('an old saving throw in the notes becomes a save', () => {
    const ft = { name: 'Breath', effects: [{ attack: { name: 'Breath', damageOnly: true, damage: '2d6', notes: 'DC {8 + prof + con} Dexterity saving throw, half damage on a success' } }] }
    const a = actionOf(ft as never)
    expect(a.attack!.def.save).toEqual({ ability: 'dex', dc: '8 + prof + con', half: true })
    expect(a.attack!.def.damageOnly).toBeUndefined()
  })
})

describe('an action offered in the attack menu', () => {
  it('is a rider that spends its own uses', () => {
    const comp = compute(ch([{ resource: { name: 'Fury', max: 3, reset: 'long rest' } }, { rider: { name: 'Fury', when: 'hit', add: '1d12', to: 'damage', resource: 'Fury', weapons: ['melee'] } }]) as never, r)
    expect(comp.riders.find((x) => x.name === 'Fury')).toMatchObject({ when: 'hit', add: '1d12', resource: 'Fury' })
    expect(comp.resources.find((x) => x.name === 'Fury')!.max).toBe(3)
  })
})

describe('dawn, damage types and conditions', () => {
  it('uses that come back at dawn', async () => {
    const { dawnUses } = await import('../src/engine/clock')
    const c = { ...ch([{ resource: { name: 'Glow', max: 2, reset: 'dawn' } }, { resource: { name: 'Rage', max: 2, reset: 'long rest' } }]), resourcesUsed: { Glow: 2, Rage: 1 } }
    expect(dawnUses(c as never, r).resourcesUsed).toEqual({ Rage: 1 })
  })
  it('dice the attack menu adds can have a damage type', () => {
    const comp = compute(ch([{ rider: { name: 'Sear', when: 'hit', add: '1d6', type: 'fire', to: 'damage' } }]) as never, r)
    expect(comp.riders.find((x) => x.name === 'Sear')!.add).toBe('1d6 fire')
    const ft = { name: 'Sear', effects: [{ rider: { name: 'Sear', when: 'hit', add: '1d6', type: 'fire', to: 'damage' } }] }
    expect(featureOf(actionOf(ft as never))).toEqual(ft)
  })
  it('an attack carries the conditions it gives', () => {
    const a = atk({ save: { ability: 'dex' }, conditions: ['prone'] })
    expect(a.conditions).toEqual(['condition:prone'])
    expect(a.save).toBe(true)
  })
})

describe('attack menu actions that take a Bonus Action', () => {
  it('keeps what using it takes on the rider, and what it spends', () => {
    const ft = { name: 'Thunder Strike', use: { resource: 'Level 1 Spell Slots' }, effects: [{ rider: { name: 'Thunder Strike', when: 'hit', add: '1d6', to: 'damage', resource: 'Level 1 Spell Slots', weapons: ['loading'], takes: 'bonus' } }] }
    const a = actionOf(ft as never)
    expect(a.action).toBe('bonus')
    expect(a.spends).toBe('Level 1 Spell Slots')
    expect(featureOf(a)).toEqual(ft)
  })
})

describe('adding to another action', () => {
  it('reads and writes what it adds to', () => {
    const ft = { name: 'Quick Step', trigger: { on: 'use', of: 'Second Wind' }, effect: { duration: 'turn' } }
    const a = actionOf(ft as never)
    expect(a.with).toBe('Second Wind')
    expect(featureOf(a)).toEqual(ft)
  })
})

describe('reactions offered when something happens', () => {
  it('reads and writes a trigger, and what it does to the damage', () => {
    const ft = { name: 'Brace', action: 'reaction', trigger: { on: 'damaged', types: ['slashing'], magic: 'nonmagical' },
      effects: [{ resource: { name: 'Brace', max: 'prof', reset: 'long rest' } }, { lessDamage: { name: 'Brace', halve: true, reaction: true, types: ['slashing'], magic: 'nonmagical', resource: 'Brace' } }] }
    const a = actionOf(ft as never)
    expect(a.trigger).toEqual({ on: 'damaged', types: ['slashing'], magic: 'nonmagical' })
    expect(a.less).toMatchObject({ halve: true })
    expect(featureOf(a)).toEqual(ft)
  })
  it('fits by kind, type and magic', async () => {
    const { fits } = await import('../src/engine/triggers')
    const t = { on: 'dealt', types: ['fire'], magic: 'magical' } as const
    expect(fits(t, { on: 'dealt', parts: [{ type: 'fire', magical: true }] })).toBe(true)
    expect(fits(t, { on: 'dealt', parts: [{ type: 'fire' }] })).toBe(false)
    expect(fits(t, { on: 'damaged', parts: [{ type: 'fire', magical: true }] })).toBe(false)
    expect(fits({ on: 'healed' }, { on: 'healed' })).toBe(true)
  })
  it('an attack\'s parts', async () => {
    const { attackParts } = await import('../src/engine/triggers')
    expect(attackParts('slashing + 1d6 fire', true)).toEqual([{ type: 'slashing', magical: true }, { type: 'fire', magical: true }])
  })
})
