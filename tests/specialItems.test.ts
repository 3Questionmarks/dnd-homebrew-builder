import { describe, expect, it } from 'vitest'
import { attuneNow, endAttunement } from '../src/engine/attunement'
import { passTime } from '../src/engine/clock'
import { compute } from '../src/engine/compute'
import { curseSaves, cursesOn, giveIn, heldBy, liftCurse, settleCurses } from '../src/engine/curses'
import { liveDays } from '../src/engine/downtime'
import { effectDef } from '../src/engine/effects'
import { resolveItem } from '../src/engine/items'
import { buildRegistry } from '../src/engine/loader'
import { chargesLeft, powerStop, usePower } from '../src/engine/powers'
import { canWork, isDone, projectsOf, restWorkHours, roomFor, setProject, workAfter, workOn } from '../src/engine/projects'
import { hasStudied, raise, studied, study } from '../src/engine/study'
import type { Character, InventoryEntry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry([])
const item = (id: string, more: Partial<InventoryEntry> = {}): InventoryEntry => ({ uid: id, itemId: id, qty: 1, ...more })
const make = (...inventory: InventoryEntry[]): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), level: 5, classId: 'fighter', inventory, clock: { day: 3, sec: 36000 } })
const comp = (c: Character) => compute(c, reg)
const base = (c: Character, a: string, n: number): Character => ({ ...c, baseScores: { ...c.baseScores, [a]: n } })

describe('studying a book', () => {
  const book = 'manual_of_bodily_health', read = (c: Character, h: number) => workOn(passTime(c, h * 3600, reg), [{ id: 'p', hours: h }], reg)
  it('raises the score for good, and uses the manual up', () => {
    let c = study(base(make(item(book, { qty: 2 })), 'con', 19), reg, book, 'p')
    const plan = { rest: true, food: 'provided' as const, work: [{ id: 'p', hours: 10 }] }
    c = liveDays(c, 4, plan, reg)
    expect(projectsOf(c)[0].done).toBe(40); c = liveDays(c, 1, plan, reg)
    const p = projectsOf(c)[0]
    expect(isDone(p)).toBe(true)
    const after = studied(c, reg, p)
    expect(comp(after).stat('score.con')).toBe(21); expect(comp(after).stat('max.con')).toBe(21)
    expect(after.inventory.map((e) => [e.qty, !!e.studied])).toEqual([[1, false], [1, true]])
    expect(study(after, reg, after.inventory[1].uid, 'q')).toBe(after)
  })
  it('only counts the last 6 days', () => {
    let c = read(study(make(item(book)), reg, book, 'p'), 10)
    c = passTime(c, 5 * 86400, reg); expect(projectsOf(c)[0].done).toBe(10)
    c = passTime(c, 86400, reg); expect(projectsOf(c)[0].done).toBe(0)
    c = setProject(c, 'p', (p) => ({ ...p, done: 47 }), reg); expect(isDone(projectsOf(read(c, 1))[0])).toBe(true)
  })
  it('needs the book', () => {
    const c = study(make(item(book)), reg, book, 'p')
    expect(canWork(c, reg, projectsOf(c)[0])).toBe(true); expect(canWork({ ...c, inventory: [] }, reg, projectsOf(c)[0])).toBe(false)
  })
  it('fits in the light activity of a Long Rest, which other work does not', () => {
    const c0 = study(make(item(book)), reg, book, 'p'), c = { ...c0, projects: [...c0.projects!, { id: 's', name: '', kind: 'craft' as const, hours: 40, done: 0 }] }
    const room = restWorkHours(c, reg, 'long', 8), free = { all: room.read + room.spare, other: room.inside + room.spare }
    expect(room.read).toBe(2); expect(roomFor(c, free, 'p', [])).toBe(2); expect(roomFor(c, free, 's', [])).toBe(0)
    expect(workAfter(c, room, [{ id: 'p', hours: 2 }])).toBe(0); expect(workAfter(c, room, [{ id: 's', hours: 1 }])).toBe(1)
    expect(restWorkHours(c, reg, 'short', 1).read).toBe(1)
  })
  it('stops at its limits', () => {
    expect(comp(raise(base(make(), 'wis', 23), reg, 'wis', 2, 24, 'x')).stat('score.wis')).toBe(22)
    const c = make(); expect(comp(raise(base(c, 'str', 4), reg, 'str', -2, 3, 'x')).stat('score.str')).toBe(3)
  })
  it('unlocks the Books', () => {
    const e = item('book_of_exalted_deeds', { attuned: true }), c = make(e), halo = (x: Character) => powerStop(x, comp(x), comp(x).powers.find((p) => p.p.name === 'Halo')!)
    expect(halo(c)).toBe('Study it first')
    const after = { ...c, inventory: [{ ...e, studied: c.id, attuned: undefined }] }
    expect(halo(after)).toBe(''); expect(comp(after).powers[0].works).toBe(true)
    expect(comp(after).defenses.some((d) => d.key === 'conditionImmune.charmed')).toBe(true)
    // someone else has to read it for themselves, but a spent manual is spent
    expect(hasStudied({ id: 'other' }, resolveItem(reg, 'book_of_exalted_deeds'), after.inventory[0])).toBe(false)
    expect(hasStudied({ id: 'other' }, resolveItem(reg, book), item(book, { studied: 'me' }))).toBe(true)
    const vile = item('book_of_vile_darkness', { attuned: true }), v = make(vile), immune = (x: Character) => comp(x).defenses.some((d) => d.key === 'conditionImmune.exhaustion')
    expect(immune(v)).toBe(false); expect(immune({ ...v, inventory: [{ ...vile, studied: v.id }] })).toBe(true)
  })
})

