import { describe, expect, it } from 'vitest'
import { type HotbarSlots, MOST, type Placed, addDivider, allPlaced, cellAt, drop, findEntry, firstBar, hidden, isFolder, itemAt, withKeys, setKey, spotOf, keyName, moveDivider, removeDivider, resize, setCell, setLook, take, width } from '../src/engine/hotbar'

const a = (id: string): Placed => ({ id, name: id })
/** Parts written as rows of letters, "." for an empty square: bar('AB./..C', 'D') */
const bar = (...parts: string[]): HotbarSlots => ({ rows: Math.max(...parts.map((p) => p.split('/').length)), parts: parts.map((p) => {
  const rows = p.split('/')
  return { start: 0, w: rows[0].length, cells: Object.fromEntries(rows.flatMap((r, y) => [...r].flatMap((ch, x) => (ch === '.' ? [] : [[`${y},${x}`, a(ch)]])))) }
}) })
/** What can be seen, written the same way; a folder is "*". */
const seen = (b: HotbarSlots) => b.parts.map((p) => Array.from({ length: b.rows }, (_, r) => Array.from({ length: p.w }, (_, c) => { const x = p.cells[`${r},${p.start + c}`]; return !x ? '.' : isFolder(x) ? '*' : x.id }).join('')).join('/')).join('|')

describe('dividers', () => {
  it('cover squares and show them again', () => {
    const b = bar('AB', 'CDE'), on = moveDivider(b, 0, 2)
    expect(seen(on)).toBe('AB..|E')
    expect(hidden(on, 1)).toEqual({ left: 2, right: 0, below: 0 })
    expect(seen(moveDivider(on, 0, -2))).toBe('AB|CDE')
    const back = moveDivider(b, 0, -1)
    expect(seen(back)).toBe('A|.CDE'); expect(hidden(back, 0).right).toBe(1)
    expect(seen(moveDivider(back, 0, 1))).toBe('AB|CDE')
  })
  it('leave each part a column, and the bar as wide as it was', () => {
    for (const by of [-9, -1, 1, 9]) { const x = moveDivider(bar('ABC', 'DE'), 0, by); expect(width(x)).toBe(5); expect(Math.min(...x.parts.map((p) => p.w))).toBeGreaterThan(0); expect(allPlaced(x)).toHaveLength(5) }
  })
  it('can be added and taken away', () => {
    const two = addDivider(bar('ABCD/E..F'))
    expect(seen(two)).toBe('AB/E.|CD/.F')
    expect(seen(removeDivider(two, 0))).toBe('ABCD/E..F')
  })
  it('taken away give back what they covered', () => {
    expect(seen(removeDivider(moveDivider(bar('AB', 'CDE'), 0, 2), 0))).toBe('ABCDE')
    const full = removeDivider(moveDivider(bar('AB', 'CD'), 0, -1), 0)
    expect(allPlaced(full).map((x) => x.id).sort().join('')).toBe('ABCD')
  })
})
describe('the size', () => {
  it('hides what no longer fits', () => {
    const b = bar('AB/CD', 'EF/GH'), small = resize(b, 3, 1)
    expect(seen(small)).toBe('AB|E'); expect(allPlaced(small)).toHaveLength(8)
    expect(hidden(small, 0).below).toBe(2)
    expect(seen(resize(small, 4, 2))).toBe('AB/CD|EF/GH')
  })
  it('stops at the most and the least', () => {
    const b = resize(bar('A', 'B'), 999, 999)
    expect([width(b), b.rows]).toEqual([MOST.cols, MOST.rows])
    expect([width(resize(b, 0, 0)), resize(b, 0, 0).rows]).toEqual([2, 1])
  })
})
describe('dropping', () => {
  const at = (c: number, more = {}) => ({ part: 0, r: 0, c, ...more })
  it('swaps squares, and replaces from the book', () => {
    expect(seen(drop(bar('AB.'), at(1), a('A'), at(0)))).toBe('BA.')
    expect(seen(drop(bar('AB.'), at(2), a('A'), at(0)))).toBe('.BA')
    expect(seen(drop(bar('AB.'), at(1), a('X')))).toBe('AX.')
    expect(seen(drop(bar('A'), at(0), a('A'), at(0), true))).toBe('A')
  })
  it('makes folders, fills them and empties them', () => {
    let b = drop(bar('ABC'), at(1), a('A'), at(0), true)
    expect(seen(b)).toBe('.*C')
    b = drop(b, at(1), a('C'), at(2))
    expect(allPlaced(b).map((x) => x.id)).toEqual(['B', 'A', 'C'])
    b = drop(b, at(0), a('A'), at(1, { at: 1 }))
    expect(seen(b)).toBe('A*.')
    b = take(b, at(1, { at: 0 }))
    expect(cellAt(b, at(1))).toEqual({ folder: '', holds: [a('C')] })
    // dropped back on its own folder's square, it stays in
    expect(drop(b, at(1), a('C'), at(1, { at: 0 }))).toBe(b)
  })
  it('never puts a folder in a folder', () => {
    const f = setCell(setCell(bar('...'), at(0), { folder: 'One', holds: [a('A')] }), at(1), { folder: 'Two', holds: [a('B')] })
    const swapped = drop(f, at(1), cellAt(f, at(0))!, at(0)), joined = drop(f, at(1), cellAt(f, at(0))!, at(0), true)
    expect(cellAt(swapped, at(0))).toMatchObject({ folder: 'Two' })
    expect(cellAt(joined, at(1))).toEqual({ folder: 'Two', holds: [a('B'), a('A')] })
  })
})
it('starts with a part for each group that has anything', () => {
  const b = firstBar([{ name: 'Attacks', list: [a('A')] }, { name: 'None', list: [] }, { name: 'Items', list: 'BCDEFG'.split('').map(a) }])
  expect(b.parts.map((p) => p.name)).toEqual(['Attacks', 'Items'])
  expect(seen(b)).toBe('A./..|BCD/EFG')
})
it('a square finds another of the same item once its own is gone', () => {
  const book = [{ id: 'item:2:Drink', name: 'Drink', item: 'potion' }, { id: 'item:3:Read', name: 'Read', item: 'scroll' }]
  expect(findEntry(book, { id: 'item:1:Drink', name: 'Drink', item: 'potion' })?.id).toBe('item:2:Drink')
  expect(findEntry(book, { id: 'item:1:Drink', name: 'Drink' })).toBeUndefined()
})

