import { useEffect, useState, useSyncExternalStore } from 'react'

// How the jukebox is on this device: a phone and a computer want it different.

export interface MusicPrefs { /** play it here at all */ on: boolean; /** 0 to 100 */ volume: number; /** where they were put, and how big */ panel?: Spot; small?: Spot }
/** x and y as parts of the page's width and height, w and h in pixels. Missing: as it comes */
export interface Spot { x?: number; y?: number; w?: number; h?: number }
const KEY = 'dndb.jukebox', DEFAULT: MusicPrefs = { on: true, volume: 40 }
const read = (): MusicPrefs => { try { return { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return DEFAULT } }
let prefs = typeof localStorage === 'undefined' ? DEFAULT : read()
const subs = new Set<() => void>()
export const useMusicPrefs = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => prefs)
export function setMusicPrefs(p: Partial<MusicPrefs>) {
  prefs = { ...prefs, ...p }
  try { localStorage.setItem(KEY, JSON.stringify(prefs)) } catch { /* only until the page is closed */ }
  subs.forEach((f) => f())
}

/** Whether this tab is the one that plays: with the site open in several, only one does. `take` makes it this one. */
export function useOnlyTab(want: boolean) {
  const [mine, setMine] = useState(false), [steal, setSteal] = useState(0)
  useEffect(() => {
    const locks = navigator.locks
    if (!want) return
    if (!locks) { setMine(true); return () => setMine(false) }
    let release = () => {}, over = false
    const held = new Promise<void>((r) => { release = r }), stop = new AbortController()
    // the others wait in line, so the next one takes over when this tab is closed
    locks.request('dndb-jukebox', steal ? { steal: true } : { signal: stop.signal }, () => { if (over) return; setMine(true); return held }).catch(() => { if (!over) { setMine(false); setSteal(0) } })
    return () => { over = true; stop.abort(); release(); setMine(false) }
  }, [want, steal])
  return { mine, take: () => setSteal((n) => n + 1) }
}
