import { describe, expect, it } from 'vitest'
import { nowOf } from '../src/engine/clock'
import { buildRegistry } from '../src/engine/loader'
import { catchUp, clockFor, type PartyClock, type PartyStep } from '../src/engine/partyTime'
import { durOf } from '../src/engine/timed'
import { followFight, usedBetween, type FightTurn } from '../src/engine/turns'
import type { Character, Registry } from '../src/engine/types'
import { newCharacter } from '../src/state'
import { creatures } from '../src/ui/Fight'

const KEY = 'clock1:5', base = buildRegistry(), DODGE = base.rules.effects!.find((e) => e.untilTurn)!.id
const timed: Registry = { ...base, campaign: { name: 'C', values: {} as never, required: ['calendar'], time: { id: 'clock1', start: { year: 1492, month: 2, day: 5 } } } }
const char = (p: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), hp: { current: 10, temp: 0 }, clock: { day: 2, sec: 36000 }, lastRestEnd: 2 * 86400 + 30000, partyTime: { in: KEY, step: 0 }, ...p })
const haste = (n: number) => ({ activeEffects: ['hasted'], effectRounds: { hasted: n } })
const at = (round: number, started: boolean): FightTurn => ({ id: 'f', round, started })
/** Rounds of party time (r), rounds undone (b) and minutes that passed (m). Character a is in the fight. */
const steps = (text: string): PartyClock => {
  let now = 2 * 86400 + 36000
  const list = [...text].map((k, i): PartyStep => { now += k === 'r' ? 6 : k === 'b' ? -6 : 60; return { n: i + 1, kind: k === 'b' ? 'set' : 'pass', seconds: k === 'r' ? 6 : k === 'b' ? 0 : 60, clock: now, rest: null, ...(k === 'm' ? {} : { fight: k === 'b' ? { back: true } : { in: ['a'] } }) } })
  return { id: 'clock1', step: list.length, clock: now, start: { year: 1492, month: 2, day: 5 }, steps: list }
}
const go = (c: Character, text: string, f: FightTurn | null, who = 'a') => followFight(catchUp(c, KEY, clockFor(steps(text), who, null), 0, timed), f, timed)
const left = (c: Character) => c.effectRounds?.hasted

describe('rounds with party time on', () => {
  it('count at the start of your own turn, once', () => {
    let c = go(char(haste(20)), '', at(1, false))
    expect(c).toMatchObject({ turnBased: true, fight: { id: 'f', round: 0 } })
    c = go(c, '', at(1, true)); expect(left(c)).toBe(20)
    c = { ...c, turnUsed: { action: 1 } }
    c = go(c, 'r', at(2, false)); expect([left(c), c.turnUsed?.action, nowOf(c)]).toEqual([20, 1, steps('r').clock])
    c = go(c, 'r', at(2, true)); expect([left(c), c.turnUsed]).toEqual([19, {}]); expect(c.partyTime).toEqual({ in: KEY, step: 1 })
    expect(go(c, 'r', at(2, true))).toBe(c)
  })
  it('count as the round moves on for those who aren’t in the fight', () => expect(left(go(char(haste(20)), 'rr', null, 'b'))).toBe(18))
  it('come to the same for someone who was away', () => {
    const c = go(go(char(haste(20)), '', at(1, true)), 'rrr', at(4, true))
    expect([left(c), c.fight?.round, nowOf(c)]).toEqual([17, 4, steps('rrr').clock])
    const over = go(go(char(haste(20)), '', at(1, true)), 'rrr', null)
    expect(left(over)).toBe(17); expect(over.fight).toBeUndefined(); expect(over.turnBased).toBeUndefined(); expect(over.partyTime?.ahead).toBeUndefined()
    expect(left(go(go(char(haste(20)), '', at(1, true)), 'rrm', null))).toBe(8)
  })
  it('end what lasts until your next turn when it starts, not when the round moves on', () => {
    let c = go(char(), '', at(1, true)); c = { ...c, activeEffects: [DODGE] }
    c = go(c, 'r', at(2, false)); expect(c.activeEffects).toEqual([DODGE])
    expect(go(c, 'r', at(2, true)).activeEffects).toEqual([])
  })
})

