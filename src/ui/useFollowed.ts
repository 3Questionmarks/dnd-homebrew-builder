import { useEffect, useRef, useState } from 'react'
import { follow } from './follow'

/** For inputs that change many times a second while they're dragged: what to show, which keeps up, and how to change it (follow.ts). */
export function useFollowed<T>(value: T, onChange: (v: T) => void): [T, (v: T) => void] {
  const [mine, setMine] = useState<{ v: T } | null>(null), latest = useRef(onChange)
  useEffect(() => { latest.current = onChange })
  const [changes] = useState(() => follow<T>((v) => latest.current(v), () => setMine(null)))
  useEffect(() => () => changes.flush(), [changes])
  return [mine ? mine.v : value, (v) => { setMine({ v }); changes.set(v) }]
}
