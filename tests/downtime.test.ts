import { describe, expect, it } from 'vitest'
import { coinsFor } from '../src/engine/coins'
import { endDays, goDays, lastPage, lastsFor, liveDays, NO_PLAN, noteDay, planDays } from '../src/engine/downtime'
import { buildRegistry } from '../src/engine/loader'
import { clockOf, nowOf } from '../src/engine/clock'
import { catchUp, restToAnswer, restsIn, spendOn, downtimeWith, type PartyClock, type PartyStep, type RestAnswer } from '../src/engine/partyTime'
import type { Character, DowntimePlan, Registry } from '../src/engine/types'
import { merge } from '../src/online/merge'
import { newCharacter } from '../src/state'

const DAY = 86400, base = buildRegistry()
const reg = (options: Record<string, unknown> = {}): Registry => ({ ...base, campaign: { name: 'C', values: { options } as never, required: base.rules.options!.map((o) => `option.${o.id}`) } })
const FOOD = reg({ foodRule: true, noFoodExhaustion: 'flat', noRestExhaustion: 'flat' })
const START = 2 * DAY + 36000
const char = (p: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), currency: { gp: 1 }, hp: { current: 1, temp: 0 }, clock: { day: 2, sec: 36000 }, lastRestEnd: START - 7200, ...p })
const rations = (qty: number) => ({ inventory: [{ uid: 'r', itemId: 'rations', qty }] }) as Partial<Character>
const plan = (food: DowntimePlan['food'], more: Partial<DowntimePlan> = {}): DowntimePlan => ({ rest: true, food, ...more })
const solo = (p: DowntimePlan, days = 5, c = char()) => planDays(c, 'd', days, p, FOOD)

describe('a day of downtime', () => {
  it('gives back a night\'s rest that ends in the morning', () => {
    const c = goDays(solo(plan('provided')), 'd', 1, FOOD)
    expect(c.hp.current).toBeNull(); expect(clockOf(c)).toEqual({ day: 3, sec: 36000 }); expect(nowOf(c) - c.lastRestEnd!).toBe(2 * 3600)
  })
  it('without resting or eating counts against you', () => {
    const c = goDays(solo(plan('none', { rest: false })), 'd', 2, FOOD)
    expect(c.hp.current).toBe(1); expect(c.daysNoFood).toBe(2); expect(c.exhaustion).toBeGreaterThan(0)
  })
  it('gives the same one day at a time as all at once', () => {
    const start = solo(plan('supplies'), 5, char({ ...rations(3), activeEffects: ['hasted'], effectRounds: { hasted: 20000 } }))
    let a = start; for (let i = 0; i < 5; i++) a = goDays(a, 'd', 1, FOOD)
    expect(goDays(start, 'd', 5, FOOD)).toEqual(a)
  })
  it('makes one Long Rest out of several nights where it takes that long', () => {
    const long = reg({ restHoursLong: 72 }), c = planDays(char(), 'd', 5, plan('none'), long)
    expect(goDays(c, 'd', 2, long).hp.current).toBe(1); expect(goDays(c, 'd', 3, long).hp.current).toBeNull()
  })
})

describe('food', () => {
  it('is bought a day at a time while the money lasts', () => {
    expect(lastsFor(char(), plan('buy'), FOOD, 5)).toBe(2); expect(lastsFor(char(), plan('buy'), FOOD, 2)).toBeUndefined()
    const c = goDays(solo(plan('buy')), 'd', 3, FOOD)
    expect(Object.values(c.currency).reduce((a, b) => a + b, 0)).toBe(0); expect(c.daysNoFood).toBe(1)
  })
  it('comes out of the supplies, or the party\'s for as many days as there was', () => {
    expect(lastsFor(char(rations(3)), plan('supplies'), FOOD, 5)).toBe(3)
    expect(goDays(solo(plan('supplies'), 5, char(rations(3))), 'd', 2, FOOD).inventory[0].qty).toBe(1)
    expect(liveDays(char(), 2, plan('party', { value: 10, fed: 2 }), FOOD).daysNoFood).toBeUndefined()
    expect(liveDays(char(), 2, plan('party', { value: 10, fed: 1 }), FOOD).daysNoFood).toBe(1)
  })
  it('isn\'t asked for without the food rule', () => { expect(lastsFor(char({ currency: {} }), plan('buy'), reg(), 5)).toBeUndefined(); expect(goDays(planDays(char(), 'd', 3, plan('buy'), reg()), 'd', 3, reg()).currency).toEqual({ gp: 1 }) })
  it('is paid for with coins that cover it', () => {
    expect(coinsFor({ gp: 5, sp: 3 }, 130)).toEqual({ gp: 1, sp: 3 }); expect(coinsFor({ gp: 5 }, 130)).toEqual({ gp: 2 }); expect(coinsFor({ gp: 1 }, 130)).toBeNull()
  })
})

