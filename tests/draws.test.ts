import { expect, it } from 'vitest'
import { applyCard, declare, drawCard } from '../src/engine/deck'
import { passTime } from '../src/engine/clock'
import { buildRegistry } from '../src/engine/loader'
import type { Character, DeckCard } from '../src/engine/types'
import { cardOf, type Campaign, type Member } from '../src/online/campaigns'
import { othersDraws, shownCard } from '../src/online/draws'
import { waitingFor } from '../src/sound/party'
import { newCharacter } from '../src/state'

const reg = buildRegistry([]), own = { title: 'My card', text: 'x'.repeat(1000) }
const make = (deck: DeckCard[]): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), id: 'me', ownRules: true, level: 5, clock: { day: 0, sec: 0 }, inventory: [{ uid: 'd', itemId: 'deck_of_many_things', qty: 1, deck }] })
const camp = (c: Character, mine: boolean) => ({ id: 'c', members: [{ character: 'k', name: 'Kira', mine, card: cardOf(c, reg) } as unknown as Member] }) as unknown as Campaign

it("shows a draw to the others, and not the deck's other cards", () => {
  const c = drawCard(declare(make([{ id: 'card_sun' }, { id: 'card_void' }]), reg, 'd', 3, 'x'), reg, () => 1), card = cardOf(c, reg)
  expect(card.draw).toMatchObject({ id: 'x', declared: 3, left: 2, n: 1, cards: [{ id: 'card_sun', title: 'Sun' }] })
  expect(JSON.stringify(card)).not.toMatch(/void/i)
  expect(othersDraws(camp(c, false))).toHaveLength(1); expect(othersDraws(camp(c, true))).toEqual([])
  expect([...waitingFor([camp(c, false)]).keys()]).toEqual(['draw x']); expect(waitingFor([camp(c, true)]).size).toBe(0)
})
it('fits on the card with as many as can be drawn, and goes away a while after', () => {
  let c = declare(make([{ id: 'own_1', own }]), reg, 'd', 50, 'x')
  for (let i = 0; i < 50; i++) c = applyCard(drawCard(c, reg, () => 1), reg, i, {}, 'n')
  const d = cardOf(c, reg).draw!
  expect(d).toMatchObject({ n: 50, over: true }); expect(d.cards).toHaveLength(12); expect(new TextEncoder().encode(JSON.stringify(cardOf(c, reg))).length).toBeLessThan(20000)
  expect(shownCard(reg, d.cards[0]).title).toBe('My card')
  expect(cardOf(passTime(c, 3600, reg), reg).draw).toBeUndefined()
})
