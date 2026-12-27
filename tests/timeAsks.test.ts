import { describe, expect, it } from 'vitest'
import { fire, spentAmmo, type Shot } from '../src/engine/ammo'
import { attune, busyWith, queueOf } from '../src/engine/attunement'
import { ammoTask, askAmmo, askOther, askWork, dropTask, timeNeeded, workOf } from '../src/engine/busy'
import { nowOf, passTime } from '../src/engine/clock'
import { itemOf } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { catchUp, type PartyClock } from '../src/engine/partyTime'
import { endNotices } from '../src/engine/timed'
import type { Character, Project, Registry } from '../src/engine/types'
import type { Campaign, Member } from '../src/online/campaigns'
import { cardOf } from '../src/online/campaigns'
import { allAsks, asksOf, asksToPass } from '../src/online/timeAsks'
import { waitingFor } from '../src/sound/party'
import { newCharacter } from '../src/state'

const base = buildRegistry([]), START = { year: 1492, month: 2, day: 5 }
const reg: Registry = { ...base, campaign: { name: 'C', values: {} as never, required: ['calendar'], time: { id: 'clock1', start: START } } }
const NOW = 2 * 86400 + 36000, KEY = 'clock1:5'
const ring = Object.values(base.items).find((x) => x.attunement && x.type === 'ring' && !x.attuneHours && !x.variants)!
const char = (p: Partial<Character> = {}): Character => ({ ...newCharacter(base.rules.abilities.map((a) => a.id)), clock: { day: 2, sec: 36000 }, lastRestEnd: NOW - 6000, partyTime: { in: KEY, step: 0 },
  inventory: [{ uid: 'arrows', itemId: Object.values(base.items).find((x) => x.type === 'ammunition' && x.name.startsWith('Arrow'))!.id, qty: 20 }, { uid: 'ring', itemId: ring.id, qty: 1 }], ...p })
const shoot = (c: Character, n: number): Character => { for (let i = 0; i < n; i++) { const e = c.inventory.find((x) => x.uid === 'arrows')!; c = fire(c, reg, { e, it: itemOf(reg, e)! } as Shot) } return c }
const arrows = (c: Character) => c.inventory.filter((e) => e.itemId === char().inventory[0].itemId).reduce((n, e) => n + e.qty, 0)
const clock = (seconds: number): PartyClock => ({ id: 'clock1', step: 1, clock: NOW + seconds, start: START, steps: [{ n: 1, kind: 'pass', seconds, clock: NOW + seconds, rest: null }] })

describe('time a character needs', () => {
  it('recovers ammunition once its minute has gone by, before an hour of attuning', () => {
    const c = askAmmo(attune(shoot(char(), 7), reg, 3, 'ring')!)
    expect(queueOf(c).map((a) => a.uid)).toEqual(['task-ammo', 'ring']); expect(busyWith(c).map((a) => a.uid)).toEqual(['ring']); expect(timeNeeded(c)).toBe(3660)
    const half = passTime(c, 30, reg)
    expect(arrows(half)).toBe(13); expect(ammoTask(half)).toMatchObject({ done: 30 })
    endNotices.say.clear()
    const done = catchUp(c, KEY, clock(60), 0, reg)
    expect(arrows(done)).toBe(16); expect(spentAmmo(done)).toEqual([]); expect(timeNeeded(done)).toBe(3600); expect([...endNotices.say].join()).toMatch(/^Recovered: Arrow.* ×3$/)
    // all of it in one jump
    const all = passTime(c, 3660, reg)
    expect(arrows(all)).toBe(16); expect(all.inventory.find((e) => e.uid === 'ring')!.attuned).toBe(true); expect(queueOf(all)).toEqual([])
  })
  it('takes back what was picked, or the best when more has been fired since', () => {
    const c = shoot(char(), 6)
    expect(arrows(passTime(askAmmo(c, [1]), 60, reg))).toBe(15)
    expect(arrows(passTime(shoot(askAmmo(c, [1]), 2), 60, reg))).toBe(16)
    // nothing left to recover: nothing to wait for
    expect(queueOf({ ...askAmmo(c), settings: { ...askAmmo(c).settings, spentAmmo: undefined } })).toEqual([])
  })
  it('puts work into a project when the hours are over, or for as long as it lasted', () => {
    const p = { id: 'p', kind: 'other', name: 'A map', hours: 10, done: 0 } as Project, c = askWork(char({ projects: [p] }), 'p', p.name, 3), done = (x: Character) => x.projects![0].done
    expect(timeNeeded(askWork(c, 'p', p.name, 1))).toBe(4 * 3600)
    expect(done(passTime(c, 3600, reg))).toBe(0); expect(done(dropTask(passTime(c, 3600, reg), 'task-work-p', reg))).toBe(1)
    const end = passTime(c, 3 * 3600, reg)
    expect(done(end)).toBe(3); expect(workOf(end, 'p')).toBeUndefined()
  })
})

