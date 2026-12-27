// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { newCharacter } from '../src/state'
import { damageTip, hitTip, rollTip, statTip } from '../src/ui/calcTip'
import { installTitleTips } from '../src/ui/floatTips'
import { K } from '../src/ui/rolls'

const reg = buildRegistry()
const comp = (activeEffects: string[] = []) => compute({
  ...newCharacter(reg.rules.abilities.map((a) => a.id)), level: 5, classId: 'fighter', activeEffects, baseScores: { str: 16, dex: 14, con: 14, int: 8, wis: 12, cha: 10 },
  inventory: [{ uid: 'c', itemId: 'longsword', qty: 1, equipped: true }],
}, reg)
installTitleTips()
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { document.body.replaceChildren(); vi.useRealTimers() })
/** What a tip says about the roll as it's hovered. */
const stats = (tip: object) => {
  const el = document.body.appendChild(document.createElement('button'))
  el.setAttribute('data-calc', (tip as { 'data-calc': string })['data-calc'])
  el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  vi.advanceTimersByTime(300)
  const said = ['.calc-how', '.tip-stats'].map((s) => document.querySelector(`.ttip ${s}`)?.textContent ?? '')
  document.body.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))
  return said
}

it('gives the average, SD and range of a roll, with everything added to it', () => {
  const c = comp(), a = c.attacks.find((x) => x.name === 'Longsword')!
  expect(a.toHit).toBe(6)
  expect(stats(hitTip(c, a))).toEqual(['', 'Average 16.5SD 5.77Range 7–26'])
  const b = comp(['blessed'])
  expect(stats(hitTip(b, b.attacks.find((x) => x.name === 'Longsword')!))).toEqual(['', 'Average 19SD 5.87Range 8–30'])
})

it('counts Advantage, from the toggle or an effect', () => {
  const c = comp(), a = c.attacks.find((x) => x.name === 'Longsword')!
  expect(stats(hitTip(c, a, { mode: 'advantage' }))).toEqual(['With Advantage', 'Average 19.83SD 4.71Range 7–26'])
  const r = comp(['raging'])
  expect(stats(rollTip(r, 'Strength save', r.stat('save.str'), r.explain('save.str'), K.save('str')))[0]).toBe('With Advantage')
  expect(stats(hitTip(c, a, { mode: 'advantage', dis: ['x'] }))[0]).toBe('')
  // a cursed weapon's own Disadvantage
  expect(stats(hitTip(c, { ...a, dis: ['Curse'] }))[0]).toBe('With Disadvantage')
})

it('gives those of damage, and of a critical hit where a formula says it', () => {
  const a = comp().attacks.find((x) => x.name === 'Longsword')!
  expect(stats(damageTip(a))).toEqual(['', 'Average 7.5SD 2.29Range 4–11'])
  expect(stats(damageTip(a, true))[1]).toContain('Range 4–13')
  expect(stats(damageTip(a, false, '2d8+3'))).toEqual(['Critical hit: 2d8+3', 'Average 12SD 3.24Range 5–19'])
  expect(stats(damageTip(a, false, null))).toEqual(['', ''])
})

it('says nothing about numbers that are not rolled', () => expect(stats(statTip(comp(), 'ac', 'Armor Class'))).toEqual(['', '']))
