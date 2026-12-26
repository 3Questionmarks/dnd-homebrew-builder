import type { ReactNode } from 'react'
import type { Computed } from '../engine/compute'
import { SLOT_NAMES, slotOf } from '../engine/equipment'
import type { ItemDef } from '../engine/types'
import { canEquip } from './EquipmentTab'

/** Where an item goes when it's equipped, and whether it works alongside another of the same name. `base`: the item as it was before it was customized. */
export function ItemSlot({ it, base = it, comp, set, mark }: { it: ItemDef; base?: ItemDef; comp: Computed; set: (k: 'slot' | 'stacks', v: string | boolean | undefined) => void; mark?: (k: 'slot' | 'stacks') => ReactNode }) {
  const plain = { ...base, slot: undefined }, own = comp.gear?.limits.slots.filter((s) => !Object.hasOwn(SLOT_NAMES, s.id)) ?? []
  const said = base.slot ?? '', known = !it.slot || Object.hasOwn(SLOT_NAMES, it.slot) || own.some((s) => s.id === it.slot)
  return <>
    <label>Slot {mark?.('slot')}<select value={it.slot ?? ''} onChange={(e) => set('slot', e.target.value === said && mark ? undefined : e.target.value || undefined)}>
      {(!said || !mark) && <option value="">{canEquip(plain) ? `By its type (${SLOT_NAMES[slotOf(plain)]})` : 'Not worn'}</option>}
      {own.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      {Object.entries(SLOT_NAMES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      {!known && <option value={it.slot}>A slot these rules don't have</option>}
    </select></label>
    <label>With another of the same name {mark?.('stacks')}<select value={it.stacks === undefined ? '' : it.stacks ? 'yes' : 'no'} onChange={(e) => set('stacks', e.target.value === '' ? undefined : e.target.value === 'yes')}>
      <option value="">By the rules</option><option value="yes">Stacks</option><option value="no">Doesn't stack</option>
    </select></label>
  </>
}
