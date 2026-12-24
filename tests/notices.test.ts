import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { dismiss, grouped, hold, notices, notify } from '../src/notices'

const n = (text: string, group?: string) => ({ tray: 'party' as const, kind: 'items', text, group }), texts = () => notices().map((x) => x.text)
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { hold('party', false); dismiss(notices().map((x) => x.id)); vi.useRealTimers() })

it('puts the newest first, and each goes after its time', () => {
  notify([n('a')], 5000); vi.advanceTimersByTime(2000); notify([n('b')], 5000)
  expect(texts()).toEqual(['b', 'a'])
  vi.advanceTimersByTime(3000); expect(texts()).toEqual(['b'])
  vi.advanceTimersByTime(2000); expect(texts()).toEqual([])
})
it('waits while being read, also for ones that come in meanwhile', () => {
  notify([n('a')], 5000); vi.advanceTimersByTime(1000); hold('party', true); notify([n('b')], 5000)
  vi.advanceTimersByTime(60_000); expect(texts()).toEqual(['b', 'a'])
  hold('party', false); vi.advanceTimersByTime(4000); expect(texts()).toEqual(['b'])
})
it('keeps what is about to go a little longer after reading', () => {
  notify([n('a')], 5000); vi.advanceTimersByTime(4900); hold('party', true); hold('party', false)
  vi.advanceTimersByTime(2000); expect(texts()).toEqual(['a']); vi.advanceTimersByTime(600); expect(texts()).toEqual([])
})
it("doesn't show the same one twice, or more than 30", () => {
  notify([{ ...n('a'), id: 'x' }]); notify([{ ...n('a'), id: 'x' }]); expect(texts()).toEqual(['a'])
  notify(Array.from({ length: 40 }, (_, i) => n(String(i)))); expect(notices()).toHaveLength(30)
})
it('groups by kind unless told otherwise, each group where its newest is', () => {
  notify([n('a')]); notify([n('r', 'roll:Vex')]); notify([n('b')])
  expect(grouped(notices()).map((g) => g.map((x) => x.text))).toEqual([['b', 'a'], ['r']])
})