describe('asking the party for time', () => {
  const member = (character: string, c: Character | null, p: Partial<Member> = {}): Member => ({ character, player: character, mine: false, name: character, folder: character, version: 1, card: c && cardOf(c, reg), visibility: null, group: null, ...p })
  const camp = (members: Member[], p: Partial<Campaign> = {}): Campaign => ({ id: 'c', name: 'C', dm: 'D', is_dm: true, version: 1, invite: null, waiting: null, members, events: [], seen: 0, time: { ...clock(0), step: 0, steps: [] }, ...p }) as Campaign
  const a = askAmmo(attune(shoot(char(), 4), reg, 3, 'ring')!), b = askOther(char(), 'x', 'Search the room', 600)
  it("adds up one character's requests, and keeps others' apart", () => {
    const list = allAsks(camp([member('a', a), member('b', b), member('c', char())]))
    expect(list.map((x) => [x.m.name, x.total])).toEqual([['a', 3660], ['b', 600]])
    expect(list[0].asks.map((x) => x.name)).toEqual(['Recovering ammunition', `Attuning to ${ring.name}`])
  })
  it("takes off the time that went by since an away player's sheet was sent, once", () => {
    const later = camp([], { time: clock(90) })
    expect(asksOf(later, member('a', a))).toMatchObject([{ uid: 'ring', left: 3570 }]); expect(asksOf(later, member('b', b))).toMatchObject([{ left: 510 }])
    const caught = catchUp(a, KEY, clock(90), 0, reg)
    expect(nowOf(caught)).toBe(NOW + 90); expect(asksOf(later, member('a', caught))).toMatchObject([{ uid: 'ring', left: 3570 }])
    expect(asksOf(camp([], { time: clock(700) }), member('b', b))).toEqual([])
  })
  it("goes by the clock of the group they've split off with", () => {
    const c = camp([], { time: { ...clock(0), steps: [], groups: [{ id: 'g', name: 'G', clock: NOW + 300, asking: false }] } })
    expect(asksOf(c, member('b', b, { group: 'g' }))).toMatchObject([{ left: 300 }]); expect(asksOf(c, member('b', b))).toMatchObject([{ left: 600 }])
  })
  it('waits for whoever moves the clock, unless a fight or rest has it, and only for others', () => {
    const ms = [member('b', b)], c = camp(ms)
    expect(asksToPass(c)).toHaveLength(1); expect([...waitingFor([c])]).toEqual([['time b x', 'notice']])
    for (const p of [{ is_dm: false }, { fights: [{ id: 'f', group: null, entries: [] }] }, { rests: [{ id: 'r', group: null, answers: [] }] }, { time: null }]) expect(asksToPass(camp(ms, p as never))).toEqual([])
    expect(asksToPass(camp([member('b', b, { mine: true })]))).toEqual([])
  })
  it('asks for nothing without party time', () => { expect(cardOf({ ...a, partyTime: undefined }, reg).asks).toBeUndefined() })
})
