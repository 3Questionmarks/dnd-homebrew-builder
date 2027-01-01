import { useSyncExternalStore } from 'react'
import { RUNE_DEFAULT, type RuneStyle } from '../../engine/runes'

// Whether spells show their spell writing, and how it's drawn: the character's settings, set as the page draws
// (App.tsx), for every spell's picture to read.
let look: { on: boolean; style: RuneStyle } = { on: false, style: RUNE_DEFAULT }
const subs = new Set<() => void>()
export function setRuneLook(on: boolean, style: RuneStyle) {
  if (look.on === on && JSON.stringify(look.style) === JSON.stringify(style)) return
  look = { on, style }
  // told after the page has drawn, not while it draws
  queueMicrotask(() => subs.forEach((f) => f()))
}
export const useRuneLook = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => look)
