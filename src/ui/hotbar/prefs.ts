import { useSyncExternalStore } from 'react'

// Where the hotbar sits and how it looks on this screen. Kept in this browser, for every character.

export interface HotbarPrefs { /** what lasting spells let you do is open, on the hotbar and in the Spells tab */ going?: boolean; goingTab?: boolean; /** so is the stat block of the form you're in, on the hotbar and in Actions */ form?: boolean; formTab?: boolean; /** the menu of Extras is open */ extras?: boolean; /** where the panels it opens were moved to, and their size, in pixels: by panel (going, extras, form) */ panels?: Record<string, PanelAt>; /** its left edge and its bottom edge, as parts of the window; missing = the middle of the bottom */ x?: number; y?: number; /** how wide a square is, in pixels */ size: number; folded: boolean; locked: boolean; /** squares can be pressed with their keys */ keys: boolean }
/** A panel moved (x, y: its top left corner in the window) or made another size (w, h). */
export interface PanelAt { x?: number; y?: number; w?: number; h?: number }
export const SIZES = { least: 28, most: 64 }
const KEY = 'dndb.hotbar.v1', START: HotbarPrefs = { size: 42, folded: true, locked: false, keys: true }
const read = (): HotbarPrefs => { try { return { ...START, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return START } }
let now = read()
const subs = new Set<() => void>()
export function setHotbarPrefs(p: Partial<HotbarPrefs>) {
  now = { ...now, ...p }
  try { localStorage.setItem(KEY, JSON.stringify(now)) } catch { /* no storage: it lasts as long as the page */ }
  subs.forEach((f) => f())
}
/** As they are now, outside React. */
export const hotbarPrefs = () => now
export const useHotbarPrefs = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => now)

// where there's no room for it (the same width as in index.css)
const small = () => window.matchMedia?.('(max-width: 760px)')
export const useSmall = () => useSyncExternalStore((f) => { const q = small(); q?.addEventListener('change', f); return () => q?.removeEventListener('change', f) }, () => !!small()?.matches)
