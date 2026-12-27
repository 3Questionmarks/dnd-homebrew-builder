import { useCallback, useState, useSyncExternalStore } from 'react'
import type { Character } from './engine/types'
import type { LocalFile } from './engine/loader'

const CHARS = 'dndb.characters.v1'
const HOMEBREW = 'dndb.homebrew.v1'
const ACTIVE = 'dndb.active.v1'
const TEMPLATES = 'dndb.templates.v1'
const DICE_TEMPLATES = 'dndb.diceTemplates.v1'
const LOOT_TABLES = 'dndb.lootTables.v1'
const CARD_PICTURES = 'dndb.cardPictures.v1'

export const uid = () => Math.random().toString(36).slice(2, 10)

export function newCharacter(abilities: string[]): Character {
  return {
    id: uid(),
    name: 'New Character',
    level: 1,
    baseScores: Object.fromEntries(abilities.map((a) => [a, 10])),
    choices: {},
    inventory: [],
    hp: { current: null, temp: 0 },
    resourcesUsed: {},
    currency: { cp: 0, sp: 0, gp: 0, pp: 0 },
    notes: '',
    customFeatures: [],
  }
}

// What's saved in this browser, shared by every part of the app (and with other tabs through localStorage).
type Key = 'chars' | 'homebrew' | 'active' | 'templates' | 'diceTemplates' | 'lootTables' | 'cardPictures'
const KEYS: Record<Key, string> = { chars: CHARS, homebrew: HOMEBREW, active: ACTIVE, templates: TEMPLATES, diceTemplates: DICE_TEMPLATES, lootTables: LOOT_TABLES, cardPictures: CARD_PICTURES }
const values = new Map<Key, { raw: string | null; value: unknown }>()
const subs = new Set<(key: Key) => void>()
/** Characters whose latest change was made in another tab, which records its own history. */
export const fromOtherTab = new WeakSet<object>()

/** Unchanged characters keep their object, so nothing about them is recalculated or logged again. */
function keepSame(key: Key, next: unknown, old: unknown) {
  if (key !== 'chars' || !Array.isArray(next) || !Array.isArray(old)) return next
  return (next as Character[]).map((c) => {
    const was = (old as Character[]).find((o) => o.id === c.id)
    if (was && JSON.stringify(was) === JSON.stringify(c)) return was
    fromOtherTab.add(c)
    return c
  })
}

/** What's saved now, including anything another tab has just saved. */
export function getStored<T>(key: Key, fallback: T): T {
  const had = values.get(key)
  let raw: string | null = null
  try { raw = localStorage.getItem(KEYS[key]) } catch { /* no storage: this tab's copy is all there is */ }
  if (had && (raw === had.raw || raw === null)) return had.value as T
  let value: unknown = had?.value ?? fallback
  try { if (raw !== null) value = had ? keepSame(key, JSON.parse(raw), had.value) : JSON.parse(raw) } catch { /* unreadable: keep what we have */ }
  values.set(key, { raw, value })
  return value as T
}

/** Save. False if the browser wouldn't store it (it's then only in this tab, and the player has been warned). */
export function setStored<T>(key: Key, next: T | ((v: T) => T), fallback: T): boolean {
  const old = getStored(key, fallback)
  const value = typeof next === 'function' ? (next as (v: T) => T)(old) : next
  if (value === old) return true
  let raw = values.get(key)!.raw, ok = true
  try { const text = JSON.stringify(value); localStorage.setItem(KEYS[key], text); raw = text }
  catch (e) { ok = false; window.dispatchEvent(new CustomEvent('dnd-save-failed', { detail: (e as Error).message })) }
  values.set(key, { raw, value })
  subs.forEach((f) => f(key))
  return ok
}

/** Called after each change to what's saved, from this tab or another. */
export function onStored(f: (key: Key) => void) { subs.add(f); return () => { subs.delete(f) } }

if (typeof window !== 'undefined') window.addEventListener('storage', (e) => {
  const key = (Object.keys(KEYS) as Key[]).find((k) => KEYS[k] === e.key)
  // which character is open is each tab's own business
  if (key && key !== 'active') subs.forEach((f) => f(key))
})

export function useStored<T>(key: Key, fallback: T) {
  const [first] = useState(fallback)
  const v = useSyncExternalStore(onStored, () => (key === 'active' && values.has(key) ? (values.get(key)!.value as T) : getStored(key, first)))
  const set = useCallback((next: T | ((v: T) => T)) => { setStored(key, next, first) }, [key, first])
  return [v, set] as const
}

export type { LocalFile }

export function download(name: string, text: string, type = 'application/json') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}
