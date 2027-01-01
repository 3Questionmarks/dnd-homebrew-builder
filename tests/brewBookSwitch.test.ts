import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { booksIn, entryOn, setBook, setEntry, setKind, shown, sourcesOf } from '../src/engine/sources'

const files = [
  { name: 'book-ash-tales.yaml', text: 'kind: rules\nbooks:\n  - name: Ash Tales\n    abbr: AT\n' },
  { name: 'a.yaml', text: 'kind: feat\nname: Ash Step\nbook: Ash Tales\ncategory: general\n' },
  { name: 'b.yaml', text: 'kind: spell\nname: Ash Bolt\nbook: Ash Tales\nlevel: 1\nschool: evocation\n' },
  { name: 'c.yaml', text: 'kind: feat\nname: Loose Feat\ncategory: general\n' },
]
const added = (off: string[] = []) => sourcesOf(buildRegistry(files, off), buildRegistry())[0]

describe('switching a homebrew book', () => {
  it('lists each book with what is in it', () => {
    expect(booksIn(added()).map((b) => [b.book, b.entries.map((e) => e.name).sort()])).toEqual([['Ash Tales', ['Ash Bolt', 'Ash Step']]])
  })
  it('switches off all of it, and what is added to it later, but nothing else', () => {
    const s = added(), off = setBook([], s, 'Ash Tales', false)
    expect(off).toEqual(['book:Ash Tales'])
    const r = buildRegistry([...files, { name: 'd.yaml', text: 'kind: feat\nname: Ash Later\nbook: Ash Tales\ncategory: general\n' }], off)
    expect([r.feats.ash_step.switchedOff, r.spells.ash_bolt.switchedOff, r.feats.ash_later.switchedOff, !!r.feats.loose_feat.switchedOff]).toEqual([true, true, true, false])
    expect(r.rules.books?.some((b) => b.name === 'Ash Tales')).toBe(true)
    expect(shown(off, s, booksIn(s)[0].entries)).toBe('off')
  })
  it('switched back on, all of it is on', () => {
    const s = added(), e = s.entries.find((x) => x.name === 'Ash Step')!
    const off = setBook(setEntry([], s, e, false), s, 'Ash Tales', false)
    expect(setBook(off, s, 'Ash Tales', true)).toEqual([])
  })
  it('one thing or one kind switched on leaves the rest of the book off', () => {
    const s = added(), off = setBook([], s, 'Ash Tales', false), step = s.entries.find((x) => x.name === 'Ash Step')!, bolt = s.entries.find((x) => x.name === 'Ash Bolt')!
    const one = setEntry(off, s, step, true)
    expect([entryOn(one, s, step), entryOn(one, s, bolt)]).toEqual([true, false])
    const feats = setKind(off, s, 'feat', true)
    expect([entryOn(feats, s, step), entryOn(feats, s, bolt)]).toEqual([true, false])
  })
})
