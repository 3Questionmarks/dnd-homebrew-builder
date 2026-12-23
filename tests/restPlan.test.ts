import { describe, expect, it } from 'vitest'
import { nowOf, passTime } from '../src/engine/clock'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { foodNeed, ownRestHours, shortRestFood } from '../src/engine/needs'
import { catchUp, clockFor, restToAnswer, restWith, type PartyClock, type PartyStep, type RestAnswer } from '../src/engine/partyTime'
import { dropMods, restResult, startRest, takeRest, type RestPlan } from '../src/engine/restPlan'
import { restHours } from '../src/engine/restProgress'
import { durLeft, durOf } from '../src/engine/timed'
import type { Character, Registry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const KEY = 'k1:5', H = 3600, base = buildRegistry()
const reg = (options: Record<string, unknown> = {}): Registry => ({ ...base, campaign: { name: 'C', values: { options } as never, required: base.rules.options!.map((o) => `option.${o.id}`), time: { id: 'k1', start: { year: 1492, month: 2, day: 5 } } } as never })
const R = reg()
const char = (p: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), level: 8, hp: { current: 10, temp: 0 }, hitDiceUsed: 3, clock: { day: 2, sec: 36000 }, lastRestEnd: 2 * 86400 + 8 * H, partyTime: { in: KEY, step: 0 }, ...p })
const plan = (p: Partial<RestPlan> = {}): RestPlan => ({ kind: 'long', hours: 8, hp: 20, back: 3, spent: 0, exh: 0, res: [], mods: [], effects: [], temps: null, partial: false, counts: true, maxHp: 30, ...p })
/** An hour-by-hour rest that went by in these stretches, answered like this. */
const clock = (stretches: { to: number; extra?: number; stopped?: boolean }[], answer?: RestAnswer, hours = 8, own = false): PartyClock => {
  let from = 0, at = 2 * 86400 + 36000
  const steps = stretches.map((s, i): PartyStep => {
    const seconds = (s.to - from) * H, x: PartyStep = { n: i + 1, kind: 'rest', seconds, clock: at += seconds, who: ['me'], rest: { kind: 'long', hours: hours + (s.extra ?? 0), part: { id: 'r', from, to: s.to, extra: s.extra ?? 0, stopped: !!s.stopped } }, ...(i || !answer ? {} : { answers: { me: answer } }) }
    from = s.to; return x
  })
  return clockFor({ id: 'k1', step: steps.length, clock: at, start: { year: 1492, month: 2, day: 5 }, steps, own }, 'me', null)
}
const go = (c: Character, t: PartyClock, r = R) => catchUp(c, KEY, t, 0, r)
const yes = (p?: Partial<RestPlan>): RestAnswer => ({ as: 'yes', plan: plan(p) })

describe('what a character needs', () => {
  it('an elf finishes a Long Rest in 4 hours, and other rests as usual', () => {
    const elf = char({ speciesId: 'elf' })
    expect([ownRestHours(elf, R, 'long'), ownRestHours(elf, R, 'short'), ownRestHours(char(), R, 'long'), ownRestHours(elf, R, 'long', 3)]).toEqual([4, 1, 8, 3])
  })
  it('homebrew can take the need for food away, and a day without any then does nothing', () => {
    const on = reg({ foodRule: true, shortRestFood: true }), fed = char({ customFeatures: [{ id: 'x', name: 'Needs nothing', effects: [{ set: { foodNeed: 0 } }] } as never] })
    expect([foodNeed(char(), on), foodNeed(fed, on), shortRestFood(char(), on).need, shortRestFood(fed, on).need, shortRestFood(char(), R).need]).toEqual([10, 0, 2, 0, 0])
    expect(passTime(char(), 24 * H, on).daysNoFood).toBe(1); expect(passTime(fed, 24 * H, on).daysNoFood).toBeUndefined()
    expect(compute(fed, on).stat('foodNeed')).toBe(0)
  })
  it("a Short Rest's food is part of the day's unless the rules say otherwise", () => {
    const c = char(), p = plan({ kind: 'short', hours: 1, back: 0, food: { eat: {}, value: 2 } })
    const a = takeRest(c, p, reg({ foodRule: true, shortRestFood: true })), b = takeRest(c, p, reg({ foodRule: true, shortRestFood: true, shortRestFoodCounts: false }))
    expect([a.foodBank, a.foodSinceRest, b.foodBank, b.foodSinceRest]).toEqual([2, 2, undefined, undefined])
  })
})

