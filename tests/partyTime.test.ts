import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { nowOf, putClock } from '../src/engine/clock'
import { catchUp, clockFor, isLate, restsIn, restToAnswer, sitOut, spendOn, stepDone, type PartyClock, type PartyStep } from '../src/engine/partyTime'
import { patchSettings, settingsOf, withoutCampaign } from '../src/engine/settings'
import type { Character, Registry } from '../src/engine/types'
import { merge } from '../src/online/merge'
import { newCharacter } from '../src/state'
import { newTurn } from '../src/engine/turns'

const KEY = 'clock1:5', DAY = 86400, base = buildRegistry(), START = { year: 1492, month: 2, day: 5 }
const reg = (options: Record<string, unknown> = {}): Registry => ({ ...base, campaign: { name: 'C', values: { options } as never, required: base.rules.options!.map((o) => (o.id === 'exhaustionRule' ? 'exhaustion' : `option.${o.id}`)).concat('calendar'), time: { id: 'clock1', start: START } } })
const R = reg()
const char = (p: Partial<Character> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), hp: { current: 10, temp: 0 }, clock: { day: 2, sec: 36000 }, lastRestEnd: 2 * DAY + 30000, partyTime: { in: KEY, step: 0 }, ...p })
/** A clock at day 3, 10:00 that then took these steps. */
const clock = (...list: (Pick<PartyStep, 'kind' | 'seconds'> & { rest?: PartyStep['rest'] })[]): PartyClock => {
  let at = 2 * DAY + 36000
  const steps = list.map((s, i): PartyStep => { at = s.kind === 'set' ? s.seconds : at + s.seconds; return { n: i + 1, kind: s.kind, seconds: s.kind === 'set' ? 0 : s.seconds, clock: at, rest: s.rest ?? null } })
  return { id: 'clock1', step: steps.length, clock: at, start: START, steps }
}
const pass = (seconds: number) => ({ kind: 'pass' as const, seconds })
const rest = (kind: 'short' | 'long', hours: number, stopped?: number) => ({ kind: 'rest' as const, seconds: (stopped ?? hours) * 3600, rest: { kind, hours, ...(stopped ? { stopped } : {}) } })
const go = (c: Character, t: PartyClock, saved: number | null = 0, r = R, until?: number) => catchUp(c, KEY, t, saved, r, until)
const haste = (n: number) => ({ activeEffects: ['hasted'], effectRounds: { hasted: n } })

describe('split groups', () => {
  const gap = (hours: number, ...after: Parameters<typeof clock>) => { const t = clock(pass(hours * 3600), ...after); t.steps[0].gap = true; return t }
  it('goes through only its own steps, on its group\'s clock', () => {
    const t = clock(pass(60), pass(600)); t.steps[1].who = ['x']; t.groups = [{ id: 'g', name: 'G', clock: t.clock, asking: false }]
    const main = { ...t, clock: t.steps[0].clock }
    const x = go(char(haste(200)), clockFor(main, 'x', 'g')), y = go(char(haste(200)), clockFor(main, 'y', null))
    expect([x.effectRounds?.hasted, nowOf(x)]).toEqual([90, t.clock]); expect([y.effectRounds?.hasted, nowOf(y)]).toEqual([190, main.clock])
    expect(isLate(y, clockFor(main, 'y', null))).toBe(false)
    expect(clockFor(clock(pass(60)), 'x', null).steps).toHaveLength(1)
  })
  it('time to catch up on waits only when it is long enough to rest in', () => {
    const t = gap(0.5), c = go(char(haste(1000)), t)
    expect(nowOf(c)).toBe(t.clock); expect(c.effectRounds?.hasted).toBe(700)
    const long = gap(10, pass(60)), w = go(char(haste(9000)), long), s = restToAnswer(w, long, R)!
    expect(w.partyTime).toEqual({ in: KEY, step: 0, rest: 1 }); expect(s.rest).toBeNull()
    expect(restsIn(w, s, R).map((r) => r.kind)).toEqual(['short', 'long']); expect(restsIn(w, { ...s, seconds: 7200 }, R).map((r) => r.kind)).toEqual(['short'])
    const out = go(sitOut(w, s, R), long)
    expect(out.effectRounds?.hasted).toBe(9000 - 6000 - 10); expect(nowOf(out)).toBe(long.clock); expect(out.lastRestEnd).toBe(char().lastRestEnd)
  })
  it('a rest in that time comes at its end, and is then answered like any other', () => {
    const t = gap(10, pass(60)), w = go(char(haste(9000)), t), s = restToAnswer(w, t, R)!, r = restsIn(w, s, R).find((x) => x.kind === 'long')!
    const c = spendOn(w, s, r, R), rest = restToAnswer(c, t, R)!
    expect(c.effectRounds?.hasted).toBe(9000 - (10 - r.hours) * 600); expect(rest).toMatchObject({ n: 1, seconds: r.hours * 3600, rest: { kind: 'long' } })
    expect(go(c, t)).toBe(c)
    const done = go(sitOut(c, rest, R), t)
    expect(done.effectRounds?.hasted).toBe(9000 - 6000 - 10); expect(nowOf(done)).toBe(t.clock); expect(done.partyTime).toEqual({ in: KEY, step: 2 })
  })
})

