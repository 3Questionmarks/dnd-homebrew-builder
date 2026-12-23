// @vitest-environment jsdom
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import type { Character, CharacterSettings, Registry } from '../src/engine/types'
import { newCharacter } from '../src/state'
import { SettingsTab } from '../src/ui/SettingsTab'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const plain = buildRegistry()
const settings = { hpMode: 'manual', options: { coinWeight: true, encumbrance: 'none' } } as unknown as CharacterSettings
const char: Character = { ...newCharacter(plain.rules.abilities.map((a) => a.id)), ownRules: true, settings }

/** The rules page, and what's in its unsaved changes. */
function open(reg: Registry, more: object = {}) {
  let draft: CharacterSettings | null = null
  const Page = () => {
    const [d, setD] = useState<CharacterSettings | null>(null)
    draft = d
    return createElement(SettingsTab, { mode: 'rules', char, reg, fullReg: reg, comp: compute(char, reg), update: () => {}, draft: d, setDraft: setD, ...more })
  }
  const el = document.createElement('div')
  act(() => createRoot(el).render(createElement(Page)))
  const button = (title: string) => el.querySelector<HTMLButtonElement>(`[aria-label="Reset ${title}"]`)!
  return { button, press: (title: string) => { act(() => button(title).click()); return draft! } }
}

it("resets one card's rules and leaves the others alone", () => {
  const page = open(plain)
  expect(page.button('advancement').disabled).toBe(true)
  expect(page.press('carrying')).toMatchObject({ hpMode: 'manual', options: { coinWeight: false, encumbrance: 'standard' } })
  expect(page.button('carrying').disabled).toBe(true)
  expect(page.press('hit point type').hpMode).toBe('fixed')
})

it('does not touch rules the campaign has locked, but lets the DM reset them', () => {
  const reg = { ...plain, campaign: { name: 'Curse', values: settings, required: ['option.encumbrance', 'hp'] } }
  const player = open(reg)
  expect(player.button('hit point type').disabled).toBe(true)
  expect(player.press('carrying').options).toMatchObject({ coinWeight: false, encumbrance: 'none' })
  const dm = open(plain, { standalone: true, required: ['option.encumbrance', 'hp'], setRequired: () => {} })
  expect(dm.press('carrying').options.encumbrance).toBe('standard')
  expect(dm.press('hit point type').hpMode).toBe('fixed')
})
