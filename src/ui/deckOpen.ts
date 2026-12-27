import { useSyncExternalStore } from 'react'

// Which table with cards is open: the player's own, or someone else's they're watching.

/** `deck`: the one to draw from, unless cards are being drawn already. */
export type OpenDraw = { char: string; deck?: string } | { campaign: string; character: string }
let open: OpenDraw | null = null, closed: ReadonlySet<string> = new Set()
const subs = new Set<() => void>(), on = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }, set = (o: OpenDraw | null) => { open = o; subs.forEach((f) => f()) }
export const openDraw = (char: string, deck?: string) => set({ char, deck })
export const watchDraw = (campaign: string, character: string) => set({ campaign, character })
export const closeDraw = () => set(null)
export const useOpenDraw = () => useSyncExternalStore(on, () => open)

/** Notices of others' draws that have been closed or opened, by the draw's id. */
export const useClosedDraws = () => useSyncExternalStore(on, () => closed)
export const closeNotices = (ids: string[]) => { if (ids.some((id) => !closed.has(id))) { closed = new Set([...closed, ...ids]); subs.forEach((f) => f()) } }
