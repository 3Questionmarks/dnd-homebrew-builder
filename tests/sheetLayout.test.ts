import { describe, expect, it } from 'vitest'
import { COLS, DEFAULT_LAYOUT, ROW_GAP, SHEET_SECTIONS, TEMPLATES, around, cleanLayout, fullOf, givenHeight, heightFrom, matchWidth, evenCols, overlaps, pack, place, sectionInfo, setHidden, step, switchTo, templateOf, type SheetLayout } from '../src/engine/sheetLayout'
import { pick } from '../src/engine/standard'
import { merge } from '../src/online/merge'

const h = (id: string) => sectionInfo(id).about
const at = (l: SheetLayout, id: string) => l.items.find((i) => i.id === id)!
const clash = (l: SheetLayout) => {
  const { top } = pack(l, h), on = l.items.filter((i) => !l.hidden.includes(i.id))
  return on.flatMap((a, i) => on.slice(i + 1).filter((b) => overlaps(a, b) && top[a.id] < top[b.id] + h(b.id) && top[b.id] < top[a.id] + h(a.id)).map((b) => `${a.id}/${b.id}`))
}

describe('sheet layout', () => {
  it('starts like the usual sheet, with nothing overlapping', () => {
    const { top } = pack(DEFAULT_LAYOUT, h)
    expect(clash(DEFAULT_LAYOUT)).toEqual([])
    expect(top.head).toBe(0)
    expect(new Set(['abilities', 'prof', 'speed', 'inspiration', 'hp'].map((id) => top[id])).size).toBe(1)
    expect(top.senses).toBe(top.saves + h('saves') + ROW_GAP)
  })
  it('never overlaps or leaves the sheet, wherever sections are put', () => {
    let l = DEFAULT_LAYOUT, seed = 7
    const rnd = (n: number) => (seed = (seed * 16807) % 2147483647) % n
    for (let i = 0; i < 400; i++) {
      const id = SHEET_SECTIONS[rnd(SHEET_SECTIONS.length)].id
      l = rnd(8) === 0 ? setHidden(l, id, !l.hidden.includes(id)) : place(l, { id, x: rnd(30) - 3, w: rnd(28) }, rnd(1800) - 50, h)
      expect(clash(l)).toEqual([])
      expect(l.items).toHaveLength(SHEET_SECTIONS.length)
      for (const p of l.items) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x + p.w).toBeLessThanOrEqual(COLS); expect(p.w).toBeGreaterThanOrEqual(sectionInfo(p.id).minW) }
    }
  })
  it('drops a section above what it was dropped on the top half of', () => {
    const { top } = pack(DEFAULT_LAYOUT, h)
    const up = place(DEFAULT_LAYOUT, at(DEFAULT_LAYOUT, 'profs'), top.saves, h)
    expect(pack(up, h).top.profs).toBe(top.saves)
    expect(pack(up, h).top.saves).toBe(top.saves + h('profs') + ROW_GAP)
    // the other columns don't move
    expect(pack(up, h).top.skills).toBe(top.skills)
  })
  it('steps past the neighbour in its own columns', () => {
    const l = step(DEFAULT_LAYOUT, 'senses', -1), { top } = pack(l, h)
    expect(top.senses).toBeLessThan(top.saves)
    expect(pack(step(l, 'senses', 1), h).top).toEqual(pack(DEFAULT_LAYOUT, h).top)
    expect(step(DEFAULT_LAYOUT, 'head', -1)).toBe(DEFAULT_LAYOUT)
  })
  it('gives a hidden section its place back', () => {
    const l = setHidden(DEFAULT_LAYOUT, 'saves', true)
    expect(pack(l, h).top.senses).toBe(pack(DEFAULT_LAYOUT, h).top.saves)
    expect(pack(setHidden(l, 'saves', false), h).top).toEqual(pack(DEFAULT_LAYOUT, h).top)
  })
  it('mends saved layouts that are missing sections or make no sense', () => {
    const l = cleanLayout({ items: [{ id: 'hp', x: 99, w: 1, h: 3 }, { id: 'gone', x: 0, w: 4 }, { id: 'hp', x: 0, w: 9 }, { id: 'ac', x: NaN, w: 2 }], hidden: ['gone', 'speed'] })
    expect(l.items[0]).toEqual({ id: 'hp', x: 20, w: 4, h: 104 })
    expect(l.items.map((i) => i.id).sort()).toEqual(SHEET_SECTIONS.map((s) => s.id).sort())
    expect(l.hidden).toEqual(['speed'])
    expect(cleanLayout(undefined)).toBe(DEFAULT_LAYOUT)
    expect(cleanLayout({} as SheetLayout)).toBe(DEFAULT_LAYOUT)
  })
  it('is a display setting, and two computers\' layouts are never mixed', () => {
    expect(pick({ sheetLayout: DEFAULT_LAYOUT }, 'display')).toEqual({ sheetLayout: DEFAULT_LAYOUT })
    const a = step(DEFAULT_LAYOUT, 'senses', -1), b = setHidden(DEFAULT_LAYOUT, 'ac', true)
    expect(merge({ sheetLayout: DEFAULT_LAYOUT }, { sheetLayout: a }, { sheetLayout: b }).value.sheetLayout).toEqual(a)
  })
  it.each(TEMPLATES)('the $name template has every section, in places it allows', ({ layout }) => {
    expect(layout.items.map((i) => i.id).sort()).toEqual(SHEET_SECTIONS.map((s) => s.id).sort())
    expect(cleanLayout(layout)).toEqual(layout)
    expect(clash(layout)).toEqual([])
  })
  it('keeps your own layout when you pick a template', () => {
    const [, a, b] = TEMPLATES, own = step(DEFAULT_LAYOUT, 'senses', -1)
    expect(switchTo(DEFAULT_LAYOUT, a.layout).mine).toBeUndefined()
    const once = switchTo(own, a.layout), twice = cleanLayout(switchTo(once, b.layout))
    expect(templateOf(twice)).toBe(b)
    expect(twice.mine).toEqual([own])
    // moving something afterwards doesn't lose it either
    const changed = setHidden(twice, 'ac', true)
    expect(changed.mine).toEqual([own])
    expect(switchTo(changed, a.layout).mine).toEqual([{ items: changed.items, hidden: ['ac'] }, own])
    // and going back to it keeps the changed one
    expect(switchTo(changed, own)).toEqual({ ...own, mine: [{ items: changed.items, hidden: ['ac'] }] })
  })
  const set = (l: SheetLayout, id: string, p: object): SheetLayout => ({ ...l, items: l.items.map((i) => (i.id === id ? { ...i, ...p } : i)) })
  it('knows what each section does when it is full', () => {
    const of = (id: string, p: object = {}) => fullOf({ ...at(DEFAULT_LAYOUT, id), ...p })
    expect([of('tabs'), of('tabs', { h: 400 }), of('tabs', { h: 400, full: 'grow' })]).toEqual(['grow', 'scroll', 'grow'])
    expect([of('conditions'), of('conditions', { full: 'grow' }), of('hp', { h: 300, full: 'scroll' })]).toEqual(['scroll', 'grow', 'grow'])
    expect(at(cleanLayout(set(DEFAULT_LAYOUT, 'tabs', { h: 400, full: 'grow' })), 'tabs')).toEqual({ id: 'tabs', x: 11, w: 13, h: 400, full: 'grow' })
  })
  it('keeps one section as tall as another, however tall that is', () => {
    const l = cleanLayout(set(DEFAULT_LAYOUT, 'tabs', { h: 500, hAs: 'skills' })), tabs = at(l, 'tabs')
    expect(givenHeight(l, tabs, () => 777)).toBe(777)
    // on its own height while the other one is hidden
    expect(givenHeight(setHidden(l, 'skills', true), tabs, () => 777)).toBe(500)
    // and never in a circle
    const loop = set(set(l, 'skills', { hAs: 'saves' }), 'saves', { hAs: 'tabs' })
    expect(['tabs', 'skills', 'saves'].map((id) => heightFrom(loop, at(loop, id)))).toEqual([undefined, undefined, undefined])
    expect(at(cleanLayout(set(DEFAULT_LAYOUT, 'tabs', { hAs: 'gone' })), 'tabs').hAs).toBeUndefined()
  })
  it('matches a width to a section above or beside', () => {
    expect(matchWidth(DEFAULT_LAYOUT, 'tabs', 'head')).toMatchObject({ x: 0, w: 24 })
    expect(matchWidth(DEFAULT_LAYOUT, 'conditions', 'defenses')).toMatchObject({ x: 19, w: 4 })
    // the other one is to the right, so the right edge stays
    expect(matchWidth(DEFAULT_LAYOUT, 'skills', 'defenses')).toMatchObject({ x: 6, w: 5 })
  })
  it('finds what is next to a section', () => {
    const side = Object.fromEntries(around(DEFAULT_LAYOUT, 'skills', h).map((o) => [o.id, o.side]))
    expect(side).toMatchObject({ abilities: 'above', saves: 'left', senses: 'left', tabs: 'right', initiative: 'right', head: 'other', hp: 'other' })
  })
  it('keeps rows of ability scores even', () => {
    expect([600, 500, 300, 200, 100].map((w) => evenCols(6, w, 78, 7))).toEqual([6, 3, 3, 2, 1])
  })
})
