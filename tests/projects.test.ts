import { describe, expect, it } from 'vitest'
import { nowOf } from '../src/engine/clock'
import { optionRule } from '../src/engine/campaignRules'
import { compute, itemOf, weightOf } from '../src/engine/compute'
import { resolveItem } from '../src/engine/items'
import { ITEM_TIMES, itemOfKey, itemTimes, timeKey } from '../src/engine/craftTimes'
import { goDays, planDays } from '../src/engine/downtime'
import { buildRegistry } from '../src/engine/loader'
import { catchUp, type PartyClock, type PartyStep, type RestAnswer } from '../src/engine/partyTime'
import { bookCraft, bookNeeds, bookTraining, canTrainExpertise, canWork, craftPlan, downtimeHours, dueCp, helping, isDone, lacking, learn, linkMaterial, makeItem, needs, ownSpeed, projectsOf, reach, removeProject, restWorkHours, setProject, speedOf, supply, tidyProjects, timeLeft, unlinkMaterial, unused, workOn, workWithin } from '../src/engine/projects'
import { dropMods, startRest, takeRest, type RestPlan } from '../src/engine/restPlan'
import { restHours } from '../src/engine/restProgress'
import type { Character, Project, Registry } from '../src/engine/types'
import { newCharacter } from '../src/state'
import { knownProfs } from '../src/ui/tools'

const H = 3600, DAY = 24 * H, base = buildRegistry()
const reg = (options: Record<string, unknown> = {}): Registry => ({ ...base, campaign: { name: 'C', values: { options } as never, required: base.rules.options!.map((o) => optionRule(o.id)) } })
const R = reg()
const sword: Project = { id: 'p', name: 'Sword', kind: 'craft', hours: 40, done: 0 }
const char = (p: Partial<Character> = {}, project: Partial<Project> = {}): Character => ({ ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), clock: { day: 2, sec: 36000 }, lastRestEnd: 2 * DAY + 8 * H, projects: [{ ...sword, ...project }], ...p })
const gives = (effect: object) => ({ customFeatures: [{ id: 'x', name: 'X', effects: [effect] } as never] })
const elf = gives({ set: { 'restHours.long': 4 } })
const done = (c: Character) => projectsOf(c)[0].done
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
    // reading fits in the light activity of a Long Rest too
    expect(downtimeHours(char(), R, true)).toEqual({ all: 10, other: 8 }); expect(downtimeHours(char(), R, false)).toEqual({ all: 16, other: 16 })
    expect(downtimeHours(char(elf), R, true)).toEqual({ all: 12, other: 12 }); expect(downtimeHours(char(), reg({ restHoursLong: 168 }), true)).toEqual({ all: 8, other: 8 })
    expect(restWorkHours(char(elf), R, 'long', 8)).toEqual({ inside: 0, read: 0, spare: 4 }); expect(restWorkHours(char(), reg({ workInRest: 2 }), 'long', 8)).toEqual({ inside: 2, read: 2, spare: 0 })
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
    const at = (c: Partial<Character>, p: Partial<Project> = {}, r = R) => { const x = char(c, { ...smith, ...p }); return [lacking(x, r, projectsOf(x)[0]), done(workOn(x, work(4), r))] }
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
    expect(bookTraining(char(), R, 'skill.stealth')).toEqual({ hours: 240, cp: 0 })
    const clever = char(gives({ set: { 'score.int': 16 } })), x = (o = {}) => bookTraining(clever, reg({ trainRule: 'xanathar', ...o }), 'tool.smiths_tools')
    expect(x()).toEqual({ hours: 280, cp: 17500 }); expect(x({ trainInt: false, trainWeekCost: 10 })).toEqual({ hours: 400, cp: 10000 })
  })
  it('can take your own time and money for each kind, by Intelligence', () => {
    const own = (key: string, int = 10, o = {}) => bookTraining(char(gives({ set: { 'score.int': int } })), reg({ trainRule: 'custom', ...o }), key)
    expect(own('language.elvish')).toEqual({ hours: 500, cp: 30000 }); expect(own('weapon.longsword').hours).toBe(200); expect(own('weapon.martial').hours).toBe(600)
    expect(own('armor.heavy').hours).toBe(150); expect(own('skill.stealth').hours).toBe(400); expect(own('tool.smiths_tools', 10, { trainHoursTool: 80, trainGpTool: 5 })).toEqual({ hours: 80, cp: 500 })
    expect(own('language.elvish', 16).hours).toBe(350); expect(own('language.elvish', 16, { trainIntPct: 0 }).hours).toBe(500); expect(own('language.elvish', 30).hours).toBe(50)
    expect(own('language.elvish', 6).hours).toBe(500); expect(own('language.elvish', 6, { trainIntLow: true }).hours).toBe(600)
  })
  it('goes by how good the trainer is, where the rule is on', () => {
    const t = (trainerSkill: Project['trainerSkill'], o = {}): number[] => { const r = reg({ trainRule: 'custom', trainerSkill: true, ...o }); return [speedOf(char(), r, { ...sword, kind: 'train', trainerSkill }), bookTraining(char(), r, 'language.elvish', { trainerSkill }).cp] }
    expect(t(undefined)).toEqual([1, 30000]); expect(t('expert')).toEqual([1.25, 60000]); expect(t('novice')).toEqual([0.8, 15000]); expect(t('master', { trainerMasterTime: 50, trainerMasterCost: 100 })).toEqual([2, 30000])
    expect(t('master', { trainerSkill: false })).toEqual([1, 30000])
  })
  it('goes at the usual speed, without helpers', () => {
    const c = char(gives({ set: { workSpeed: 2 } })), t: Project = { ...sword, kind: 'train', helpers: [{ id: 'a', name: 'A', speed: 1 }] }
    expect(speedOf(c, R, t)).toBe(1); expect(speedOf(c, R, { ...t, conditions: 'optimal' })).toBe(2)
  })
  it('gives Expertise in what they are proficient in, by its own hours and cost', () => {
    const r = reg({ trainRule: 'custom', trainExpertise: true })
    expect([canTrainExpertise(char(), r), canTrainExpertise(char(), reg({ trainRule: 'custom' })), canTrainExpertise(char(), reg({ trainExpertise: true }))]).toEqual([true, false, false])
    expect(bookTraining(char(gives({ set: { 'score.int': 10 } })), r, 'expertise.skill.stealth')).toEqual({ hours: 800, cp: 50000 })
    for (const key of ['skill.stealth', 'tool.smiths_tools']) {
      const l = { key: `expertise.${key}`, name: 'N' }, p: Project = { ...sword, kind: 'train', learns: l }, no = char({ profOverride: { [key]: 'none' } }), yes = learn(no, r, { key, name: 'N' })
      expect(lacking(no, r, p).profs.length).toBe(1); expect(speedOf(no, r, p)).toBe(0); expect(learn(no, r, l)).toBe(no)
      expect(speedOf(yes, r, p)).toBe(1); const done = learn(yes, r, l)
      expect(compute(done, r).profLevel(key)).toBe('expertise'); expect(learn(done, r, l)).toBe(done)
    }
  })
  it('gives the proficiency', () => {
    for (const key of ['skill.stealth', 'tool.smiths_tools', 'language.elvish', 'weapon.longsword', 'armor.heavy']) {
      const c = learn(char({ profOverride: { [key]: 'none' } }), R, { key, name: 'N' })
      expect(compute(c, R).profLevel(key)).toBe('prof'); expect(learn(c, R, { key, name: 'N' })).toBe(c)
    }
  })
})

