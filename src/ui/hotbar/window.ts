import { useSyncExternalStore } from 'react'
import { popOut, type Popped } from '../../popout'

// The window the hotbar is popped out to. It outlives the sheet, so opening another page and coming back finds it there.

let now: Popped | null = null
const subs = new Set<() => void>()
export const popHotbar = (width: number, height: number) => popOut({ title: 'Hotbar', widget: true, width: Math.min(Math.round(width), window.screen.availWidth), height: Math.min(Math.round(height), window.screen.availHeight) }, (p) => { now = p; subs.forEach((f) => f()) })
export const usePopped = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => now)
