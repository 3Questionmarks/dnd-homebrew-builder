import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { follow } from '../src/ui/follow'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })
it('passes on the first at once, then a few a second, and ends on the last', () => {
  const got: number[] = [], done = vi.fn(), f = follow<number>((v) => got.push(v), done)
  for (let i = 0; i < 50; i++) { f.set(i); vi.advanceTimersByTime(10) }
  vi.runAllTimers()
  expect(got[0]).toBe(0); expect(got.at(-1)).toBe(49); expect(got.length).toBeLessThan(12); expect(done).toHaveBeenCalledOnce()
  f.set(50); expect(got.at(-1)).toBe(50)
})
it('gives way more when each takes long', () => {
  const at: number[] = []
  const slow = follow<number>(() => { at.push(performance.now()); const t = performance.now(); vi.spyOn(performance, 'now').mockReturnValueOnce(t + 300) }, () => {})
  slow.set(1); slow.set(2); vi.advanceTimersByTime(250); expect(at).toHaveLength(1); vi.advanceTimersByTime(100); expect(at).toHaveLength(2)
})
it('passes on what is waiting when asked, once', () => {
  const got: number[] = [], f = follow<number>((v) => got.push(v), () => {})
  f.set(1); f.set(2); f.flush(); vi.runAllTimers(); expect(got).toEqual([1, 2])
})