describe('rules for projects', () => {
  const crew = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `h${i}`, name: '', speed: 1 })), at = (o: object, p: Partial<Project>) => speedOf(char(), reg(o), { ...sword, ...p })
  it('limit helpers, and make each further one add less', () => {
    expect(at({}, { helpers: crew(2) })).toBe(2); expect(at({ helperLimit: null }, { helpers: crew(2) })).toBe(3); expect(at({ helperLimit: 0 }, { helpers: crew(2) })).toBe(1)
    const fade = { helperLimit: null, helperFade: true }
    expect(at(fade, { helpers: crew(1) })).toBe(2); expect(at(fade, { helpers: crew(2) })).toBeCloseTo(2.8); expect(at(fade, { helpers: crew(3) })).toBeCloseTo(3.44); expect(at(fade, { helpers: crew(2), fullHelp: true })).toBe(3)
    // one who's away doesn't take a place
    expect(helping(char(), R, { ...sword, helpers: [{ ...crew(1)[0], away: true }, { id: 'b', name: '', speed: 2 }] })).toEqual([{ id: 'b', adds: 2 }])
  })
  it('hold the work up without the materials or the money', () => {
    const steel = { materials: [{ id: 'a', name: 'Steel', qty: 2, cost: 100, have: 1 }], cost: 200 }, go = (p: Partial<Project>, o = {}) => done(workOn(char({}, p), work(30), reg(o)))
    expect(go(steel)).toBe(20); expect(go({ ...steel, noMaterials: true })).toBe(30); expect(go(steel, { materialRule: 'off' })).toBe(30); expect(go(steel, { materialRule: 'all' })).toBe(0)
    expect(go({ cost: 400, paid: 100 })).toBe(10); expect(go({ ...steel, materials: [{ ...steel.materials[0], have: 2 }] })).toBe(30)
    const c = workOn(char({}, steel), work(30), R)
    expect(canWork(c, R, projectsOf(c)[0])).toBe(false); expect(projectsOf(c)[0].spent).toBe(20); expect(reach(c, R, { ...sword, materials: [{ id: 'f', name: 'Fruit', qty: 1, special: true }] })).toBe(0)
  })
  it('let some of the work be done before a special material is found', () => {
    const fruit = { id: 'f', name: 'Fruit', qty: 1, special: true as const, without: 60 }, at = (m: object, o = {}, p = {}) => reach(char(), reg(o), { ...sword, materials: [{ ...fruit, ...m }], ...p })
    expect(at({})).toBe(24); expect(at({ have: 1 })).toBe(40); expect(at({ without: 100 })).toBe(40); expect(at({ special: undefined })).toBe(0); expect(at({ qty: 2, have: 1 })).toBe(32)
    expect(at({}, { materialRule: 'all' })).toBe(24); expect(at({}, {}, { cost: 100, paid: 50 })).toBe(20)
    expect(done(workOn(char({}, { materials: [fruit] }), work(30), R))).toBe(24)
    // it isn't used up until the work gets to it
    const f = { ...fruit, have: 1 }
    expect(unused({ ...sword, done: 24 }, f)).toBe(1); expect(unused({ ...sword, done: 25 }, f)).toBe(0)
  })
  it('change times, costs and proficiencies', () => {
    const it = (x: object) => ({ id: 'x', name: 'X', type: 'gear', ...x })
    expect(bookCraft(it({ cost: '100 gp' }), 1, { craftPerDay: 50, craftCostPct: 10 })).toEqual({ days: 2, cp: 1000 })
    expect(bookCraft(it({ type: 'ring', rarity: 'rare', value: 4000 }), 1, { magicDaysRare: 7 })!.days).toBe(7)
    expect(bookCraft(it({ name: 'Spell Scroll (Level 9)', type: 'scroll', rarity: 'legendary', value: 1 }), 1, { scrollRule: 'xanathar' })).toEqual({ days: 240, cp: 25000000 })
    expect(bookNeeds(it({ type: 'ring', rarity: 'rare' }), base, { magicNeeds: 'either' })).toEqual([['skill.arcana', 'tool.jewelers_tools']])
    expect(at({ workConditions: false }, { conditions: 'optimal' })).toBe(1)
  })
  it('bring complications, the same ones however the time goes by', () => {
    const always = reg({ complications: true, complicationPct: 100 }), long = { hours: 1000 }, all = workOn(char({}, long), work(450), always)
    expect(projectsOf(all)[0].complications).toHaveLength(2)
    let c = char({}, long); for (let i = 0; i < 45; i++) c = workOn(c, work(10), always)
    expect(projectsOf(c)).toEqual(projectsOf(all))
    expect(projectsOf(workOn(char({}, long), work(450), R))[0].complications).toBeUndefined(); expect(projectsOf(workOn(char({}, { ...long, kind: 'other' }), work(450), always))[0].complications).toBeUndefined()
    // about one in ten
    const some = Array.from({ length: 400 }, (_, i) => workOn(char({ projects: [{ ...sword, hours: 1000, id: `w${i}x` }] }), [{ id: `w${i}x`, hours: 200 }], reg({ complications: true }))).filter((x) => projectsOf(x)[0].complications).length
    expect(some).toBeGreaterThan(20); expect(some).toBeLessThan(65)
  })
})