describe('undoing the turn before', () => {
  it('puts back what the start of this one did, and keeps what was used since', () => {
    const mod = { others: { ac: [{ amount: 2, note: 'Shield', dur: durOf(3, 'round') }] } }
    let c = go(char({ ...haste(1), statAdjust: mod }), '', at(1, true)); c = { ...c, turnUsed: { action: 1 }, activeEffects: [...c.activeEffects!, DODGE] }
    const was = go(c, 'r', at(2, false)), began = go(c, 'r', at(2, true))
    expect(began.activeEffects).toEqual([]); expect(began.statAdjust!.others!.ac[0].dur!.left).toBe(2)
    const back = go({ ...began, hp: { current: 4, temp: 0 }, turnUsed: { bonus: 1 } }, 'r', at(2, false))
    expect(new Set(back.activeEffects)).toEqual(new Set(['hasted', DODGE])); expect(left(back)).toBe(1); expect(back.statAdjust).toEqual(was.statAdjust)
    expect(back.turnUsed).toEqual({ action: 1, bonus: 1 }); expect(back.hp.current).toBe(4); expect(back.partyTime).toEqual(was.partyTime)
    expect(go(back, 'r', at(2, true)).activeEffects).toEqual([])
  })
  it('back into the round before, then on again, counts each round once', () => {
    for (const started of [true, false]) {
      let c = go(char(haste(20)), '', at(1, true)); c = go(c, 'r', at(2, started)); c = go(c, 'rb', at(1, true))
      expect([left(c), nowOf(c), c.partyTime?.ahead]).toEqual([20, steps('rb').clock, undefined])
      expect(left(go(c, 'rbr', at(2, true)))).toBe(19)
    }
    const b = go(char(haste(20)), 'rb', null, 'b'); expect(left(b)).toBe(19); expect(left(go(b, 'rbr', null, 'b'))).toBe(19); expect(left(go(b, 'rbrr', null, 'b'))).toBe(18)
    // two rounds back
    let c = go(char(haste(20)), '', at(1, true)); c = go(c, 'r', at(2, true)); c = go(c, 'rr', at(3, true)); c = go(c, 'rrbb', at(1, true)); c = go(c, 'rrbbrr', at(3, true)); expect(left(c)).toBe(18)
  })
})

it('with party time off, each keeps its own clock', () => {
  const go = (c: Character, f: FightTurn | null) => followFight(c, f, base)
  const start = char(haste(20)), one = go(start, at(1, false)), two = go(go(one, at(1, true)), at(2, true))
  expect([left(two), nowOf(two)]).toEqual([19, nowOf(start) + 6])
  const back = go(two, at(2, false)); expect([left(back), nowOf(back)]).toEqual([20, nowOf(start)]); expect(left(go(back, at(2, true)))).toBe(19)
  expect(left(go(go(two, at(5, true)), null))).toBe(16)
})

it('knows when something was used', () => {
  const a = char({ inventory: [{ uid: 'p', itemId: 'potion-of-healing', qty: 2 }] as never })
  for (const p of [{ turnUsed: { action: 1 } }, { resourcesUsed: { rage: 1 } }, { hitDiceUsed: 1 }, { inventory: [] }] as Partial<Character>[]) { expect(usedBetween(a, { ...a, ...p })).toBe(true); expect(usedBetween({ ...a, ...p }, a)).toBe(false) }
  expect(usedBetween(a, { ...a, hp: { current: 1, temp: 0 }, conditions: ['prone'] })).toBe(false)
})

it('numbers several of a kind after those already there', () => {
  const v = { name: ' Goblin ', count: '2', init: '', hp: '7', ac: '', hidden: false }, names = (count: string, had: string[]) => creatures({ ...v, count }, had, () => 9).map((x) => x.name)
  expect(creatures(v, [], () => 9)).toEqual([1, 2].map((n) => ({ name: `Goblin ${n}`, init: 9, hp: 7, ac: null, hidden: false })))
  expect(names('1', [])).toEqual(['Goblin']); expect(names('1', ['Goblin'])).toEqual(['Goblin 2']); expect(names('2', ['Goblin 1', 'Goblin 2', 'Goblin King'])).toEqual(['Goblin 3', 'Goblin 4'])
})
