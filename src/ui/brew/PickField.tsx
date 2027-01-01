// What a background always gives, and how many more the player chooses, from which (none ticked: any).
import type { Pick } from '../../engine/brew/background'
import { Chips } from './parts'

export function PickField({ label, value, pick, options, onChange }: {
  label: string; value: string[]; pick?: Pick; options: [string, string][]
  onChange: (value: string[], pick: Pick | undefined) => void
}) {
  const order = (v: string[]) => options.map(([id]) => id).filter((id) => v.includes(id))
  return <div className="brew-group">
    <Chips label={label} value={value} options={options} onChange={(v) => onChange(order(v), pick)} />
    {pick ? <div className="brew-row pick-row">
      <span>and choose</span>
      <input type="number" min={1} max={options.length} aria-label={`How many ${label} to choose`} value={pick.count} onChange={(e) => onChange(value, { ...pick, count: Math.max(1, Math.trunc(+e.target.value) || 1) })} />
      <span>from</span>
      <Chips label={`${label} to choose from`} value={pick.from} options={options.filter(([id]) => !value.includes(id))} onChange={(v) => onChange(value, { ...pick, from: order(v) })} />
      {!pick.from.length && <small className="muted">(any)</small>}
      <button type="button" className="linkish danger" aria-label={`No ${label} to choose`} title="Remove" onClick={() => onChange(value, undefined)}>✕</button>
    </div> : <div><button type="button" onClick={() => onChange(value, { count: 1, from: [] })}>+ A choice</button></div>}
  </div>
}
