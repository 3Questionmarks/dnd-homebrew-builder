import { useFollowed } from './useFollowed'

/** A colour picker that keeps up with the pointer: dragging in one changes the colour many times a second, and what depends on it follows as fast as it can. */
export function ColorInput({ value, onChange, ...rest }: { value: string; onChange: (color: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'>) {
  const [now, set] = useFollowed(value, onChange)
  return <input type="color" {...rest} value={now} onChange={(e) => set(e.target.value)} />
}
