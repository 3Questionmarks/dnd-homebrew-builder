import { expect, it } from 'vitest'
import { tumble } from '../src/dice3d/tumble'
import { EFFECTS } from '../src/engine/diceLook'
import type { Campaign } from '../src/online/campaigns'
import { recorded } from '../src/sound'
import { SOUND_CREDITS } from '../src/sound/credits'
import { knocks } from '../src/sound/dice'
import { waitingFor } from '../src/sound/party'

it('has a file for every sound and a credit for every file', () => {
  expect(recorded.toSorted()).toEqual(Object.keys(SOUND_CREDITS).toSorted())
  for (const e of EFFECTS) expect(recorded).toContain(e)
})

it('knocks when the dice hit something, within the throw', () => {
  for (let n = 0; n < 20; n++) {
    const t = tumble([{ sides: 20, spot: 3 }, { sides: 6, spot: 1 }], { x: 10, y: 6 }), k = knocks(t.hits, 1 / 60, 2)
    expect(k.length).toBeGreaterThan(1)
    for (const h of t.hits) { expect(h.step).toBeGreaterThan(0); expect(h.step).toBeLessThanOrEqual(t.steps); expect(h.force).toBeGreaterThanOrEqual(0) }
    // a throw starts in the air and comes down hard
    expect(Math.max(...k.map((x) => x.gain))).toBeGreaterThan(0.3)
  }
})
it("keeps a handful from being a racket, and others' dice quieter", () => {
  const hits = Array.from({ length: 200 }, (_, i) => ({ die: i % 40, step: i, force: 1 + (i % 25) }))
  const own = knocks(hits, 0.01, 40), theirs = knocks(hits, 0.01, 40, true)
  expect(own).toHaveLength(28); expect(theirs).toHaveLength(14)
  expect(own.map((k) => k.at)).toEqual(own.map((k) => k.at).toSorted((a, b) => a - b))
  expect(Math.max(...theirs.map((k) => k.gain))).toBeLessThan(Math.max(...own.map((k) => k.gain)) / 2)
})

const camp = (more: object) => ({ id: 'c', members: [{ character: 'me', mine: true }, { character: 'you', mine: false }], ...more }) as unknown as Campaign
const fight = (who: string | null, ordered = true) => camp({ fights: [{ id: 'f', round: 2, ordered, entries: [{ id: 'e', character: who, state: 'acting' }] }] })
it("says it's this player's turn, not anyone else's", () => {
  expect([...waitingFor([fight('me')])]).toEqual([['turn f 2 e', 'turn']])
  for (const c of [fight('you'), fight(null), fight('me', false)]) expect(waitingFor([c]).size).toBe(0)
})
it('says when a roll or rest waits for an answer', () => {
  const answers = [{ character: 'me', state: 'asked' }, { character: 'you', state: 'asked' }]
  expect([...waitingFor([camp({ checks: [{ id: 'k', answers }], rests: [{ id: 'r', done: 0, answers }] })], ['g']).values()]).toEqual(['notice', 'ask', 'ask'])
  expect(waitingFor([camp({ checks: [{ id: 'k', answers: [{ character: 'me', state: 'rolled' }] }], rests: [{ id: 'r', done: 3, answers }] })]).size).toBe(0)
})
