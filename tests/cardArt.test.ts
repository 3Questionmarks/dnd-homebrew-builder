import { expect, it } from 'vitest'
import { allCards } from '../src/engine/deck'
import { buildRegistry } from '../src/engine/loader'
import { BACK, cardInName } from '../src/ui/cardArt'

const cards = [...allCards(buildRegistry([])).slice(0, 44).map((i) => ({ key: i.card!.icon, title: i.card!.title })), { key: BACK, title: 'Back' }]

it('a picture goes to the card its file is named after', () => {
  const of = (f: string) => cardInName(f, cards)
  for (const c of cards) for (const f of [`${c.title}.png`, `The ${c.title}.jpg`, `03_${c.title.toLowerCase()}_final2.webp`, `DeckOfManyThings-${c.title}.png`]) expect(of(f), f).toBe(c.key)
  expect(of('thevoidcard.jpg')).toBe('cardVoid'); expect(of('Fate.png')).toBe('cardFates')
  for (const f of ['IMG_2041.jpg', '7.png', 'sunset.jpg', 'monkey.png']) expect(of(f), f).toBeUndefined()
})