describe('icons and number keys', () => {
  const x = { id: 'a', name: 'A' }, two = (): HotbarSlots => ({ rows: 2, parts: [{ start: 1, w: 3, cells: { '0,1': x } }, { start: 0, w: 4, cells: { '0,0': { folder: '', holds: [x, x] } } }] })
  it('gives a square its own icon, and takes it away', () => {
    const s = { part: 0, r: 0, c: 1 }, on = setLook(two(), s, 'icon', 'hp')
    expect(itemAt(on, s)).toEqual({ ...x, icon: 'hp' })
    expect(itemAt(setLook(setLook(setLook(on, s, 'color', '#ff0000'), s, 'icon'), s, 'color'), s)).toEqual(x)
  })
  it('reaches one thing in a folder, or the folder', () => {
    const s = { part: 1, r: 0, c: 0 }
    expect(itemAt(setLook(two(), { ...s, at: 1 }, 'icon', 'hp'), s)).toEqual({ folder: '', holds: [x, { ...x, icon: 'hp' }] })
    expect(itemAt(setLook(two(), s, 'icon', 'hp'), s)).toEqual({ folder: '', holds: [x, x], icon: 'hp' })
  })
  it('gives the first ten squares in sight 1 to 0, once', () => {
    const on = withKeys(two())
    expect([spotOf(on, '1'), spotOf(on, '4')]).toEqual([{ part: 0, r: 0, c: 1 }, { part: 1, r: 0, c: 0 }])
    expect(withKeys(setKey(on, { part: 0, r: 0, c: 1 }))).toMatchObject({ keyed: true, parts: [{ cells: { '0,1': x } }, {}] })
    expect(spotOf(withKeys(setKey(on, { part: 0, r: 0, c: 1 })), '1')).toBeUndefined()
  })
  it('gives a key to one thing at a time, in folders too, and keeps it on what moves', () => {
    const inside = { part: 1, r: 0, c: 0, at: 1 }, on = setKey(withKeys(two()), inside, '1')
    expect(spotOf(on, '1')).toEqual(inside)
    expect(itemAt(on, { part: 0, r: 0, c: 1 })).toEqual(x)
    const from = { part: 1, r: 0, c: 0 }, to = { part: 0, r: 1, c: 2 }
    expect(spotOf(drop(on, to, itemAt(on, from)!, from), '4')).toEqual(to)
  })
  it('names key presses, and leaves the browser its own', () => {
    const k = (key: string, code: string, o = {}) => keyName({ key, code, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...o })
    expect([k('1', 'Digit1'), k('!', 'Digit1', { shiftKey: true }), k('q', 'KeyQ'), k('Q', 'KeyQ', { shiftKey: true }), k('œ', 'KeyQ', { altKey: true }), k('1', 'Numpad1'), k('F2', 'F2'), k('-', 'Minus')]).toEqual(['1', 'Shift+1', 'Q', 'Shift+Q', 'Alt+Q', 'Num 1', 'F2', '-'])
    expect([k('c', 'KeyC', { ctrlKey: true }), k('Enter', 'Enter'), k(' ', 'Space'), k('F5', 'F5'), k('Escape', 'Escape')]).toEqual([undefined, undefined, undefined, undefined, undefined])
  })
})