describe('catching up with party time', () => {
  it('counts each step once, however often it runs', () => {
    const t = clock(pass(60), pass(600)), c = go(char(haste(200)), t)
    expect(c.effectRounds?.hasted).toBe(90); expect(nowOf(c)).toBe(t.clock); expect(c.partyTime).toEqual({ in: KEY, step: 2 })
    expect(go(c, t)).toBe(c)
    expect(go(char({ ...haste(200), partyTime: { in: KEY, step: 1 } }), t, 1).effectRounds?.hasted).toBe(100)
  })
  it('comes to the same thing in one go or as it happens', () => {
    const all = clock(pass(60), pass(DAY * 2 + 60), pass(7200)), start = char({ ...haste(20000), downtime: { rest: true }, hp: { current: 1, temp: 0 } })
    const live = go(go(go(start, { ...all, steps: all.steps.slice(0, 1) }), { ...all, steps: all.steps.slice(0, 2) }), all)
    expect(go(start, all)).toEqual(live)
    expect(live.hp.current).toBeNull()
  })
  it('does not count turns twice when the fight is counted on the clock', () => {
    let c = char(haste(20))
    for (let i = 0; i < 4; i++) c = newTurn(c, R)
    expect(nowOf(c)).toBe(nowOf(char())); expect(c.effectRounds?.hasted).toBe(16); expect(c.partyTime?.ahead).toBe(24)
    const minute = go(c, clock(pass(60)))
    expect(minute.effectRounds?.hasted).toBe(10); expect(minute.partyTime?.ahead).toBeUndefined()
    const round = go(c, clock(pass(6)))
    expect(round.effectRounds?.hasted).toBe(16); expect(round.partyTime?.ahead).toBe(18)
    expect(go(c, clock(pass(6), pass(6), pass(6), pass(6), pass(6))).effectRounds?.hasted).toBe(15)
  })
  it('outside party time a turn still moves the clock', () => expect(nowOf(newTurn(char(), base))).toBe(nowOf(char()) + 6))
  it('stops at a rest until it is answered, then goes on', () => {
    const t = clock(pass(60), rest('long', 8), pass(3600)), c = go(char(haste(5000)), t)
    expect(c.partyTime?.step).toBe(1); expect(c.effectRounds?.hasted).toBe(4990)
    const s = restToAnswer(c, t, R)!
    expect(s.n).toBe(2)
    expect(go(c, t)).toBe(c); expect(c.partyTime).toEqual({ in: KEY, step: 1, rest: 2 })
    const out = sitOut(c, s, R)
    expect(out.effectRounds?.hasted).toBe(190); expect(out.hp.current).toBe(10); expect(out.lastRestEnd).toBe(char().lastRestEnd)
    expect(restToAnswer(out, t, R)).toBeUndefined()
    const done = go(out, t); expect(done.activeEffects).toEqual([]); expect(nowOf(done)).toBe(t.clock)
    expect(nowOf(go(stepDone(c, s), t))).toBe(t.clock)
  })
  it('a rest is new time after the turns before it', () => {
    const t = clock(rest('short', 1)), c = newTurn(char(haste(700)), R)
    expect(sitOut(c, restToAnswer(c, t, R)!, R)).toMatchObject({ effectRounds: { hasted: 99 }, partyTime: { in: KEY, step: 1 } })
  })
  it('turns taken before a rest is answered are not counted again after it', () => {
    const t = clock(rest('short', 1), pass(60))
    let c = go(newTurn(char(haste(700)), R), t)
    for (let i = 0; i < 4; i++) c = newTurn(c, R)
    expect(c.partyTime).toEqual({ in: KEY, step: 0, rest: 1, ahead: 24 }); expect(c.effectRounds?.hasted).toBe(695)
    // the hour is 600 rounds, and 4 of the minute's 10 have been counted
    const out = go(sitOut(c, restToAnswer(c, t, R)!, R), t)
    expect(out.effectRounds?.hasted).toBe(89); expect(out.partyTime).toEqual({ in: KEY, step: 2 })
  })
  it('a rest that was broken off just passes, unless rests give back by the hour', () => {
    const t = clock(rest('long', 8, 3)), c = go(char({ ...haste(2000), hp: { current: 1, temp: 0 } }), t)
    expect(c.partyTime?.step).toBe(1); expect(c.effectRounds?.hasted).toBe(200); expect(c.hp.current).toBe(1)
    const hourly = reg({ restHourly: true })
    expect(go(char(), t, 0, hourly).partyTime?.step).toBe(0); expect(restToAnswer(char(), t, hourly)?.rest).toEqual({ kind: 'long', hours: 8, stopped: 3 })
    expect(restToAnswer(char(), clock(rest('short', 2, 1)), hourly)).toBeUndefined()
  })
  it('putting the clock right lets no time pass', () => {
    const c = go(char(haste(10)), clock({ kind: 'set', seconds: 5 * DAY }))
    expect(c.effectRounds?.hasted).toBe(10); expect(c.clock).toEqual({ day: 5, sec: 0 }); expect(c.pendingSaves).toBeUndefined()
    // the time since the last rest stays as it was, both ways
    for (const at of [5 * DAY, DAY]) { const x = go(char({ daysNoRest: 1 }), clock({ kind: 'set', seconds: at })); expect(nowOf(x) - x.lastRestEnd!).toBe(6000); expect(x.daysNoRest).toBe(1) }
    expect(putClock({ ...char(), lastRestEnd: undefined, clock: undefined }, 22 * 3600).lastRestEnd).toBeUndefined()
  })
  it('applies the food and rest rules for days missed', () => {
    const c = go(char(), clock(pass(3 * DAY)), 0, reg({ foodRule: true, noRestExhaustion: 'xanathar' }))
    expect(c.daysNoFood).toBe(3); expect(c.pendingSaves!.length).toBeGreaterThan(3)
  })
  it('stops where a later cast has to go on first', () => {
    const t = clock(pass(60), pass(60), pass(60)), c = go(char(haste(100)), t, 0, R, 2)
    expect(c.partyTime?.step).toBe(2); expect(go(c, t).effectRounds?.hasted).toBe(70)
  })
  it('an old copy waits to be brought up to date', () => {
    const t = clock(pass(60), pass(60)), c = char()
    expect(go(c, { ...t, steps: t.steps.slice(1) }, 1)).toBe(c)
    const other = char({ partyTime: undefined }); expect(go(other, t, 1)).toBe(other)
  })
})

