import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { newCharacter } from '../src/state'

const r = buildRegistry()
const ch = (effects: object[], extra: object = {}) => ({ ...newCharacter(r.rules.abilities.map((a) => a.id)), level: 5, classId: 'fighter', customFeatures: [{ id: 'f', name: 'Feat', effects }], ...extra })
const c = (effects: object[], extra: object = {}) => compute(ch(effects, extra) as never, r)
const plain = c([])

describe('skills and checks', () => {
  it('all skills, and one ability\'s checks with its skills', () => {
    const k = c([{ add: { skills: 1, 'check.str': 2, check: 1 } }])
    expect(k.stat('skill.athletics')).toBe(plain.stat('skill.athletics') + 4)
    expect(k.stat('skill.stealth')).toBe(plain.stat('skill.stealth') + 2)
    expect(k.stat('check.str')).toBe(plain.stat('str') + 3)
    expect(k.stat('check.dex')).toBe(plain.stat('dex') + 1)
    expect(k.explain('skill.athletics').some((p) => p.label === 'Feat' && p.amount === 1)).toBe(true)
  })
  it('half proficiency, on named ones and on every check without it', () => {
    const prof = plain.stat('prof'), half = Math.floor(prof / 2)
    const named = c([{ halfProficiency: ['skill.arcana'] }])
    expect(named.stat('skill.arcana')).toBe(plain.stat('skill.arcana') + half)
    expect(named.profLevel('skill.arcana')).toBe('half')
    const jack = c([{ halfProficiency: ['*checks'] }])
    expect(jack.stat('skill.history')).toBe(plain.stat('skill.history') + half)
    expect(jack.stat('check.int')).toBe(plain.stat('int') + half)
    expect(jack.stat('initiative')).toBe(plain.stat('initiative') + half)
    expect(jack.stat('save.int')).toBe(plain.stat('save.int'))
  })
})

describe('armor and weapons', () => {
  const inv = (ids: string[]) => ({ inventory: ids.map((id, i) => ({ uid: `u${i}`, itemId: id, qty: 1, equipped: true })), baseScores: { str: 10, dex: 18, con: 10, int: 10, wis: 10, cha: 10 } })
  it('medium armor adds Dexterity up to its maximum, which can be raised', () => {
    const base = c([], inv(['scale_mail'])).stat('ac'), up = c([{ add: { maxDex: 1 } }], inv(['scale_mail'])).stat('ac')
    expect(base).toBe(16)
    expect(up).toBe(17)
  })
  it('weapon kinds and one weapon take bonuses, and give their roll keys', () => {
    const k = c([{ add: { 'attack.martial': 1, 'damage.finesse': 2, 'attack.rapier': 3 } }], inv(['rapier']))
    const p = c([], inv(['rapier'])), a = k.attacks.find((x) => x.name === 'Rapier')!, b = p.attacks.find((x) => x.name === 'Rapier')!
    expect(a.toHit).toBe(b.toHit! + 4)
    expect(a.keys).toContain('attack.rapier')
    expect(a.keys).toContain('attack.finesse')
  })
  it('knows a weapon in each hand', () => {
    expect(c([], inv(['shortsword', 'dagger'])).evalF('twoWeapons')).toBe(1)
    expect(c([], inv(['shortsword'])).evalF('twoWeapons')).toBe(0)
    const dw = c([{ add: { ac: 1 }, when: 'twoWeapons' }], inv(['shortsword', 'dagger'])).stat('ac')
    expect(dw).toBe(c([], inv(['shortsword', 'dagger'])).stat('ac') + 1)
  })
})

describe('the Armor Class breakdown', () => {
  it('names Dexterity and its limit, over the limit too', () => {
    const e = c([], { inventory: [{ uid: 'a', itemId: 'breastplate', qty: 1, equipped: true }], baseScores: { str: 10, dex: 18, con: 10, int: 10, wis: 10, cha: 10 } }).explain('ac')
    expect(e.map((p) => `${p.amount} ${p.label}`)).toEqual(['14 Breastplate', '2 Dexterity (up to 2)'])
  })
})
