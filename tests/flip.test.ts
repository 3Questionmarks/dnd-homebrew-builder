import { expect, it } from 'vitest'
import { flipTo } from '../src/ui/Flip'

it('goes between a character and its campaign', () => {
  const by = { vex: 'c1', bix: 'c1', ilse: 'c2' }, at = (page: 'characters' | 'campaigns' | 'rules', ...parts: string[]) => ({ page, parts })
  expect(flipTo(at('characters', 'vex', 'sheet'), by)).toEqual({ page: 'campaigns', parts: ['c1'] })
  expect(flipTo(at('campaigns', 'c1', 'inventory'), by, 'bix')).toEqual({ page: 'characters', parts: ['bix'] })
  expect(flipTo(at('campaigns', 'c1'), by, 'gone')).toEqual({ page: 'characters', parts: ['vex'] })
  for (const r of [at('characters'), at('characters', 'loner'), at('campaigns'), at('campaigns', 'c3'), at('rules')]) expect(flipTo(r, by)).toBeNull()
})
