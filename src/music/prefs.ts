import { useEffect, useState, useSyncExternalStore } from 'react'
import type { Song } from '../online/music'

// How the jukebox is on this device: a phone and a computer want it different.

export interface MusicPrefs { /** play it here at all */ on: boolean; /** 0 to 100 */ volume: number; /** songs this person wants louder or quieter than the rest: 100 is as it comes, up to 200. By songKey */ songs?: Record<string, number>; /** where they were put, and how big */ panel?: Spot; small?: Spot }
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

// while someone finds where a song should loop, their jukebox is quiet: YouTube allows only one of its players at a time
let hushes = 0
const hushed = new Set<() => void>()
const hush = (by: number) => { hushes += by; hushed.forEach((f) => f()) }
export const useHush = () => useEffect(() => { hush(1); return () => hush(-1) }, [])
export const useHushed = () => useSyncExternalStore((f) => { hushed.add(f); return () => { hushed.delete(f) } }, () => hushes > 0)

export const songKey = (s: Pick<Song, 'kind' | 'ref'>) => `${s.kind}:${s.ref}`
export const songLevel = (p: MusicPrefs, s: Pick<Song, 'kind' | 'ref'> | null | undefined) => (s && p.songs?.[songKey(s)]) ?? 100
/** How loud a song is played, from 0 to 100. Nothing can be louder than it was made. */
export const loudness = (p: MusicPrefs, s: Pick<Song, 'kind' | 'ref'> | null | undefined) => Math.min(100, p.volume * songLevel(p, s) / 100)
export function setSongLevel(s: Pick<Song, 'kind' | 'ref'>, level: number) {
  const { [songKey(s)]: _, ...rest } = prefs.songs ?? {}
  // the last ones changed are kept
  setMusicPrefs({ songs: Object.fromEntries([...Object.entries(rest), ...(level === 100 ? [] : [[songKey(s), level]])].slice(-1000)) })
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
