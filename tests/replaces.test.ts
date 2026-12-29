import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { offered } from '../src/engine/sources'
import type { Character } from '../src/engine/types'
import { newCharacter } from '../src/state'

const feat = (id: string, more = '') => `- kind: feat\n  name: ${id}\n  id: ${id}\n  category: origin\n${more}  features: [{ name: ${id}, effects: [{ add: { hp: 1 } }] }]\n`
const reg = (text: string) => buildRegistry([{ name: 'hb.yaml', text }])
const make = (r: ReturnType<typeof reg>, more: Partial<Character> = {}): Character => ({ ...newCharacter(r.rules.abilities.map((a) => a.id)), level: 1, classId: 'fighter', backgroundId: 'acolyte', ...more })
const bgFeat = (r: ReturnType<typeof reg>, c: Character) => compute(c, r).choices.find((x) => x.key.startsWith('bg:') && x.choice.from === 'feats')!

describe('homebrew that replaces, or is offered with, the original', () => {
  it('a replacement is offered where the original was, and hides it from lists', () => {
    const r = reg(feat('pious', '  replaces: magic_initiate_cleric\n'))
    expect(r.errors).toEqual([])
    expect(r.feats.magic_initiate_cleric).toMatchObject({ switchedOff: true, replacedBy: ['pious'] })
    expect(bgFeat(r, make(r)).selected).toEqual(['pious'])
    expect(offered(r.feats).map((f) => f.id)).not.toContain('magic_initiate_cleric')
  })
  it('several replacements are a choice among them, without the original', () => {
    const r = reg(feat('pious', '  replaces: magic_initiate_cleric\n') + feat('devout', '  replaces: magic_initiate_cleric\n'))
    const ch = bgFeat(r, make(r))
    expect(ch.options.map((o) => o.id).sort()).toEqual(['devout', 'pious'])
    expect(ch.selected).toEqual([])
  })
  it('one alongside it is a choice with the original', () => {
    const r = reg(feat('pious', '  alongside: magic_initiate_cleric\n'))
    expect(r.feats.magic_initiate_cleric.switchedOff).toBeFalsy()
    expect(bgFeat(r, make(r)).options.map((o) => o.id).sort()).toEqual(['magic_initiate_cleric', 'pious'])
  })
  it('a character who chose the original keeps it', () => {
    const r = reg(feat('pious', '  alongside: tough\n') + feat('hardy', '  replaces: tough\n'))
    const c = make(r, { backgroundId: undefined, customFeatures: [{ name: 'Pick', choices: [{ id: 'f', name: 'Feat', from: 'feats', filter: ['tough'] }] }] })
    const key = compute(c, r).choices.find((x) => x.key.endsWith('/f'))!.key
    expect(compute(c, r).choices.find((x) => x.key === key)!.options.map((o) => o.id).sort()).toEqual(['hardy', 'pious'])
    const had = compute({ ...c, choices: { [key]: ['tough'] } }, r)
    expect(had.choices.find((x) => x.key === key)!.options.map((o) => o.id)).toContain('tough')
    expect(had.features.some((f) => f.source === 'Feat: Tough')).toBe(true)
  })
  it('switched off, it replaces nothing; and it must name something', () => {
    const r = buildRegistry([{ name: 'hb.yaml', text: feat('pious', '  replaces: tough\n') }], ['feat:pious'])
    expect([r.feats.pious.switchedOff, r.feats.tough.switchedOff, r.feats.tough.replacedBy]).toEqual([true, undefined, undefined])
    expect(reg(feat('pious', '  replaces: nothing_here\n')).errors[0].message).toMatch(/replaces: no feat with id "nothing_here"/)
  })
})

describe('in the feat editor', () => {
  it('keeps what it replaces or is offered with', async () => {
    const { featForm, featOf } = await import('../src/engine/brew/feat')
    const r = buildRegistry([])
    for (const k of ['replaces', 'alongside']) {
      const f = featForm({ name: 'Pious', category: 'origin', [k]: 'tough', features: [] }, r)
      expect([f.swap, f.of]).toEqual([k, 'tough'])
      expect(featOf(f)).toMatchObject({ [k]: 'tough' })
    }
    expect(featOf({ ...featForm({ name: 'Pious', replaces: 'tough', features: [] }, r), swap: '' })).not.toHaveProperty('replaces')
  })
})
