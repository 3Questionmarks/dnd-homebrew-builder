import type { ReactNode } from 'react'
import type { Computed } from '../engine/compute'
import { SLOT_NAMES, slotOf } from '../engine/equipment'
import { classNamed, focusClasses, focusNames, focusOf } from '../engine/components'
import type { ItemDef, Registry } from '../engine/types'
import { canEquip } from './EquipmentTab'

/** Where an item goes when it's equipped, and whether it works alongside another of the same name. `base`: the item as it was before it was customized. */
export function ItemSlot({ it, base = it, comp, reg, set, mark }: { it: ItemDef; base?: ItemDef; comp: Computed; reg: Registry; set: (k: 'slot' | 'stacks' | 'focus', v: string | boolean | string[] | undefined) => void; mark?: (k: 'slot' | 'stacks' | 'focus') => ReactNode }) {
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
    <FocusTags {...{ it, base, reg, set, mark }} />
  </>
}

/** What it counts as for casting spells, as tags to add and take off. */
function FocusTags({ it, base, reg, set, mark }: Pick<Parameters<typeof ItemSlot>[0], 'it' | 'reg' | 'set' | 'mark'> & { base: ItemDef }) {
  const is = focusOf(it, reg), now = is === true ? ['any'] : is, names = focusNames(it, reg), kinds = reg.rules.focuses ?? []
  const save = (l: string[]) => { const v = l.includes('any') ? true : l, own = focusOf(mark ? base : { ...it, focus: undefined }, reg); set('focus', JSON.stringify(v) === JSON.stringify(own) ? undefined : v) }
  return <div className="focus-tags"><span>Spellcasting Focus {mark?.('focus')}</span><span className="cast-kinds">
    {now.map((x, i) => <span key={x} className="role-chip on">{names[i]} <button type="button" className="linkish" aria-label={`Remove ${names[i]}`} onClick={() => save(now.filter((y) => y !== x))}>✕</button></span>)}
    <select aria-label="Counts as a Spellcasting Focus" value="" onChange={(e) => save(e.target.value === 'any' ? ['any'] : [...now.filter((x) => x !== 'any'), e.target.value])}>
      <option value="">{now.length ? 'Add another' : 'None'}</option>
      {kinds.filter((f) => !now.includes(f.id)).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
      {focusClasses(reg).filter((c) => !now.includes(c)).map((c) => <option key={c} value={c}>{classNamed(reg, c)} spells</option>)}
      {!now.includes('any') && <option value="any">Any spell</option>}
    </select></span></div>
}
