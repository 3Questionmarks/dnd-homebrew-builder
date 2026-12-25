import { describe, expect, it } from 'vitest'
import { nowOf } from '../src/engine/clock'
import { compute } from '../src/engine/compute'
import { resolveItem } from '../src/engine/items'
import { goDays, planDays } from '../src/engine/downtime'
import { buildRegistry } from '../src/engine/loader'
import { catchUp, type PartyClock, type PartyStep, type RestAnswer } from '../src/engine/partyTime'
import { bookCraft, bookNeeds, bookTraining, carried, downtimeHours, dueCp, lacking, learn, needs, ownSpeed, restWorkHours, setProject, speedOf, timeLeft, useCarried, workOn, workWithin } from '../src/engine/projects'
import { dropMods, startRest, takeRest, type RestPlan } from '../src/engine/restPlan'
import { restHours } from '../src/engine/restProgress'
import type { Character, Project, Registry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const H = 3600, DAY = 24 * H, base = buildRegistry()
const reg = (options: Record<string, unknown> = {}): Registry => ({ ...base, campaign: { name: 'C', values: { options } as never, required: base.rules.options!.map((o) => `option.${o.id}`) } })
const R = reg()
const sword: Project = { id: 'p', name: 'Sword', kind: 'craft', hours: 40, done: 0 }
const char = (p: Partial<Character> = {}, project: Partial<Project> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), clock: { day: 2, sec: 36000 }, lastRestEnd: 2 * DAY + 8 * H, projects: [{ ...sword, ...project }], ...p })
const gives = (effect: object) => ({ customFeatures: [{ id: 'x', name: 'X', effects: [effect] } as never] })
const elf = gives({ set: { 'restHours.long': 4 } })
const done = (c: Character) => c.projects![0].done
const work = (hours: number) => [{ id: 'p', hours }]

describe('how fast it goes', () => {
  it('adds up everyone working on it, by the conditions', () => {
    const c = char(), at = (p: Partial<Project>, x = c) => speedOf(x, R, { ...sword, ...p })
    expect(at({})).toBe(1)
    expect(at({ helpers: [{ id: 'a', name: 'Artificer', speed: 2 }] })).toBe(3)
    expect(at({ helpers: [{ id: 'a', name: 'Artificer', speed: 2, away: true }], conditions: 'optimal' })).toBe(2)
    expect(at({ conditions: 'poor', speed: 3 })).toBe(1.5)
    expect(ownSpeed(char(gives({ set: { workSpeed: 2 } })), R)).toBe(2)
    expect(at({ conditions: 'optimal' })).toBe(2); expect(speedOf(c, reg({ workOptimalPct: 150 }), { ...sword, conditions: 'optimal' })).toBe(1.5)
    expect(timeLeft(c, R, { ...sword, done: 10, speed: 2 })).toBe(15)
  })
  it('stops when it is done, with nothing lost to rounding', () => {
    let c = char({}, { hours: 1, speed: 1 / 3 })
    for (let i = 0; i < 3; i++) c = workOn(c, work(1), R)
    expect(done(c)).toBe(1); expect(workOn(c, work(5), R)).toBe(c)
  })
})

describe('the hours there are for it', () => {
  it('are 8 a day, and those the character does not sleep', () => {
    expect(downtimeHours(char(), R, true)).toBe(8); expect(downtimeHours(char(), R, false)).toBe(16)
    expect(downtimeHours(char(elf), R, true)).toBe(12); expect(downtimeHours(char(), reg({ restHoursLong: 168 }), true)).toBe(8)
    expect(restWorkHours(char(elf), R, 'long', 8)).toEqual({ inside: 0, spare: 4 }); expect(restWorkHours(char(), reg({ workInRest: 2 }), 'long', 8)).toEqual({ inside: 2, spare: 0 })
  })
  it('go by one after the other', () => {
    const w = [{ id: 'a', hours: 2 }, { id: 'b', hours: 2 }]
    expect(workWithin(w, 4, 0, 5)).toEqual([{ id: 'a', hours: 1 }]); expect(workWithin(w, 4, 5, 8)).toEqual([{ id: 'a', hours: 1 }, { id: 'b', hours: 2 }])
  })
})

it('downtime works on it each day, the same at once as day by day', () => {
  const from = planDays(char(), 'd', 7, { rest: true, food: 'none', work: work(8) }, R)
  expect(done(goDays(from, 'd', 3, R))).toBe(24); expect(done(goDays(from, 'd', 7, R))).toBe(40)
  let c = from; for (let i = 0; i < 7; i++) c = goDays(c, 'd', 1, R)
  expect(c).toEqual(goDays(from, 'd', 7, R))
  // the next downtime doesn't start with it
  expect(from.downtime).toEqual({ rest: true, food: 'none' })
})