describe('the log', () => {
  it('has a page for each day so far, and keeps them until they\'re dealt with', () => {
    let c = solo(plan('none'), 3); expect(lastPage(c.downtimes![0])).toBe(1)
    c = goDays(noteDay(c, 'd', 1, 'Read'), 'd', 1, FOOD); expect(lastPage(c.downtimes![0])).toBe(2)
    c = goDays(c, 'd', 9, FOOD); expect(c.downtimes![0]).toMatchObject({ done: 3, over: true, notes: { 1: 'Read' } }); expect(lastPage(c.downtimes![0])).toBe(3)
    expect(goDays(c, 'd', 1, FOOD)).toBe(c)
  })
  it('is gone when it\'s called off with nothing written', () => {
    expect(endDays(solo(plan('none')), 'd').downtimes).toBeUndefined()
    expect(endDays(noteDay(solo(plan('none')), 'd', 1, 'x'), 'd').downtimes![0].over).toBe(true)
  })
  it('keeps notes written while the days went by on another computer', () => {
    const was = solo(plan('none')), here = noteDay(was, 'd', 1, 'Read'), there = goDays(was, 'd', 1, FOOD), m = merge(was, here, there)
    expect(m.conflicts).toEqual([]); expect(m.value.downtimes![0]).toMatchObject({ done: 1, notes: { 1: 'Read' } })
  })
})

describe('with the party', () => {
  const KEY = 'clock1:5'
  const days = (...list: { to: number; answer?: RestAnswer; stopped?: boolean }[]): PartyClock => {
    let from = 0
    const steps = list.map((s, i): PartyStep => { const f = from; from = s.to; return { n: i + 1, kind: 'rest', seconds: (s.to - f) * DAY, clock: START + s.to * DAY, rest: { kind: 'downtime', hours: 120, part: { id: 'p', from: f * 24, to: s.to * 24, extra: 0, stopped: !!s.stopped } }, answer: s.answer } })
    return { id: 'clock1', step: steps.length, clock: START + from * DAY, start: { year: 1, month: 0, day: 1 }, steps }
  }
  const yes = (p: DowntimePlan): RestAnswer => ({ as: 'yes', plan: p }), here = (p: Partial<Character> = {}) => char({ partyTime: { in: KEY, step: 0 }, ...p })
  const go = (c: Character, t: PartyClock) => catchUp(c, KEY, t, 0, FOOD)
  it('goes along with what was picked for each stretch', () => {
    const c = go(here(), days({ to: 1, answer: yes(plan('provided')) }, { to: 3, answer: yes(plan('none')) }))
    expect(c.downtimes![0]).toMatchObject({ id: 'p', from: START, done: 3, total: 5, party: true }); expect(c.downtimes![0].over).toBeUndefined()
    expect(c.daysNoFood).toBe(2); expect(nowOf(c)).toBe(START + 3 * DAY)
    expect(go(c, days({ to: 1 }, { to: 3 }, { to: 3, stopped: true, answer: yes(plan('none')) })).downtimes![0]).toMatchObject({ over: true, done: 3 })
  })
  it('asks someone who was away once, for all of it', () => {
    const t = days({ to: 1 }, { to: 2 }, { to: 5 }), w = go(here(), t), s = restToAnswer(w, t, FOOD)!
    expect(w.partyTime!.step).toBe(0); expect(s.rest!.kind).toBe('downtime')
    const c = go(downtimeWith(w, s, plan('provided'), FOOD), t)
    expect(c.partyTime!.step).toBe(3); expect(c.downtimes![0]).toMatchObject({ done: 5, over: true }); expect(c.hp.current).toBeNull()
  })
  it('passes for someone who declined, without rest or food', () => {
    const c = go(here(), days({ to: 2, answer: { as: 'no' } }))
    expect(c.hp.current).toBe(1); expect(c.daysNoFood).toBe(2); expect(c.downtimes![0].plan).toEqual(NO_PLAN)
    // and isn't what the next one starts with
    expect(c.downtime).toBeUndefined()
  })
  it('can be how time to catch up on was spent', () => {
    const t: PartyClock = { ...days(), clock: START + 2.5 * DAY, step: 1, steps: [{ n: 1, kind: 'pass', gap: true, seconds: 2.5 * DAY, clock: START + 2.5 * DAY, rest: null }] }
    const w = go(here(), t), s = restToAnswer(w, t, FOOD)!, r = restsIn(w, s, FOOD).find((x) => x.kind === 'downtime')!
    expect(r.hours).toBe(48)
    const at = spendOn(w, s, r, FOOD), c = downtimeWith(at, restToAnswer(at, t, FOOD)!, plan('provided'), FOOD)
    expect(nowOf(c)).toBe(START + 2.5 * DAY); expect(c.downtimes![0]).toMatchObject({ total: 2, done: 2, over: true }); expect(c.partyTime!.step).toBe(1)
  })
})
