// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import type { Character } from '../src/engine/types'
import { newCharacter } from '../src/state'
import { SettingsTab, settingsPart, type SettingsPart } from '../src/ui/SettingsTab'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const reg = buildRegistry()
const GIFTS = 'Items and coins from other players', ROLLING = 'Roll straight away'

it('keeps rolling and gift settings in Gameplay, not Display', () => {
  let char: Character = { ...newCharacter(reg.rules.abilities.map((a) => a.id)), ownDisplay: true }
  const el = document.createElement('div'), root = createRoot(el), opened: SettingsPart[] = []
  const show = (mode: SettingsPart) => act(() => root.render(createElement(SettingsTab, {
    mode, char, reg, fullReg: reg, comp: compute(char, reg), update: (fn) => { char = fn(char) }, draft: null, setDraft: () => {}, setPart: (p) => opened.push(p),
  })))
  const press = (name: string) => act(() => [...el.querySelectorAll('button')].find((b) => b.textContent === name)!.click())

  show('cosmetic')
  expect(el.textContent).not.toContain(GIFTS)
  expect(el.textContent).not.toContain(ROLLING)
  press('Gameplay')
  expect(opened).toEqual(['play'])

  show('play')
  expect(el.textContent).toContain(GIFTS)
  expect(el.textContent).toContain(ROLLING)
  expect(el.textContent).not.toContain('Background picture')
  press('Accept it')
  expect(char.settings?.gifts?.mode).toBe('auto')
})

it('opens Display for an address with no menu, or one it does not know', () => {
  expect([undefined, 'play', 'nope'].map(settingsPart)).toEqual(['cosmetic', 'play', 'cosmetic'])
})