describe('during a rest', () => {
  const plan = (p: Partial<RestPlan> = {}): RestPlan => ({ kind: 'long', hours: 8, hp: 5, back: 0, spent: 0, exh: 0, res: [], mods: [], effects: [], temps: null, partial: false, counts: true, maxHp: 30, ...p })
  const hurt = { hp: { current: 10, temp: 0 } }
  it('taken alone, the work comes after the sleep', () => {
    const c = takeRest(char({ ...hurt, ...elf }), plan({ hours: 4, work: work(4), after: 4 }), R)
    expect(done(c)).toBe(4); expect(nowOf(c)).toBe(2 * DAY + 18 * H); expect(c.lastRestEnd).toBe(2 * DAY + 14 * H); expect(c.hp.current).toBe(15)
  })
  it('hour by hour, it is the last hours', () => {
    const c = startRest(char(hurt), plan({ work: work(2) }), R), go = (x: Character, h: number) => restHours(x, h, dropMods, {}, R)
    expect(done(go(c, 6))).toBe(0); expect(done(go(c, 7))).toBe(1); expect(done(go(go(c, 7), 1))).toBe(2)
  })
  const party = (stretches: { to: number; stopped?: boolean }[] | null, answer: RestAnswer): PartyClock => {
    let from = 0; const T = 2 * DAY + 36000
    const steps = (stretches ?? [{ to: 8 }]).map((s, i): PartyStep => { const f = from; from = s.to; return { n: i + 1, kind: 'rest', seconds: (s.to - f) * H, clock: T + s.to * H, rest: { kind: 'long', hours: 8, ...(stretches ? { part: { id: 'r', from: f, to: s.to, extra: 0, stopped: !!s.stopped } } : {}) }, ...(i ? {} : { answer }) } })
    return { id: 'k', step: steps.length, clock: T + from * H, start: { year: 1, month: 0, day: 1 }, steps }
  }
  const go = (t: PartyClock, p: Partial<Character> = {}) => catchUp(char({ ...hurt, partyTime: { in: 'k:1', step: 0 }, ...p }), 'k:1', t, 0, R)
  const awake: RestAnswer = { as: 'yes', plan: plan({ awake: true, hp: 0, work: work(8) }) }, trance: RestAnswer = { as: 'yes', plan: plan({ hours: 4, work: work(4) }) }
  it('someone who stays up works all of it, and has not rested', () => {
    for (const s of [null, [{ to: 8 }], [{ to: 1 }, { to: 8 }]]) {
      const c = go(party(s, awake))
      expect(done(c)).toBe(8); expect(c.hp.current).toBe(10); expect(c.lastRestEnd).toBe(2 * DAY + 8 * H); expect(nowOf(c)).toBe(2 * DAY + 18 * H); expect(c.restWork).toBeUndefined(); expect(c.restProgress).toBeUndefined()
    }
    expect(done(go(party([{ to: 3, stopped: true }], awake)))).toBe(3); expect(go(party([{ to: 3, stopped: true }], awake)).restWork).toBeUndefined()
  })
  it('someone who needs less sleep works once rested', () => {
    for (const s of [null, [{ to: 8 }], [{ to: 5 }, { to: 8 }]]) { const c = go(party(s, trance), elf); expect(done(c)).toBe(4); expect(c.hp.current).toBe(15); expect(c.restWork).toBeUndefined() }
    expect(done(go(party([{ to: 5 }], trance), elf))).toBe(1)
  })
})

describe('what it costs', () => {
  it('is the total, with the materials in it', () => {
    const p: Project = { ...sword, cost: 1000, materials: [{ id: 'a', name: 'Steel', qty: 2, cost: 200, have: 1 }, { id: 'b', name: 'Moon fruit', qty: 1, special: true }] }
    expect(dueCp(p)).toBe(800); expect(dueCp({ ...p, paid: 600 })).toBe(200); expect(dueCp({ ...p, cost: undefined })).toBe(200); expect(needs(p)).toEqual(['Steel', 'Moon fruit'])
  })
  it('can take materials the character carries', () => {
    const c = char({ inventory: [{ uid: 't', itemId: 'torch', qty: 5 }] }, { materials: [{ id: 'm', name: 'torch', qty: 3, have: 1 }] }), x = useCarried(c, 'p', 'm', R)
    expect(carried(c, R, c.projects![0].materials![0])).toHaveLength(1)
    expect(x.inventory[0].qty).toBe(3); expect(x.projects![0].materials![0].have).toBe(3); expect(useCarried(x, 'p', 'm', R)).toBe(x)
    expect(setProject(c, 'no', (p) => ({ ...p, done: 9 })).projects).toEqual(c.projects)
  })
  it('follows D&D 2024 for items in the list', () => {
    const it = (id: string, variant?: string) => resolveItem(base, id, { variant })!
    expect(bookCraft(it('plate_armor') ?? it('plate'))).toEqual({ days: 150, cp: 75000 })
    expect(bookCraft(it('potion_of_healing', 'potion_of_healing'))).toEqual({ days: 1, cp: 2500 })
    expect(bookCraft({ id: 's', name: 'Spell Scroll (Level 4)', type: 'scroll', rarity: 'rare', value: 2000 })).toEqual({ days: 10, cp: 100000 })
    expect(bookCraft({ id: 'w', name: 'W', type: 'wondrous', rarity: 'uncommon', value: 400 })).toEqual({ days: 10, cp: 20000 })
    expect(bookCraft({ id: 'w', name: 'W', type: 'potion', rarity: 'uncommon', value: 200 })).toEqual({ days: 5, cp: 10000 })
    expect(bookCraft({ id: 'w', name: 'W', type: 'gear' })).toBeUndefined()
  })
})