describe('joining party time', () => {
  it('moves the character to the party\'s date without time passing for it', () => {
    const c = char({ ...haste(10), clock: { day: 40, sec: 3600 }, lastRestEnd: 40 * DAY, partyTime: undefined, quests: [{ id: 'q', name: '', objectives: [], status: 'active', deadline: 43 * DAY + 3600 }] }), t = clock(pass(60))
    const j = go(c, t, null)
    expect(nowOf(j)).toBe(t.clock); expect(j.partyTime).toEqual({ in: KEY, step: 1 }); expect(j.effectRounds?.hasted).toBe(10)
    expect(j.quests![0].deadline! - nowOf(j)).toBe(3 * DAY); expect(nowOf(j) - j.lastRestEnd!).toBe(3600)
    expect(go(j, t, null)).toBe(j)
  })
  it('starts again for a new clock', () => expect(go(char({ partyTime: { in: 'old:1', step: 9 } }), clock(pass(60)), null).partyTime).toEqual({ in: KEY, step: 1 }))
})

describe("the campaign's calendar", () => {
  it('is used while party time is on, and never saved into the character', () => {
    const own = char({ ownRules: true, settings: { startDate: { year: 7, month: 1, day: 1 } } as never })
    const st = settingsOf(own, R)
    expect(st.startDate).toEqual(START)
    expect(withoutCampaign(own, st, R).startDate).toEqual({ year: 7, month: 1, day: 1 })
    expect(patchSettings(own, R, { xp: 5 }).settings?.startDate).toEqual({ year: 7, month: 1, day: 1 })
    expect(settingsOf(own, { ...R, campaign: { ...R.campaign!, time: undefined } }).startDate).toEqual({ year: 7, month: 1, day: 1 })
  })
})

it('two devices that caught up the same way have nothing to settle', () => {
  const t = clock(pass(60), pass(DAY)), c = char({ ...haste(20), downtime: { rest: true } }), a = go(c, t), b = go(c, t)
  expect(merge(c, { ...a, notes: 'x' }, b)).toMatchObject({ conflicts: [], value: { notes: 'x', partyTime: { step: 2 } } })
})
