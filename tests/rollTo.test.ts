import { expect, it } from 'vitest'
import type { Campaign } from '../src/online/campaigns'
import { audience, rollerOn, rollToOf } from '../src/online/rollTo'

const c = (p: object = {}) => ({ id: 'c', is_dm: false, roll_to: true, members: [{ character: 'v', folder: 'ann', name: 'Vex', mine: true }, { character: 'w', folder: 'ann', name: 'Wil', mine: true }, { character: 'b', folder: 'bob', name: 'Bix', mine: false }], ...p }) as unknown as Campaign

it('sends to those picked who are still in the campaign', () => {
  expect(audience(c(), 'all')).toEqual({}); expect(audience(c(), 'dm')).toEqual({ to: [] })
  expect(audience(c(), ['bob', 'left'])).toEqual({ to: ['bob'] }); expect(audience(c(), ['left'])).toEqual({ to: [] })
  expect(audience(c(), 'none')).toBeNull()
})
it("never sends a kept roll to a database that would show it to everyone", () => {
  expect(audience(c({ roll_to: undefined }), 'dm')).toBeNull(); expect(audience(c({ roll_to: undefined }), ['bob'])).toBeNull()
})
it("a player's rolls start with everyone, the DM's with nobody", () => {
  expect(rollToOf({}, { campaign: 'c', character: 'v' })).toBe('all'); expect(rollToOf({}, { campaign: 'c', character: null })).toBe('none')
  expect(rollToOf({ v: 'dm' }, { campaign: 'c', character: 'v' })).toBe('dm')
})
it('knows who is rolling', () => {
  expect(rollerOn(c(), 'v')).toEqual({ campaign: 'c', character: 'v' })
  expect(rollerOn(c(), undefined, 'w')?.character).toBe('w'); expect(rollerOn(c())?.character).toBe('v')
  expect(rollerOn(c({ is_dm: true }))?.character).toBeNull()
  expect(rollerOn(c({ view: { own: false } }))).toBeNull(); expect(rollerOn(undefined)).toBeNull()
})