describe('materials that are items', () => {
  const fruit = { uid: 'f', custom: { id: 'custom_f', name: 'Moonfruit', type: 'gear', weight: 3 }, qty: 5 }, mat = { id: 'm', name: 'Glowing fruit', qty: 4 }
  const p = (c: Character) => projectsOf(c)[0], fruits = (c: Character) => c.inventory.filter((e) => e.custom?.name === 'Moonfruit').reduce((n, e) => n + e.qty, 0)
  const linked = () => linkMaterial(char({ inventory: [fruit] }, { materials: [mat] }), 'p', 'm', fruit, R), kg = (c: Character) => weightOf(R, c.inventory)
  it('stay in the inventory, and are used as the work goes', () => {
    const c = linked()
    expect(c.inventory).toEqual([fruit]); expect(reach(c, R, p(c))).toBe(40)
    // 15 of 40 hours takes 1.5 of 4, and one that's been started on is used
    const x = workOn(c, work(15), R)
    expect(fruits(x)).toBe(3); expect(p(x).materials![0].have).toBe(2); expect(kg(x)).toBe(kg(c))
    const end = workOn(x, work(25), R)
    expect(fruits(end)).toBe(1); expect(p(end).done).toBe(40)
    // hours typed in by mistake give them back
    const back = setProject(end, 'p', (y) => ({ ...y, done: 5 }), R)
    expect(fruits(back)).toBe(4); expect(back.inventory).toHaveLength(2)
  })
  it('hold the work up when they run out, and are counted once for two materials', () => {
    const few = { ...fruit, qty: 1 }, c = linkMaterial(char({ inventory: [few] }, { materials: [mat] }), 'p', 'm', few, R), x = workOn(c, work(40), R)
    expect(p(x).done).toBe(10); expect(fruits(x)).toBe(0); expect(canWork(x, R, p(x))).toBe(false); expect(p(supply(x, 'p', 'm', 2, R)).done).toBe(10)
    expect(p(workOn(supply(x, 'p', 'm', 2, R), work(40), R)).done).toBe(30)
    const two = linkMaterial(setProject(linked(), 'p', (y) => ({ ...y, materials: [...y.materials!, { id: 'n', name: '', qty: 4 }] }), R), 'p', 'n', fruit, R)
    expect(reach(two, R, p(two))).toBe(10); expect(p(two).materials![1].name).toBe('Moonfruit')
  })
  it('can be made an item from what was typed in, and unlinked again', () => {
    const c = char({ inventory: [] }, { done: 0, materials: [{ ...mat, have: 3 }] }), x = makeItem(c, 'p', 'm', R)
    expect(c.inventory).toEqual([]); expect(x.inventory).toMatchObject([{ qty: 3, custom: { name: 'Glowing fruit' } }]); expect(p(x).materials![0].have).toBeUndefined()
    expect(unlinkMaterial(x, 'p', 'm', R).inventory).toEqual(x.inventory)
    const some = makeItem(setProject(c, 'p', (y) => ({ ...y, done: 10 }), R), 'p', 'm', R)
    expect(some.inventory.find((e) => e.custom)!.qty).toBe(2); expect(p(some).materials![0].have).toBe(1)
  })
  it('only count what is typed in while they are not linked', () => {
    const c = workOn(char({ inventory: [fruit] }, { materials: [{ ...mat, name: 'Moonfruit', have: 4 }] }), work(20), R)
    expect(fruits(c)).toBe(5); expect(unused(p(c), p(c).materials![0])).toBe(2)
  })
})

