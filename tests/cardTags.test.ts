import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { conditionIcon } from '../src/ui/conditionIcons'
import { cardOf } from '../src/online/campaigns'
import { tagsOf } from '../src/online/cardTags'
import { newCharacter } from '../src/state'

const reg = buildRegistry()
const char = { ...newCharacter(reg.rules.abilities.map((a) => a.id)), conditions: ['prone'], exhaustion: 2, activeEffects: ['blessed', 'concentrating', 'helped:skill.athletics'], effectRounds: { blessed: 9 }, concentratingOn: { name: 'Bless' } } as unknown as Parameters<typeof cardOf>[0]

describe("what a party member's card says is on them", () => {
  const card = cardOf(char, reg), tags = tagsOf(card, reg)
  it('names each one without its time left, which is kept beside it', () => {
    expect(tags.find((t) => t.id === 'e:blessed')).toMatchObject({ name: 'Blessed', rounds: 9, condition: false })
    expect(tags.find((t) => t.id === 'e:concentrating')).toMatchObject({ on: 'Bless' })
    expect(tags.find((t) => t.id === 'c:prone')).toMatchObject({ name: 'Prone', condition: true })
  })
  it('takes the level out of Exhaustion', () => expect(tags.find((t) => t.id === 'c:exhaustion')).toMatchObject({ name: 'Exhaustion', level: 2 }))
  it('finds the same ones from an older card, which only has names', () => {
    const { tags: _, ...old } = card
    expect(tagsOf(old, reg).filter((t) => !t.name.startsWith('Helped')).map((t) => [t.id, t.level])).toEqual(tags.filter((t) => !t.name.startsWith('Helped')).map((t) => [t.id, t.level]))
  })
  it('shows a name it does not know as it is', () => expect(tagsOf({ ...card, conditions: ['Cursed'], effects: [], tags: undefined }, reg)).toEqual([{ id: undefined, name: 'Cursed', condition: true, level: undefined }]))
})

it("every condition and effect in the app's own content has an icon", () => {
  const ids = [...Object.values(reg.glossary).filter((g) => g.category === 'condition').map((g) => g.id.replace('condition:', 'c:')), ...(reg.rules.effects ?? []).map((e) => `e:${e.id}`)]
  expect(ids.filter((id) => !conditionIcon(id))).toEqual([])
  expect(conditionIcon('e:helped:skill.athletics')).toBe('helped')
})
