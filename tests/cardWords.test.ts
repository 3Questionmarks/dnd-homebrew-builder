import { expect, it } from 'vitest'
import { allCards } from '../src/engine/deck'
import { buildRegistry } from '../src/engine/loader'
import { sentencesOf, wordsOf } from '../src/ui/CardWords'

it("a card's text comes a sentence at a time, with nothing lost", () => {
  for (const i of allCards(buildRegistry([]))) expect(sentencesOf(i.card!.text).map((s) => wordsOf(s).map((w) => w.text).join(' ')).join(' '), i.name).toBe(i.card!.text.replace(/\s+/g, ' ').trim())
  expect(sentencesOf('It is lost. If you have one (see chapter 8), it goes.')).toHaveLength(2)
})
it('colours what matters', () => {
  const of = (s: string) => wordsOf(s).filter((w) => w.tone).map((w) => `${w.tone}: ${w.text}`)
  expect(of('You have [r]Disadvantage[/r] on D20 Tests for the next 72 hours.')).toEqual(['bad: [r]Disadvantage[/r]', 'amount: 72', 'amount: hours.'])
  expect(of('If you have a Bastion (see chapter 8), it is destroyed.')).toEqual(['bad: destroyed.'])
  expect(of('You gain 10 [r]Temporary Hit Points[/r].')).toEqual(['good: You', 'good: gain', 'amount: 10', 'good: [r]Temporary Hit Points[/r].'])
  expect(of('You take a −2 penalty to saving throws.')).toEqual(['amount: −2', 'bad: penalty'])
})
