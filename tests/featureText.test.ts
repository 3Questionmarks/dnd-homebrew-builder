import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { featureText, originOf, type TextPart } from '../src/engine/featureText'
import { buildRegistry } from '../src/engine/loader'
import type { Character, Feature } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry()
const sheet = (p: Partial<Character>) => {
  const comp = compute({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), ...p }, reg)
  const find = (n: string) => comp.features.find((f) => f.feature.name === n)!
  const say = (parts: TextPart[]) => parts.map((x) => (x.key ? comp.at(x.key) : comp).interp(x.text)).join('\n\n')
  return { comp, find, short: (n: string) => say(featureText(find(n), comp.features, reg).short), full: (n: string) => say(featureText(find(n), comp.features, reg).full) }
}
const own = (...customFeatures: Feature[]) => sheet({ customFeatures })

describe('what a feature says', () => {
  it('says how many times in words', () => {
    expect(sheet({ classId: 'fighter', level: 4 }).short('Second Wind')).toContain('You can use this feature 3 times.')
    expect(sheet({ classId: 'fighter', level: 2 }).short('Action Surge')).toContain('You can use this feature once before')
    expect(sheet({ classId: 'fighter', level: 4 }).comp.interp('{2 || 0|two|# times}')).toBe('once')
  })
  it('is short on the sheet, and whole in the side panel', () => {
    const s = sheet({ classId: 'fighter', level: 1 })
    expect(s.short('Second Wind')).toMatch(/^As a Bonus Action, regain 1d10 \+ 1 Hit Points\./)
    expect(s.short('Second Wind')).not.toMatch(/stamina|certain Fighter levels/)
    expect(s.full('Second Wind')).toMatch(/limited well of physical and mental stamina/)
  })
  it('changes with what improves it', () => {
    const s = (level: number) => sheet({ classId: 'fighter', level }).short('Second Wind')
    expect(s(1)).not.toMatch(/ability check|Opportunity/)
    expect(s(2)).toMatch(/add 1d10 to an ability check/)
    expect(s(4)).not.toMatch(/Opportunity/)
    expect(s(5)).toMatch(/regain 1d10 \+ 5 Hit Points, and you can move up to 15 feet without provoking Opportunity Attacks/)
    expect(s(5)).toMatch(/3 times[^]*add 1d10 to an ability check/)
    expect(sheet({ classId: 'fighter', level: 5 }).full('Second Wind')).toMatch(/stamina[^]*Tactical Mind\.[^]*Tactical Shift\. Whenever you activate/)
  })
  it('lets homebrew improve a feature: adding, replacing, by id, and several at once', () => {
    const base: Feature = { id: 'zap', name: 'Zap', short: 'Zap one.', description: 'Long zap.' }
    expect(own(base, { name: 'More', improves: 'zap', short: 'Zap two.' }).short('Zap')).toBe('Zap one.\n\nZap two.')
    expect(own(base, { name: 'More', description: 'Whole.', improves: { feature: 'ZAP', short: 'New.', description: 'All new.' } }).short('Zap')).toBe('New.')
    expect(own(base, { name: 'More', improves: { feature: 'Zap', description: 'All new.', adds: 'x' } }).full('Zap')).toBe('All new.')
    const two = own(base, { name: 'B', level: 9, improves: { feature: 'Zap', short: 'Nine.' } }, { name: 'A', level: 3, improves: { feature: 'Zap', short: 'Three.', adds: 'And three.' } })
    expect(two.short('Zap')).toBe('Nine.\n\nAnd three.')
  })
  it('says where it is from', () => {
    const s = sheet({ classId: 'fighter', level: 5, speciesId: 'dwarf', backgroundId: 'criminal' })
    expect(originOf(s.find('Second Wind'))).toBe('1st-level Fighter feature')
    expect(originOf(s.find('Action Surge'))).toBe('2nd-level Fighter feature')
    expect(originOf(s.find('Stonecunning'))).toBe('Dwarf trait')
    expect(s.comp.features.map(originOf)).toContain('Alert feat')
  })
})

it('every improvement in the content names a feature there is', () => {
  const all = [...Object.values(reg.classes), ...Object.values(reg.subclasses), ...Object.values(reg.species), ...Object.values(reg.feats)].flatMap((x) => x.features)
  const improves = all.flatMap((f) => [f.improves ?? []].flat())
  expect(improves.length).toBeGreaterThan(4)
  for (const x of improves) expect(all.map((f) => f.name)).toContain(typeof x === 'string' ? x : x.feature)
})
it('every long feature in the books has a short text', () => {
  const all = [...Object.values(reg.classes), ...Object.values(reg.subclasses), ...Object.values(reg.species), ...Object.values(reg.feats).map((f) => ({ features: [f as Feature] }))].flatMap((x) => x.features)
  expect(all.filter((f) => (f.description?.length ?? 0) > 220 && !f.short && f.name !== 'Proficiencies').map((f) => f.name)).toEqual([])
})
