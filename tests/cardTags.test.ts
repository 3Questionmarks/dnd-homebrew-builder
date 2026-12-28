import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { conditionIcon, effectIcon } from '../src/ui/conditionIcons'
import { cardOf } from '../src/online/campaigns'
import { allCards } from '../src/engine/deck'
import { effectDef } from '../src/engine/effects'
import { powersOf, usedId } from '../src/engine/powers'
import { tagsOf } from '../src/online/cardTags'
import { tipParts } from '../src/ui/tipText'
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

it("every effect a card leaves shows its card's icon, for the party too", () => {
  const left = allCards(reg).flatMap((it) => powersOf(it).filter((p) => p.consumes || p.during).map((p) => ({ it, id: usedId(it, p) })))
  expect(new Set(left.map((x) => x.it.id)).size).toBe(154)
  expect(left.filter(({ it, id }) => conditionIcon(`e:${id}`, effectDef(reg, id)?.icon) !== it.card!.icon).map((x) => x.id)).toEqual([])
  const tag = tagsOf(cardOf({ ...char, activeEffects: ['used:use_card~fire:more_elemental'] }, reg), reg).find((t) => !t.condition)!
  expect(effectDef(reg, tag.id!.slice(2))?.icon).toBe('cardElemental')
})

it("the caster's side of a spell shows an icon, whichever spell it is", () => {
  expect(effectIcon(reg, 'caster:haste@3')).toBe('hasted')
  expect(effectIcon(reg, 'caster:polymorph@4')).toBe('spTransmutation')
  expect(effectIcon(reg, 'caster:charm_person@1#2')).toBe('charmed')
  expect(Object.keys(reg.spells).filter((id) => !conditionIcon(`e:caster:${id}@1`, effectIcon(reg, `caster:${id}@1`)))).toEqual([])
  // one only this character has: its icon on their own sheet, its name for the party
  const mine = { ...char, settings: { spells: { list: [{ id: 'z', custom: { name: 'Frost', level: 2, damage: '3d6 cold' } }] } } } as unknown as typeof char
  expect(effectIcon(reg, 'caster:own_z~Frost@2', mine)).toBe('spCold')
  expect(effectIcon(reg, 'caster:own_z~Frost@2')).toBeUndefined()
})

it('no hover text shows its marks, and a card in effect only says what it does', () => {
  const used = Object.values(reg.items).flatMap((it) => powersOf(it).filter((p) => p.consumes || p.during).map((p) => effectDef(reg, usedId(it, p))?.description))
  const texts = [...used, ...(reg.rules.effects ?? []).map((e) => e.description), ...Object.values(reg.glossary).map((g) => g.description)].filter((t) => t !== undefined)
  expect(texts.length).toBeGreaterThan(250)
  expect(texts.flatMap((t) => t.split('\n')).map((l) => tipParts(l).map((p) => p.text).join('')).filter((l) => /\*\*|\[\/?\w+(=[^\]]*)?\]|[{}]/.test(l))).toEqual([])
  expect(tipParts('**Donjon.** You have [c]Incapacitated[/c], {level|your level} times.')).toEqual([{ text: 'Donjon.', as: 'strong' }, { text: ' You have ' }, { text: 'Incapacitated', as: 'kw' }, { text: ', ' }, { text: 'your level' }, { text: ' times.' }])
  expect(effectDef(reg, 'used:use_card:lesser_donjon')?.description).toMatch(/^You vanish/)
  expect(effectDef(reg, 'used:sprout_wings:fewer_celestial')?.description).toMatch(/^You sprout wings/)
  expect(used.filter((t) => t?.includes('you hold up the card'))).toEqual([])
})
