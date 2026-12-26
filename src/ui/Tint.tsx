import { ColorInput } from './ColorInput'
import { useAccess } from './access'

/** Picks the colour of one part of the inventory, or clears it. */
export function Tint({ value, label, onChange }: { value?: string; label: string; onChange: (color?: string) => void }) {
  if (useAccess()?.readOnly) return null
  return (
    <span className="tint-pick">
      <label className={`tint-swatch ${value ? 'on' : ''}`} style={{ background: value }} title={label}>
        <ColorInput aria-label={label} value={value ?? '#8a7ad8'} onChange={(color) => onChange(color)} /></label>
      {value && <button className="linkish small" title="Remove the colour" aria-label={`Remove: ${label}`} onClick={() => onChange(undefined)}>✕</button>}
    </span>
  )
}

/** Marks a container wherever it's named, in its section's colour. */
export const TintDot = ({ color }: { color: string }) => <i className="tint-dot" style={{ background: color }} />
