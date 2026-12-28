import { expect, it } from 'vitest'
import { effectChoices, withAmount } from '../src/engine/effectList'
import { effectDef } from '../src/engine/effects'
import { buildRegistry } from '../src/engine/loader'

const reg = buildRegistry(), all = effectChoices(reg), group = (g: string) => all.filter((c) => c.group === g).map((c) => c.id)

it('sorts every effect into its section, spells with their level', () => {
  expect(group('Features')).toEqual(expect.arrayContaining(['inspired', 'raging', 'reckless', 'stonecunning', 'surging', 'tacticalShift']))
  expect(group('General')).toEqual(expect.arrayContaining(['dashing', 'dodging', 'hidden', 'concentrating']))
  expect(group('Automatic')).toEqual(expect.arrayContaining(['bloodied', 'dead']))
  expect(all.filter((c) => ['blessed', 'hasted', 'lethargic'].includes(c.id)).map((c) => [c.group, c.level])).toEqual([['Spells', 1], ['Spells', 3], ['Spells', 3]])
  expect(group('Spells').length).toBeGreaterThan(55)
  expect(new Set(all.map((c) => c.id)).size).toBe(all.length)
})

it('names each the way the sheet does once it is on, but a spell by its own name', () => {
  // a spell's effect from the rules has its own name (Blessed), and is listed by the spell's
  for (const c of all) if (!c.picks && c.spell?.gives !== c.id) expect(effectDef(reg, withAmount(c, 3))?.name, c.id).toBe(c.name)
  for (const c of all) for (const p of c.picks ?? []) expect(effectDef(reg, p.id)?.name, p.id).toBe(`${c.name} (${p.name})`)
  expect(all.filter((c) => ['blessed', 'hasted'].includes(c.id)).map((c) => c.name)).toEqual(['Bless', 'Haste'])
  expect(all.find((c) => c.name === 'Protection from Energy')?.picks?.find((p) => p.name === 'Fire')?.id).toBe('spell:protection_from_energy~fire')
  expect(withAmount(all.find((c) => c.name === 'Heroism')!, 4)).toBe('spell:heroism@1+4')
})
