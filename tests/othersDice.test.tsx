// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import type { Campaign, PartyEvent } from '../src/online/campaigns'
import { diceKey, rollsToShow } from '../src/online/party'
import { OthersDice } from '../src/ui/OthersDice'

const now = Date.parse('2026-12-26T12:00:00Z')
const member = (character: string, folder: string, name: string, player: string, mine = false) => ({ character, folder, name, player, mine })
const camp = { id: 'c1', is_dm: false, dm: 'Dana', members: [member('p1', 'me', 'Vex', 'ann', true), member('p2', 'bob', 'Tomas', 'bobby')] } as unknown as Campaign
const event = (more: object) => ({ kind: 'roll', character: 'p2', name: 'Tomas', who: 'bobby', text: 'Attack', data: { result: 5, detail: 'd6\nd6[5]' }, private: false, mine: false, at: new Date(now - 5000).toISOString(), ...more }) as unknown as PartyEvent
const shown = (e: PartyEvent[], off: string[] = []) => rollsToShow(camp, e, off, now).map((r) => r.who)

it("shows others' open rolls, oldest first", () => expect(shown([event({ character: null, name: null, who: 'Dana' }), event({})])).toEqual(['Tomas', 'Dana']))
it('leaves out private, old, own and other news', () => expect(shown([event({ private: true }), event({ at: new Date(now - 120000).toISOString() }), event({ mine: true }), event({ kind: 'damage' }), event({ data: null })])).toEqual([]))
it('leaves out the players switched off, and the DM on their own', () => {
  const both = [event({}), event({ character: null, name: null, who: 'Dana' })]
  expect(shown(both, [diceKey('c1', 'bob')])).toEqual(['Dana']); expect(shown(both, [diceKey('c1')])).toEqual(['Tomas']); expect(shown(both, [diceKey('c2')])).toHaveLength(2)
})
it('has a switch for each other player and the DM, which is remembered', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const el = document.createElement('div'), root = createRoot(el)
  await act(async () => root.render(<OthersDice campaign={camp} />))
  const all = [...el.querySelectorAll<HTMLButtonElement>('.switch')]
  expect(all.map((b) => b.getAttribute('aria-label'))).toEqual(["Show Dana's dice", "Show bobby's dice"])
  await act(async () => all[1].click())
  expect(all.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false'])
  expect(JSON.parse(localStorage.getItem('dndb.party.prefs')!).noDice).toEqual(['c1/bob'])
  await act(async () => root.unmount())
})
