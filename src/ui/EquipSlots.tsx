import { useState } from 'react'
import { KINDS, LAYOUTS, MAX_COUNT, MAX_HANDS, MAX_SLOTS, SLOT_NAMES, type EquipLayout, type SlotDef } from '../engine/equipment'

const PRESETS: [string, string][] = [['rules', 'As written'], ['rai', 'As intended'], ['homebrew', 'Homebrew']]
const AT: [SlotDef['at'], string][] = [['left', 'Left'], ['right', 'Right'], ['below', 'Below']]

/** The slots of the Custom equipment rule: their names, what goes in them, how many, and where the menu shows them. */
export function EquipSlots({ layout, set }: { layout?: EquipLayout; set: (l: EquipLayout) => void }) {
  const l = layout ?? LAYOUTS.homebrew, [open, setOpen] = useState<string>()
  const put = (id: string, patch: Partial<SlotDef>) => set({ ...l, slots: l.slots.map((s) => (s.id === id ? { ...s, ...patch } : s)) })
  const count = (v: string, max: number) => (v === '' ? null : Math.min(max, Math.max(0, Math.floor(+v) || 0)))
  const move = (i: number, by: number) => { const slots = [...l.slots], [s] = slots.splice(i, 1); slots.splice(i + by, 0, s); set({ ...l, slots }) }
  const add = () => { const id = `s${Math.random().toString(36).slice(2, 10)}`; set({ ...l, slots: [...l.slots, { id, name: 'New slot', accepts: [], count: 1, at: 'right' }] }); setOpen(id) }
  const nowhere = KINDS.filter(([k]) => !l.slots.some((s) => s.accepts.includes(k)))
  return (
    <div className="sub-settings slot-edit">
      <div className="row wrap"><span className="muted small">Start from</span>{PRESETS.map(([id, name]) => <button key={id} className="small" onClick={() => { set(structuredClone(LAYOUTS[id])); setOpen(undefined) }}>{name}</button>)}</div>
      <div className="row wrap">
        <label>Hands <input type="number" min={0} max={MAX_HANDS} value={l.hands} onChange={(e) => set({ ...l, hands: count(e.target.value, MAX_HANDS) ?? 0 })} /></label>
        <label>Side arms <input type="number" min={0} max={MAX_COUNT} placeholder="no limit" value={l.side ?? ''} onChange={(e) => set({ ...l, side: count(e.target.value, MAX_COUNT) })} /></label>
      </div>
      <ul>{l.slots.map((s, i) => <li key={s.id}>
        <div className="slot-row">
          <input aria-label="Name" maxLength={40} value={s.name} onChange={(e) => put(s.id, { name: e.target.value })} />
          <button className="slot-takes" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? undefined : s.id)}>{s.accepts.map((k) => SLOT_NAMES[k]).join(', ') || <span className="bad">Choose what goes here</span>} <span className="muted">{open === s.id ? '▴' : '▾'}</span></button>
          <input type="number" aria-label={`How many in ${s.name}`} min={0} max={MAX_COUNT} placeholder="no limit" value={s.count ?? ''} onChange={(e) => put(s.id, { count: count(e.target.value, MAX_COUNT) })} />
          <select aria-label={`Where ${s.name} is shown`} value={s.at} onChange={(e) => put(s.id, { at: e.target.value as SlotDef['at'] })}>{AT.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          <span className="row tight"><button className="small" aria-label={`Move ${s.name} up`} disabled={!i} onClick={() => move(i, -1)}>↑</button><button className="small" aria-label={`Move ${s.name} down`} disabled={i === l.slots.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button className="linkish" aria-label={`Remove ${s.name}`} onClick={() => set({ ...l, slots: l.slots.filter((x) => x.id !== s.id) })}>✕</button></span>
        </div>
        {open === s.id && <div className="row wrap slot-kinds">{KINDS.map(([k, name]) => { const on = s.accepts.includes(k)
          return <button key={k} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => put(s.id, { accepts: on ? s.accepts.filter((x) => x !== k) : [...s.accepts, k] })}>{name}</button> })}</div>}
      </li>)}</ul>
      <div className="row wrap"><button disabled={l.slots.length >= MAX_SLOTS} onClick={add}>+ Add a slot</button>{nowhere.length > 0 && <span className="muted small">No slot takes: {nowhere.map(([, n]) => n).join(', ')}</span>}</div>
    </div>
  )
}
