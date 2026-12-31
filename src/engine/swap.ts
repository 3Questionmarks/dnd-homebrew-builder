// Picks that can only be swapped now and then: one after each Long Rest, or one each time the character gains a level.
import type { Character, Choice } from './types'

/** Why a pick of this choice can't be swapped for another now, or '' */
export function swapLock(c: Character, choice: Choice, key: string): string {
  const was = c.settings?.swapped?.[key]
  if (!choice.swap || !was) return ''
  if (choice.swap === 'long') return (c.settings?.longRests ?? 0) > was.rest ? '' : 'Can be swapped again after a Long Rest'
  return c.level > was.level ? '' : 'Can be swapped again at the next level'
}

/** A pick that was there and now isn't is a swap: it's written down, for the next one to wait */
export function noteSwap(c: Character, choice: Choice, key: string, was: string[], now: string[]): Character {
  if (!choice.swap || !was.some((x) => !now.includes(x))) return c
  return { ...c, settings: { ...c.settings, swapped: { ...c.settings?.swapped, [key]: { rest: c.settings?.longRests ?? 0, level: c.level } } } }
}