describe('a rest taken together', () => {
  it('happens to a sheet by itself once its player has answered', () => {
    const t = clock([{ to: 8 }], yes()), c = go(char(), t)
    expect([c.hp.current, c.hitDiceUsed, c.restProgress, nowOf(c), c.lastRestEnd]).toEqual([null, undefined, undefined, t.clock, t.clock])
    expect(restResult(char(), c, R)).toContain('Hit Point Dice left: 5 → 8')
  })
  it('gives nothing to someone who declined, though the time passes', () => {
    const t = clock([{ to: 8 }], { as: 'no' }), c = go(char({ activeEffects: ['hasted'], effectRounds: { hasted: 9000 } }), t)
    expect([c.hp.current, c.hitDiceUsed, c.effectRounds?.hasted, nowOf(c), c.lastRestEnd]).toEqual([10, 3, 9000 - 4800, t.clock, char().lastRestEnd])
  })
  it('waits for someone who was away, and then the later hours follow', () => {
    const t = clock([{ to: 1 }, { to: 8 }]), w = go(char(), t), s = restToAnswer(w, t, R)!
    expect([s.n, nowOf(w)]).toEqual([1, nowOf(char())])
    const c = go(restWith(w, s, plan(), R), t)
    expect([c.hitDiceUsed, nowOf(c), c.restProgress]).toEqual([undefined, t.clock, undefined])
  })
  it('gives back a share of it hour by hour, and what was given stays when it is broken off', () => {
    const half = go(char(), clock([{ to: 4 }], yes({ back: 0 }))), stopped = go(char(), clock([{ to: 4 }, { to: 4, stopped: true }], yes({ back: 0 })))
    expect(half.restProgress).toMatchObject({ hours: 4, total: 8, party: 'r' }); expect(half.hp.current).toBe(20)
    expect([stopped.hp.current, stopped.restProgress, stopped.lastRestEnd]).toEqual([half.hp.current, undefined, char().lastRestEnd])
  })
  it('takes an hour longer when interrupted', () => {
    const t = clock([{ to: 1 }, { to: 8, extra: 1 }], yes()), c = go(char(), t)
    expect(c.restProgress).toMatchObject({ hours: 8, total: 9 })
    expect(go(char(), clock([{ to: 1 }, { to: 9, extra: 1 }], yes())).restProgress).toBeUndefined()
  })
  it('is finished after 4 hours for an elf, who keeps it if it is broken off later', () => {
    const t = clock([{ to: 5 }, { to: 5, stopped: true }], yes({ hours: 4 })), c = go(char({ speciesId: 'elf' }), t), start = nowOf(char())
    expect([c.hp.current, c.hitDiceUsed, c.lastRestEnd, nowOf(c)]).toEqual([null, undefined, start + 4 * H, start + 5 * H])
  })
  it('finishes when it is not whole hours', () => {
    expect(go(char(), clock([{ to: 4 }, { to: 7.5 }], yes({ hours: 7.5 }), 7.5)).restProgress).toBeUndefined()
  })
  it("moves each character's own clock with party time off", () => {
    const c = go(char({ clock: { day: 9, sec: 0 } }), clock([{ to: 8 }], yes(), 8, true))
    expect([nowOf(c), c.partyTime?.step, c.hitDiceUsed]).toEqual([9 * 86400 + 8 * H, 1, undefined])
  })
})

describe('effects lasting days', () => {
  it('a Long Rest takes its 8 hours off, not a day, in a campaign or outside one, at once or hour by hour', () => {
    const c = char({ abilityAdjust: { others: { str: [{ amount: 2, note: 'Elixir', dur: durOf(3, 'day') }] } } as never })
    const left = (x: Character) => durLeft(x.abilityAdjust!.others!.str[0].dur!)
    for (const r of [base, R]) {
      expect(left(takeRest(c, plan(), r))).toBe('2 days 16 hr left')
      expect(left(restHours(startRest(c, plan(), r), 8, dropMods))).toBe('2 days 16 hr left')
    }
  })
})
