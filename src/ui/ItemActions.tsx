import { useRef } from 'react'
import { guessPower } from '../engine/marks'
import type { ForcedSave, ItemDef, ItemPower, Registry } from '../engine/types'
import { uid } from '../state'
import { canEquip } from './EquipmentTab'
import { useSelected } from './useSelected'

const TAKES: [NonNullable<ItemPower['action']>, string][] = [['action', 'Action'], ['bonus', 'Bonus Action'], ['reaction', 'Reaction'], ['other', 'Nothing']]
const PER: [string, string][] = [['', 'Any time'], ['once', 'Once: it uses the item up'], ['dawn', 'A number of times a day (back at dawn)'], ['short', 'A number of times per Short Rest'], ['long', 'A number of times per Long Rest']]

/** A made-up item's description, and the parts of it that are actions: select some of it and name it, and it's listed under Actions. */
export function ItemActions({ it, set, abilities }: { it: Partial<ItemDef>; abilities: Registry['rules']['abilities']; set: (p: Partial<ItemDef>) => void }) {
  const area = useRef<HTMLTextAreaElement>(null), at = useSelected(area), picked = (it.description ?? '').slice(...at).trim(), list = it.powers ?? []
  const change = (i: number, p: Partial<ItemPower>) => set({ powers: list.map((x, j) => (j === i ? { ...x, ...p } : x)) })
  const add = () => {
    const { charges: _charges, ...guess } = guessPower(`Use ${it.name?.trim() || 'item'}`, picked)
    void _charges
    set({ powers: [...list, { ...guess, id: `a${uid()}`, text: picked.replace(/^[a-z]/, (c) => c.toUpperCase()), carried: canEquip({ id: '', name: '', type: 'gear', ...it }) ? undefined : true }] })
  }
  return (
    <div className="wide span3">
      <label>Description<textarea ref={area} rows={4} maxLength={4000} value={it.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></label>
      <button type="button" className="small" disabled={!picked} title={picked ? undefined : 'Select the part of the description that says what it does first'} onClick={add}>Make selection an action</button>
      {list.length > 0 && <div className="act-actions">{list.map((p, i) => (
        <fieldset key={p.id ?? i}>
          <label className="wide">Action name<input required maxLength={80} value={p.name} onChange={(e) => change(i, { name: e.target.value })} /></label>
          <label>Takes<select value={p.action ?? 'other'} onChange={(e) => change(i, { action: e.target.value as ItemPower['action'] })}>{TAKES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>Works while<select value={p.carried ? 'carried' : ''} onChange={(e) => change(i, { carried: !!e.target.value || undefined })}><option value="">Worn or held</option><option value="carried">Carried</option></select></label>
          <label>Can be used<select value={p.consumes ? 'once' : p.uses ? p.per ?? 'dawn' : ''} onChange={(e) => { const v = e.target.value; change(i, { consumes: v === 'once' || undefined, ...(v && v !== 'once' ? { uses: p.uses ?? 1, per: v as ItemPower['per'] } : { uses: undefined, per: undefined }) }) }}>{PER.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          {!!p.uses && <label>Uses<input type="number" min={1} max={99} value={p.uses} onChange={(e) => change(i, { uses: Math.max(1, Math.floor(+e.target.value) || 1) })} /></label>}
          <label>Dice<input maxLength={60} placeholder="2d4 + 2" value={p.roll ?? ''} onChange={(e) => change(i, { roll: e.target.value || undefined, ...(e.target.value ? {} : { heal: undefined }) })} /></label>
          {p.roll && <label>Which are<select value={p.heal ? 'heal' : ''} onChange={(e) => change(i, { heal: !!e.target.value || undefined })}><option value="">Only rolled</option><option value="heal">Hit Points regained</option></select></label>}
          <label>Others save with<select value={p.forces?.ability ?? ''} onChange={(e) => change(i, { forces: e.target.value ? { dc: 13, ...p.forces, ability: e.target.value } : undefined })}><option value="">No save</option>{abilities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          {p.forces && <label>DC<input type="number" min={1} max={40} value={p.forces.dc} onChange={(e) => change(i, { forces: { ...p.forces!, dc: Math.max(1, Math.min(40, Math.floor(+e.target.value) || 1)) } })} /></label>}
          {p.forces && p.roll && <label>On a success<select value={p.forces.saved ?? ''} onChange={(e) => change(i, { forces: { ...p.forces!, saved: (e.target.value || undefined) as ForcedSave['saved'] } })}><option value="">No change</option><option value="half">Half damage</option><option value="none">No damage</option></select></label>}
          <label className="wide">Text<textarea rows={3} maxLength={4000} value={p.text ?? ''} onChange={(e) => change(i, { text: e.target.value })} /></label>
          <button type="button" className="link danger wide" onClick={() => set({ powers: list.filter((_, j) => j !== i) })}>Remove action</button>
        </fieldset>
      ))}</div>}
    </div>
  )
}
