import { describe, expect, it } from 'vitest'
import { isPartys, partysToPersonal, tagsAs, withoutPartys } from '../src/engine/questKinds'
import type { Character, Quest } from '../src/engine/types'

const q = (id: string, tags?: string[], more: Partial<Quest> = {}): Quest => ({ id, name: id, objectives: [], status: 'active', ...(tags && { tags }), ...more })
const char = { quests: [q('main', ['Main', 'Urgent']), q('own', ['Personal'], { links: [{ id: 'main' }, { id: 'bare', required: true }] }), q('bare'), q('done', ['Side'], { status: 'done' }), q('old', ['Personal'], { parent: 'main' })] } as Character

describe('main, side and personal quests', () => {
  it('counts only main and side quests as the party\'s', () => expect(char.quests!.filter(isPartys).map((x) => x.id)).toEqual(['main', 'done']))
  it('takes them off a character, with the links to them, and leaves the rest', () => {
    const c = withoutPartys(char)
    expect(c.quests!.map((x) => x.id)).toEqual(['own', 'bare', 'old'])
    expect(c.quests![0].links).toEqual([{ id: 'bare', required: true }])
    expect(c.quests![2]).toMatchObject({ links: [] }); expect(c.quests![2].parent).toBeUndefined()
    const none = { quests: [q('bare')] } as Character
    expect(withoutPartys(none)).toBe(none)
  })
  it('makes them personal without losing any', () => {
    const c = partysToPersonal(char)
    expect(c.quests).toHaveLength(5); expect(c.quests!.some(isPartys)).toBe(false)
    expect(c.quests![0].tags).toEqual(['Personal', 'Urgent'])
  })
  it('gives a party quest one of main or side', () => {
    expect(tagsAs(q('a', ['Personal', 'X']), 'party')).toEqual(['Main', 'X'])
    expect(tagsAs(q('a', ['Main', 'X']), 'party', 'Side')).toEqual(['Side', 'X'])
    expect(tagsAs(q('a', ['Side']), 'party')).toEqual(['Side'])
  })
})
