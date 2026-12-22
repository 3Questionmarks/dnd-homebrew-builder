import { describe, expect, it } from 'vitest'
import { merge, mergeLogs, same } from '../src/online/merge'
import { joinFiles, uniqueNames } from '../src/online/engine'

const base = { name: 'Vex', hp: { current: 20, temp: 0 }, notes: 'a', conditions: ['prone'], choices: { 'fighter:style': ['archery'] },
  inventory: [{ uid: '1', qty: 1 }, { uid: '2', qty: 5 }] }

describe('merge', () => {
  it('ignores key order and missing-versus-undefined', () => {
    expect(same({ a: 1, b: { c: 2, d: undefined } }, { b: { c: 2 }, a: 1 })).toBe(true)
    expect(same({ a: [1, 2] }, { a: [2, 1] })).toBe(false)
  })
  it('keeps both sides when they changed different things', () => {
    const here = { ...base, hp: { current: 12, temp: 0 }, inventory: [{ uid: '1', qty: 1 }, { uid: '2', qty: 4 }] }
    const online = { ...base, notes: 'b', hp: { current: 20, temp: 5 }, inventory: [{ uid: '1', qty: 1 }, { uid: '2', qty: 5 }, { uid: '3', qty: 1 }] }
    const m = merge(base, here, online)
    expect(m.conflicts).toEqual([])
    expect(m.value).toEqual({ ...base, notes: 'b', hp: { current: 12, temp: 5 }, inventory: [{ uid: '1', qty: 1 }, { uid: '2', qty: 4 }, { uid: '3', qty: 1 }] })
  })
  it('keeps removals', () => {
    const m = merge(base, { ...base, inventory: [base.inventory[1]], conditions: [] }, { ...base, conditions: ['prone', 'grappled'] })
    expect(m.conflicts).toEqual([])
    expect(m.value).toMatchObject({ inventory: [{ uid: '2' }], conditions: ['grappled'] })
  })
  it('reports what both changed, and follows the choice', () => {
    const here = { ...base, hp: { current: 12, temp: 0 }, choices: { 'fighter:style': ['defense'] } }, online = { ...base, hp: { current: 3, temp: 0 }, choices: { 'fighter:style': ['dueling'] } }
    expect(merge(base, here, online).conflicts).toEqual(['hp.current', 'choices.fighter:style'])
    expect(merge(base, here, online, 'here').value).toEqual(here)
    expect(merge(base, here, online, 'online').value).toEqual(online)
  })
  it('an item edited on one side and removed on the other is a conflict, not a silent loss', () => {
    const m = merge(base, { ...base, inventory: [{ uid: '1', qty: 9 }, base.inventory[1]] }, { ...base, inventory: [base.inventory[1]] })
    expect(m.conflicts).toEqual(['inventory.1'])
  })
  it('joins histories, and cleared entries stay cleared', () => {
    const e = (time: number) => ({ time, kind: 'roll', text: `r${time}` })
    expect(mergeLogs([e(1)], [e(2), e(1)], [e(3), e(1)]).map((x) => x.time)).toEqual([3, 2, 1])
    expect(mergeLogs([e(1), e(2)], [e(4)], [e(2), e(1)]).map((x) => x.time)).toEqual([4])
  })
  it('never drops homebrew: same-named files get their own names, and a file changed on both sides is kept twice', () => {
    const f = (name: string, text: string) => ({ name, text })
    expect(uniqueNames([f('a.yaml', '1'), f('a.yaml', '2')]).map((x) => x.name)).toEqual(['a.yaml', 'a (2).yaml'])
    expect(joinFiles([f('a', '1')], [f('a', '2')], [f('a', '3'), f('b', '1')])).toEqual([f('other computer - a', '3'), f('a', '2'), f('b', '1')])
    expect(joinFiles([f('a', '1')], [], [f('a', '1')])).toEqual([])
  })
})