describe('curses', () => {
  const settle = (c: Character) => settleCurses(c, reg)
  it('start with attuning, stay without the item and end with Remove Curse', () => {
    const e = item('armor_of_vulnerability', { variant: 'armor_of_vulnerability_piercing', equipped: true })
    const c0 = make(e); expect(settle(c0)).toBe(c0)
    const c = settle(attuneNow(c0, e.uid)), weak = (x: Character) => comp(x).defenses.filter((d) => d.key.startsWith('vulnerable')).map((d) => d.key)
    expect(settle(c)).toBe(c); expect(weak(c)).toEqual(['vulnerable.bludgeoning', 'vulnerable.slashing'])
    expect(effectDef(reg, cursesOn(c, reg)[0].id)?.description).toContain('Attuning to the armor curses you')
    expect(weak({ ...c, inventory: [] })).toHaveLength(2)
    expect(heldBy(c, reg, e.uid)).toBeTruthy()
    const free = liftCurse(c, reg, cursesOn(c, reg)[0].id)
    expect(weak(free)).toEqual([]); expect(free.inventory[0].attuned).toBeUndefined(); expect(settle(free)).toBe(free)
    expect(cursesOn(settle(attuneNow(free, e.uid)), reg)).toHaveLength(1)
  })
  it('do not follow the item to its next owner', () => {
    const c = settle(make(item('demon_armor', { equipped: true, slot: 'armor' }))), next = { ...make(), inventory: [{ ...c.inventory[0], equipped: false }] }
    expect(cursesOn(c, reg)).toHaveLength(1); expect(settle(next)).toBe(next)
    expect(cursesOn(settle({ ...next, inventory: [{ ...next.inventory[0], attuned: true }] }), reg)).toHaveLength(1)
  })
  it('make a berserker', () => {
    const axe = item('berserker_axe', { baseId: 'greataxe', equipped: true, attuned: true }), c = settle(make(axe, item('longsword', { equipped: true })))
    const dis = Object.fromEntries(comp(c).attacks.filter((a) => a.itemUid).map((a) => [a.itemUid, a.dis]))
    expect(dis.berserker_axe).toBeUndefined(); expect(dis.longsword).toEqual(['Cursed: Berserker Axe'])
    const mad = giveIn(c, curseSaves(c, reg)[0])
    expect(curseSaves(mad, reg)).toEqual([]); expect(mad.activeEffects!.map((id) => effectDef(reg, id)?.name)).toEqual(['Cursed: Berserker Axe', 'Berserk'])
    expect(liftCurse(mad, reg, mad.activeEffects![0]).activeEffects).toEqual([])
    expect(curseSaves({ ...c, inventory: [] }, reg)).toEqual([])
    // giving up the attunement some other way doesn't end it
    expect(cursesOn(settle(endAttunement(c, axe.uid)), reg)).toHaveLength(1)
  })
})

describe('triggered effects', () => {
  it('give Hit Points back as time passes', () => {
    const c = { ...make(item('ring_of_regeneration', { equipped: true, attuned: true })), hp: { current: 1, temp: 0 } }
    expect(passTime(c, 540, reg).hp.current).toBe(1)
    const h = passTime(c, 1200, reg).hp.current!
    expect(h).toBeGreaterThanOrEqual(3); expect(h).toBeLessThanOrEqual(13)
    expect(passTime(c, 86400, reg).hp.current).toBeNull()
    expect(passTime({ ...c, hp: { current: 0, temp: 0 } }, 86400, reg).hp.current).toBe(0)
  })
  it('stop Displacement until your next turn', () => {
    const c = make(item('cloak_of_displacement', { equipped: true, attuned: true })), on = (x: Character) => comp(x).notes.some((n) => n.text.includes('Disadvantage on attack rolls against you'))
    expect(on(c)).toBe(true); expect(on({ ...c, turnUsed: { hurt: 1 } })).toBe(false); expect(on({ ...c, conditions: ['grappled'] })).toBe(false)
  })
  it('absorb spells', () => {
    let c = make(item('rod_of_absorption', { equipped: true, attuned: true }))
    const it2 = resolveItem(reg, 'rod_of_absorption')!, take = (n: number) => { const m = comp(c); c = usePower(c, m, m.powers.find((x) => x.p.absorbs)!, n) }, left = () => chargesLeft(it2, c.inventory[0])
    expect(left()).toBe(0); take(5); expect(left()).toBe(5)
    c = { ...c, inventory: [{ ...c.inventory[0], chargesUsed: 50 }] }
    for (let i = 0; i < 5; i++) take(9)
    expect(left()).toBe(45); expect(powerStop(c, comp(c), comp(c).powers.find((x) => x.p.absorbs)!)).toBe("It can't absorb any more")
  })
})
