import { describe, expect, it } from 'vitest'
import { sameName, wordFor } from '../src/ui/sameName'

describe('typing a name to confirm', () => {
  it('takes the name, whatever the capitals, spaces and quotes', () => {
    expect(sameName('New Character', 'New Character')).toBe(true)
    expect(sameName(' new  character ', 'New Character')).toBe(true)
    expect(sameName('Bell’s Keep', "Bell's Keep")).toBe(true)
  })
  it('refuses anything else', () => {
    expect(sameName('', 'New Character')).toBe(false)
    expect(sameName('New Charact', 'New Character')).toBe(false)
  })
  it('asks for "delete" when there is no name', () => {
    expect(wordFor('  ')).toBe('delete')
    expect(sameName('', '  ')).toBe(false)
    expect(sameName('Delete', '')).toBe(true)
  })
})
