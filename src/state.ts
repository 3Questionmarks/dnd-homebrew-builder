import { useEffect, useState } from 'react'
import type { Character } from './engine/types'
import type { LocalFile } from './engine/loader'

const CHARS = 'dndb.characters.v1'
const HOMEBREW = 'dndb.homebrew.v1'
const ACTIVE = 'dndb.active.v1'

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

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}

export function useStored<T>(key: 'chars' | 'homebrew' | 'active', fallback: T) {
  const k = key === 'chars' ? CHARS : key === 'homebrew' ? HOMEBREW : ACTIVE
  const [v, setV] = useState<T>(() => load(k, fallback))
  useEffect(() => {
    try { localStorage.setItem(k, JSON.stringify(v)) }
    catch (e) { window.dispatchEvent(new CustomEvent('dnd-save-failed', { detail: (e as Error).message })) }
  }, [k, v])
  return [v, setV] as const
}

export type { LocalFile }

export function download(name: string, text: string, type = 'application/json') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  URL.revokeObjectURL(a.href)
}
