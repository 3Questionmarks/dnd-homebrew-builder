import { useEffect, useRef, useState } from 'react'
import { follow } from './follow'

/** A colour picker that keeps up with the pointer: dragging in one changes the colour many times a second, and what depends on it follows as fast as it can. */
export function ColorInput({ value, onChange, ...rest }: { value: string; onChange: (color: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'>) {
  const [mine, setMine] = useState<string | null>(null), latest = useRef(onChange)
  useEffect(() => { latest.current = onChange })
  const [changes] = useState(() => follow<string>((v) => latest.current(v), () => setMine(null)))
  useEffect(() => () => changes.flush(), [changes])
  return <input type="color" {...rest} value={mine ?? value} onChange={(e) => { setMine(e.target.value); changes.set(e.target.value) }} />
}