describe('what is being made', () => {
  const steel = { id: 'a', name: 'Steel', qty: 4, have: 4, item: { uid: 'a', custom: { id: 'c', name: 'Steel', type: 'gear', weight: 2 }, qty: 1 } }
  const thing = (c: Character) => c.inventory.find((e) => e.project), made = { uid: 'l', itemId: 'longsword', qty: 1 }
  it('is an item once there is something of it, with the project on it', () => {
    const c = char({ inventory: [] }, { makes: made }), x = workOn(c, work(10), R), it = itemOf(R, thing(x)!)!
    expect(thing(c)).toBeUndefined(); expect(x.projects).toBeUndefined(); expect(projectsOf(x)).toHaveLength(1)
    expect(it.name).toBe('Longsword (in progress)'); expect(it.description).toContain('25% done: 10 of 40 hours')
    // no material has a weight: a part of the sword's
    expect(it.weight).toBe(0.75); expect(workOn(x, work(10), R).inventory).toHaveLength(1)
    expect(removeProject(x, 'p').inventory).toEqual([])
  })
  it('weighs what has gone into it', () => {
    const at = (h: number) => itemOf(R, thing(workOn(char({ inventory: [] }, { makes: made, materials: [steel] }), work(h), R))!)!.weight
    expect([at(10), at(15), at(40)]).toEqual([2, 4, 8])
  })
  it('goes on with whoever has it, without the last one\'s workshop', () => {
    const from = workOn(char({ inventory: [] }, { makes: made, conditions: 'optimal', speed: 3, pinned: true, tools: true, helpers: [{ id: 'h', name: 'H', speed: 1 }] }), work(1), R), e = thing(from)!
    expect(projectsOf(from)[0]).toMatchObject({ conditions: 'optimal', speed: 3, pinned: true })
    const to = { ...newCharacter(['str', 'dex', 'con', 'int', 'wis', 'cha']), inventory: [{ ...e, uid: 'new' }] }, p = projectsOf(to)[0]
    expect(p.done).toBe(8); expect([p.conditions, p.speed, p.pinned, p.tools, p.helpers![0].away]).toEqual([undefined, undefined, undefined, undefined, true])
    const on = workOn(setProject(to, 'p', (x) => ({ ...x, conditions: 'optimal' }), R), work(5), R)
    expect(projectsOf(on)[0]).toMatchObject({ done: 18, conditions: 'optimal' })
  })
  it('leaves the inventory when it is finished, and training never gets there', () => {
    const x = setProject(workOn(char({ inventory: [] }), work(40), R), 'p', (p) => ({ ...p, finished: true }), R)
    expect(x.inventory).toEqual([]); expect(x.projects).toHaveLength(1)
    expect(workOn(char({ inventory: [] }, { kind: 'train' }), work(5), R).inventory).toEqual([])
  })
  it('carries over projects from before', () => {
    const fruit = { uid: 'f', custom: { id: 'f', name: 'Fruit', type: 'gear' }, qty: 4, notes: 'ripe' }
    const c = char({ inventory: [] }, { done: 10, materials: [{ id: 'm', name: 'Glowing fruit', qty: 4, have: 4, from: [fruit] }] }), x = tidyProjects(c, R)
    expect(x.inventory.find((e) => e.custom)).toMatchObject({ qty: 3, notes: 'ripe' }); expect(projectsOf(x)[0].materials![0]).toMatchObject({ have: 1, link: true }); expect(projectsOf(x)[0].materials![0].from).toBeUndefined()
    expect(tidyProjects(x, R)).toBe(x); const plan = char({}, {}); expect(tidyProjects(plan, R)).toBe(plan)
  })
})

