// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { HourButtons } from '../src/ui/HourButtons'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

function open(left: number) {
  const went: (number | null)[] = [], el = document.createElement('div')
  act(() => createRoot(el).render(createElement(HourButtons, { left, go: (h) => { went.push(h) } })))
  const box = el.querySelector('input')!, skip = () => [...el.querySelectorAll('button')].find((b) => b.textContent!.startsWith('Skip'))!
  const type = (v: string) => act(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, v); box.dispatchEvent(new Event('input', { bubbles: true })) })
  return { went, box, skip, type, press: () => act(() => skip().click()) }
}

it('skips as many hours as you type', () => {
  const r = open(48)
  r.type('13'); r.press()
  act(() => { r.box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })) })
  expect(r.went).toEqual([13, 13])
})

it('takes only whole hours, up to the end of the rest', () => {
  const r = open(6)
  for (const v of ['', '0', '-3']) { r.type(v); expect(r.skip().disabled).toBe(true) }
  r.type('2.7'); r.press()
  r.type('20'); expect(r.box.value).toBe('6'); r.press()
  expect(r.went).toEqual([2, null])
})

it("leaves the last part of an hour to Finish", () => {
  const r = open(5.5)
  r.type('9'); r.press()
  expect(r.went).toEqual([5])
})