describe('what it takes', () => {
  const smith: Partial<Project> = { requires: [['tool.smiths_tools']] }, knows = (...keys: string[]) => ({ customProfs: keys.map((key) => ({ key, name: key })) }), tools = { inventory: [{ uid: 't', itemId: 'smiths_tools', qty: 1 }] }
  it('is proficiency, and the tools or a place that has them', () => {
    const at = (c: Partial<Character>, p: Partial<Project> = {}, r = R) => { const x = char(c, { ...smith, ...p }); return [lacking(x, r, x.projects![0]), done(workOn(x, work(4), r))] }
    expect(at(tools)).toEqual([{ profs: ["Smith's Tools"], tools: [] }, 0])
    expect(at(knows('tool.smiths_tools'))).toEqual([{ profs: [], tools: ["Smith's Tools"] }, 0])
    expect(at({ ...tools, ...knows('tool.smiths_tools') })[1]).toBe(4); expect(at(knows('tool.smiths_tools'), { tools: true })[1]).toBe(4)
    expect(at(knows('tool.smiths_tools'), { conditions: 'optimal' })[1]).toBe(8)
    expect(at({}, {}, reg({ workNeeds: false }))[1]).toBe(4)
    // one out of each group, and all the groups
    expect(at(knows('skill.nature'), { requires: [['skill.arcana', 'skill.nature']] })[1]).toBe(4)
    expect(at(knows('skill.arcana'), { requires: [['skill.arcana'], ['tool.smiths_tools']] })[1]).toBe(0)
  })
  it('counts only helpers who have it too', () => {
    const c = char({ ...tools, ...knows('tool.smiths_tools') }), h = { id: 'a', name: 'A', speed: 2 }
    expect(speedOf(c, R, { ...sword, ...smith, helpers: [h] })).toBe(1); expect(speedOf(c, R, { ...sword, ...smith, helpers: [{ ...h, skilled: true }] })).toBe(3)
  })
  it('follows D&D 2024 for items in the list', () => {
    const of = (id: string, cfg = {}) => bookNeeds(resolveItem(base, id, cfg)!, base), m = (x: object) => bookNeeds({ id: 'x', name: 'X', type: 'wondrous', rarity: 'rare', ...x }, base)
    expect(of('longsword')).toEqual([['tool.smiths_tools']]); expect(of('whip')).toEqual([['tool.leatherworkers_tools']]); expect(of('longbow')).toEqual([['tool.woodcarvers_tools']])
    expect(of('club')).toEqual([['tool.carpenters_tools', 'tool.woodcarvers_tools']]); expect(of('potion_of_healing', { variant: 'potion_of_healing' })).toEqual([['tool.herbalism_kit']])
    expect(m({ name: 'Spell Scroll (Level 1)', type: 'scroll' })).toEqual([['skill.arcana', 'tool.calligraphers_supplies']])
    expect(m({})).toEqual([['skill.arcana'], ['tool.tinkers_tools']]); expect(m({ type: 'ring', attunement: 'Requires Attunement by a Druid' })).toEqual([['skill.nature'], ['tool.jewelers_tools']])
    expect(m({ attunement: 'Requires Attunement by a Druid or Warlock' })[0]).toEqual(['skill.arcana']); expect(m({ type: 'weapon', baseId: 'longsword' })).toEqual([['skill.arcana'], ['tool.smiths_tools']])
  })
})

describe('training', () => {
  it('takes 30 days in D&D 2024, or weeks fewer for Intelligence in Xanathar\'s Guide', () => {
    expect(bookTraining('skill.stealth', char(), R)).toEqual([{ from: 'D&D 2024', days: 30, cp: 0 }])
    expect(bookTraining('language.elvish', char(gives({ set: { 'score.int': 16 } })), R)[1].days).toBe(35)
  })
  it('goes at the usual speed, without helpers', () => {
    const c = char(gives({ set: { workSpeed: 2 } })), t: Project = { ...sword, kind: 'train', helpers: [{ id: 'a', name: 'A', speed: 1 }] }
    expect(speedOf(c, R, t)).toBe(1); expect(speedOf(c, R, { ...t, conditions: 'optimal' })).toBe(2)
  })
  it('gives the proficiency', () => {
    for (const key of ['skill.stealth', 'tool.smiths_tools', 'language.elvish']) {
      const c = learn(char({ profOverride: { [key]: 'none' } }), R, { key, name: 'N' })
      expect(compute(c, R).profLevel(key)).toBe('prof'); expect(learn(c, R, { key, name: 'N' })).toBe(c)
    }
  })
})