describe("items' own crafting times", () => {
  const potion = resolveItem(base, 'potion_of_healing', { variant: 'potion_of_healing' })!, arrows = resolveItem(base, 'arrows')!, on = reg({ itemTimes: true })
  const mine = (craftTimes: Record<string, number>, itemTimes = true) => char({ ownRules: true, settings: { craftTimes, options: { itemTimes } } })
  it('are only used where the rule is on, and keep the cost', () => {
    const brew = { id: 'custom_b', name: 'Brew', type: 'gear', cost: '100 gp', craftHours: 3 }
    expect(craftPlan(char(), R, potion)).toEqual({ hours: 8, cp: 2500 }); expect(craftPlan(char(), on, potion, 3)).toEqual({ hours: 3, cp: 7500 }); expect(craftPlan(char(), on, arrows, 40)!.hours).toBe(8)
    expect(craftPlan(char(), R, brew)!.hours).toBe(80); expect(craftPlan(char(), on, brew)).toEqual({ hours: 3, cp: 5000 }); expect(craftPlan(char(), on, { ...brew, cost: undefined })).toEqual({ hours: 3, cp: undefined })
    expect(craftPlan(char(), on, resolveItem(base, 'longsword')!)!.hours).toBe(16)
  })
  it('can be changed in the rules', () => {
    const key = timeKey(potion)
    expect(craftPlan(mine({ [key]: 2 }), base, potion)!.hours).toBe(2); expect(craftPlan(mine({ [key]: 2 }, false), base, potion)!.hours).toBe(8); expect(itemOfKey(base, key)!.name).toBe('Potion of Healing')
  })
  it('that the app has are for items that are there, and always shorter than the books', () => {
    const g = itemTimes(base)
    expect(g.map((x) => x.name)).toEqual(ITEM_TIMES.map((x) => x.name))
    for (const x of g) { if (!ITEM_TIMES.find((s) => s.name === x.name)!.items.some((i) => i.startsWith('potion:') || i.endsWith('Slaying'))) expect(x.keys).toHaveLength(ITEM_TIMES.find((s) => s.name === x.name)!.items.length)
      for (const k of x.keys) { const it = itemOfKey(base, k)!; expect([it.name, craftPlan(char(), R, it, it.bundle || 1)!.hours > x.hours]).toEqual([it.name, true]) } }
  })
})

it('every proficiency that can be picked has a key of its own', () => {
  for (const kind of ['tool', 'language', 'weapon', 'armor']) { const keys = knownProfs(kind, base).map((x) => x.key); expect(new Set(keys).size).toBe(keys.length); expect(keys.join()).not.toMatch(/undefined/) }
  expect(knownProfs('language', base).find((x) => x.name === 'Dwarvish')?.key).toBe('language.dwarvish')
})
