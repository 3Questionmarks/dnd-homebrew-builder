// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { allRules } from '../src/engine/campaignRules'
import { homebrewEntries } from '../src/engine/homebrew'
import { buildRegistry, type LocalFile } from '../src/engine/loader'
import { settingsOf } from '../src/engine/settings'
import { makeTemplate } from '../src/engine/templates'
import type { Character, Registry } from '../src/engine/types'
import { getStored, setStored } from '../src/state'
import { TemplatesCard } from '../src/ui/Templates'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const st = (s: object, reg: Registry) => settingsOf({ settings: s, ownRules: true, ownDisplay: true } as unknown as Character, reg)

it("a player's template can't add homebrew to the campaign their character is in", async () => {
  const files = [{ name: 'a.yaml', text: 'kind: rules\noptions:\n  - { id: gritty, name: Gritty wounds, default: false }' }], theirs = buildRegistry(files)
  setStored('templates', [makeTemplate('t', 'House', st({ hpMode: 'rolled', options: { gritty: true, encumbrance: 'none' } }, theirs), allRules(theirs), theirs, undefined, homebrewEntries(files))], [])
  const reg: Registry = { ...buildRegistry(), campaign: { name: 'Curse', values: {}, required: ['hp'] } }, apply = vi.fn()
  const el = document.createElement('div')
  act(() => createRoot(el).render(createElement(TemplatesCard, { reg, st: st({}, reg), locked: ['hp'], apply })))
  const press = async (text: string) => { await act(async () => { [...el.querySelectorAll('button')].find((b) => b.textContent === text)!.click() }) }
  await press('Use')
  expect(el.textContent).toContain('for the DM to approve')
  expect(el.textContent).toContain("homebrew they come from isn't here: Gritty wounds")
  await press('Use these rules')
  expect(getStored<LocalFile[]>('homebrew', []).map((f) => f.name)).toEqual(['House.yaml']) // their own
  expect(apply.mock.calls[0][0]).toMatchObject({ hpMode: 'fixed', options: { encumbrance: 'none' } })
  expect(apply.mock.calls[0][0].options).not.toHaveProperty('gritty')
})
