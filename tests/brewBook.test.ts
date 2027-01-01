import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { bookFile, bookForm, bookOf, emptyBook } from '../src/engine/brew/book'
import { homebrewEntries, withBook, withBookRenamed } from '../src/engine/homebrew'
import { buildRegistry } from '../src/engine/loader'

const book = bookFile(bookOf({ ...emptyBook(), name: 'Ash Tales', version: '1.2', description: 'Fire things.' }))
const feat = 'kind: feat\nname: Ember\nversion: "0.3"\nbook: Ash Tales\ndescription: Warm.\n---\nkind: feat\nname: Loose\ndescription: In no book.\n'

describe('homebrew books', () => {
  it('is a book the app knows, with its version and a short name made up', () => {
    const r = buildRegistry([{ name: 'book.yaml', text: book }])
    expect(r.errors).toEqual([])
    expect(r.rules.books?.find((b) => b.name === 'Ash Tales')).toMatchObject({ abbr: 'AT', version: '1.2', description: 'Fire things.' })
    expect(bookForm(parse(book))).toMatchObject({ name: 'Ash Tales', version: '1.2', description: 'Fire things.' })
  })
  it('lists each book on its own, and what is in each, with versions', () => {
    const other = bookFile(bookOf({ ...emptyBook(), name: 'Frost Tales' }))
    const e = homebrewEntries([{ name: 'book.yaml', text: book }, { name: 'b2.yaml', text: other }, { name: 'f.yaml', text: feat }])
    expect(e.map((x) => [x.key, x.name, x.book, x.version])).toEqual([
      ['rules:book-ash_tales', 'Ash Tales', undefined, '1.2'], ['rules:book-frost_tales', 'Frost Tales', undefined, undefined],
      ['feat:ember', 'Ember', 'Ash Tales', '0.3'], ['feat:loose', 'Loose', undefined, undefined]])
  })
  it('moves one thing into a book or out of it, and everything when a book is renamed', () => {
    const moved = withBook(feat, 'feat:loose', 'Ash Tales')
    expect(homebrewEntries([{ name: 'f.yaml', text: moved }]).map((x) => x.book)).toEqual(['Ash Tales', 'Ash Tales'])
    expect(homebrewEntries([{ name: 'f.yaml', text: withBook(moved, 'feat:ember', undefined) }]).map((x) => x.book)).toEqual([undefined, 'Ash Tales'])
    expect(homebrewEntries([{ name: 'f.yaml', text: withBookRenamed(moved, 'Ash Tales', 'Ember Tales') }]).map((x) => x.book)).toEqual(['Ember Tales', 'Ember Tales'])
    expect(withBookRenamed(feat, 'Nope', 'X')).toBe(feat)
  })
})
