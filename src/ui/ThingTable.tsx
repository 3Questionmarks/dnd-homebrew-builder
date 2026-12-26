import type { ReactNode } from 'react'
import { itemOf, requiresAttunement, weightOf, type Computed } from '../engine/compute'
import { isContainer, typeLine } from '../engine/items'
import type { InventoryEntry, Registry } from '../engine/types'
import { Cost } from './Coin'
import { DmgText } from './DmgText'
import { canEquip, rarityClass } from './EquipmentTab'

/** Something of the party's or in a loot list: the thing itself, then what's inside it. */
export interface Thing { id: string; items: InventoryEntry[] }
export interface ThingGroup { key: string; head?: ReactNode; list: Thing[]; empty?: string }

export const THING_FILTERS: [string, string][] = [['all', 'All'], ['equipment', 'Equipment'], ['containers', 'Containers'], ['attunement', 'Attunement'], ['other', 'Other items']]
/** The same words the sheet's inventory looks through, for the thing and what's in it. */
export function thingMatches(reg: Registry, t: Thing, q: string, filter: string) {
  const it = itemOf(reg, t.items[0])
  if (filter === 'equipment' && !canEquip(it) || filter === 'containers' && !(isContainer(it) || t.items.length > 1) || filter === 'attunement' && !requiresAttunement(it) || filter === 'other' && canEquip(it)) return false
  const hay = t.items.map((e) => { const x = itemOf(reg, e); return `${x?.name ?? ''} ${x?.type ?? ''} ${x?.rarity ?? ''} ${(x?.tags ?? []).join(' ')} ${e.notes ?? ''}` }).join(' ').toLowerCase()
  return q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))
}

/** The sheet's inventory table, for things that belong to nobody in particular. */
export function ThingTable({ groups, reg, comp, open, real }: { /** what the DM knows an unidentified item to be */ real?: (e: InventoryEntry) => string | undefined; groups: ThingGroup[]; reg: Registry; comp: Computed; open: (id: string) => void }) {
  return (
    <table className="inv sinv-table thing-table">
      <thead><tr><th>Name</th><th className="num">Weight</th><th className="num">Qty</th><th className="num">Cost</th><th>Notes</th></tr></thead>
      {groups.map((g) => <tbody key={g.key}>
        {g.head && <tr className="sinv-group"><td colSpan={5}>{g.head}</td></tr>}
        {g.list.map(({ id, items }) => {
          const e = items[0], it = itemOf(reg, e), lb = weightOf(reg, items), stats = [it?.damage && `${it.damage} ${it.damageType ?? ''}`.trim(), it?.ac && `AC ${it.ac}`].filter(Boolean).join(', ')
          return <tr key={id} className="sinv-row" tabIndex={0} onClick={() => open(id)} onKeyDown={(x) => { if (x.key === 'Enter') open(id) }}>
            <td><span className={`sinv-name ${rarityClass(it?.rarity)}`} style={it?.color ? { color: it.color } : undefined}>{it?.name ?? e.itemId ?? 'Item'}</span>{real?.(e) && <small className="tag" title="Only you see this">{real(e)}</small>}
              {it && <small className="muted block">{[typeLine(it), it.rarity, items.length > 1 && `${items.length - 1} thing${items.length > 2 ? 's' : ''} inside`].filter(Boolean).join(' · ')}</small>}</td>
            <td className="num muted">{lb ? comp.units.weight(Math.round(lb * 100) / 100) : '—'}</td><td className="num">{e.qty}</td>
            <td className="num muted">{it?.cost ? <Cost cost={it.cost} /> : '—'}</td>
            <td className="muted small">{stats && <DmgText text={stats} />}{stats && e.notes ? ', ' : ''}{e.notes}</td></tr>
        })}
        {!g.list.length && g.empty && <tr><td colSpan={5} className="muted small">{g.empty}</td></tr>}
      </tbody>)}
    </table>
  )
}
