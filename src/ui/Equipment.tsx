import { useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { itemOf, requiresAttunement } from '../engine/compute'
import { handName, handsStopSpell, isShield, needsTwoHands, slotOfEntry, WORN, type SlotId } from '../engine/equipment'
import { typeLine } from '../engine/items'
import type { InventoryEntry } from '../engine/types'
import type { TabProps } from './common'
import { canEquip, rarityClass } from './EquipmentTab'
import { Icon, type IconName } from './Icon'
import { Portrait } from './Portrait'
import { useGear } from './useGear'

const ICONS: Record<SlotId, IconName> = { head: 'slotHead', eyes: 'slotEyes', neck: 'slotNeck', cloak: 'slotCloak', armor: 'slotArmor', robe: 'slotRobe', bracers: 'slotBracers', gloves: 'slotGloves', belt: 'slotBelt', ring: 'slotRing', feet: 'slotFeet', other: 'slotOther', hand: 'slotHand' }
const LEFT: SlotId[] = ['head', 'eyes', 'neck', 'cloak', 'armor', 'robe'], RIGHT: SlotId[] = ['bracers', 'gloves', 'belt', 'ring', 'feet']
type Spot = { slot: SlotId | 'side'; /** which hand */ at?: number; /** what's there */ uid?: string }
const same = (a: Spot | null, b: Spot) => !!a && a.slot === b.slot && a.at === b.at && a.uid === b.uid

/** What's worn and held, slot by slot, in the manner of Baldur's Gate 3. Clicking a slot lists what can go there. */
export function Equipment({ onItem, ...props }: TabProps & { onItem: (uid: string) => void }) {
  const { char, reg, comp, update } = props, gear = comp.gear!, { limits } = gear
  const g = useGear(props), [spot, setSpot] = useState<Spot | null>(null)
  const byUid = new Map(char.inventory.map((e) => [e.uid, e]))
  const label = (e: InventoryEntry) => { const it = itemOf(reg, e); return <span className={rarityClass(it?.rarity)} style={it?.color ? { color: it.color } : { color: 'var(--rar, inherit)' }}>{it?.name ?? e.itemId}</span> }

  const tile = (s: Spot, name: string, icon: IconName, extra?: ReactNode, over?: boolean) => {
    const e = s.uid ? byUid.get(s.uid) : undefined, it = e && itemOf(reg, e)
    return <button key={`${s.slot}${s.at ?? ''}${s.uid ?? 'empty'}`} className={`eq-slot ${e ? 'filled' : 'empty'} ${rarityClass(it?.rarity)} ${over ? 'over' : ''} ${same(spot, s) ? 'open' : ''}`} aria-pressed={same(spot, s)}
      onClick={() => { g.setNote(''); setSpot(same(spot, s) ? null : s) }}>
      <Icon name={isShield(it) ? 'ac' : icon} className="eq-icon" />
      <span className="eq-text">{(name || extra) && <small className="muted">{name}{extra}</small>}{e && <span className="eq-name">{label(e)}{requiresAttunement(it) && !e.attuned && <small className="muted" title="Requires attunement (not attuned)"> ◇</small>}</span>}</span>
    </button>
  }
  const worn = (id: SlotId) => {
    const info = WORN.find((s) => s.id === id)!, on = gear.worn[id] ?? [], max = limits.worn[id]
    const empty = max === null ? 1 : Math.max(0, max - on.length)
    return [...on.map((uid, i) => tile({ slot: id, uid }, id === 'other' ? '' : info.name, ICONS[id], null, max !== null && i >= max)),
      ...Array.from({ length: empty }, (_, i) => tile({ slot: id, at: i }, id === 'other' ? 'Add' : info.name, ICONS[id]))]
  }
  const hands = gear.hands.map((uid, i) => {
    const it = uid && itemOf(reg, byUid.get(uid)!), first = uid === undefined || gear.hands.indexOf(uid) === i
    return tile({ slot: 'hand', at: i, uid }, handName(i), 'slotHand', uid && it && (needsTwoHands(it) ? ' · both hands' : first && gear.both.has(uid) ? ' · two-handed grip' : null))
  })
  const stuck = handsStopSpell(char, reg, gear, { somatic: true }, comp.somaticHandsFull.length > 0)

  // what can go in the open slot: what's in the inventory for it, in a container or not
  const cur = spot?.uid ? byUid.get(spot.uid) : undefined, held = spot && (spot.slot === 'hand' || spot.slot === 'side')
  const list = spot ? char.inventory.filter((e) => {
    const it = itemOf(reg, e)
    if (e.uid === spot.uid || !canEquip(it) || e.project) return false
    if (held !== (slotOfEntry(reg, e) === 'hand')) return false
    if (spot.slot === 'side') return !gear.side.includes(e.uid) && !isShield(it)
    return spot.slot === 'hand' || (slotOfEntry(reg, e) === spot.slot && !e.equipped)
  }) : []
  const where = (e: InventoryEntry) => {
    if (e.in) return `In ${itemOf(reg, byUid.get(e.in) ?? {})?.name ?? 'a container'}`
    const h = gear.hands.indexOf(e.uid)
    return h >= 0 ? handName(h) : gear.side.includes(e.uid) ? 'Side arm' : typeLine(itemOf(reg, e)!)
  }
  const choose = (e: InventoryEntry) => {
    if (spot!.slot === 'hand') void g.hold(e.uid, spot!.at)
    else if (spot!.slot === 'side') void g.side(e.uid)
    else void g.wear(e.uid, spot!.uid)
    setSpot(null)
  }
  const does = (fn: (u: string) => unknown) => () => { void fn(cur!.uid); setSpot(null) }

  return (
    <div className="eq">
      <div className="eq-board">
        <div className="eq-col">{LEFT.map(worn)}</div>
        <div className="eq-who"><Portrait char={char} update={update} /><strong>{char.name}</strong>
          <span className="muted small">Armor Class <b style={{ color: comp.acColor }}>{comp.stat('ac')}</b></span></div>
        <div className="eq-col">{RIGHT.map(worn)}</div>
      </div>
      <h4>Hands</h4>
      <div className="eq-row">{hands}{hands.length === 0 && <span className="muted small">No hands to hold anything.</span>}</div>
      <p className="small muted">{stuck ? 'No free hand for Somatic components' : gear.hands.length > new Set(gear.hands.filter(Boolean)).size ? 'A hand is free for Somatic components' : `Somatic components with full hands: ${comp.somaticHandsFull.join(', ')}`}</p>
      <h4>Side arms{limits.side !== null && <span className={gear.side.length > limits.side ? 'bad' : 'muted'}> {gear.side.length} / {limits.side}</span>}</h4>
      <div className="eq-row">
        {gear.side.map((uid, i) => tile({ slot: 'side', uid }, '', 'slotSide', null, limits.side !== null && i >= limits.side))}
        {(limits.side === null || gear.side.length < limits.side) && tile({ slot: 'side' }, 'Add', 'slotSide')}
      </div>
      <h4>Other</h4>
      <div className="eq-row">{worn('other')}</div>

      {g.note && <p className="small eq-note" role="status">{g.note}</p>}
      {spot && <section className="eq-pick" aria-label="Choose what goes here">
        <header><strong>{cur ? label(cur) : spot.slot === 'side' ? 'Side arm' : spot.slot === 'hand' ? handName(spot.at!) : WORN.find((s) => s.id === spot.slot)!.name}</strong>
          <button className="linkish" aria-label="Close" onClick={() => setSpot(null)}>✕</button></header>
        {cur && <div className="row">
          {spot.slot === 'side' && <button className="good" onClick={does(g.hold)}>Draw</button>}
          {spot.slot === 'hand' && !isShield(itemOf(reg, cur)) && (limits.side === null || gear.side.length < limits.side) && <button onClick={does(g.side)}>Make it a side arm</button>}
          <button onClick={does(g.off)}>{held && !isShield(itemOf(reg, cur)) ? 'Put away' : 'Take off'}</button>
          <button onClick={() => onItem(cur.uid)}>Details</button>
        </div>}
        <div className="eq-options">
          {list.map((e) => <button key={e.uid} disabled={!!e.in} title={e.in ? 'Take it out of the container to equip it' : undefined} onClick={() => choose(e)}>{label(e)}<small className="muted">{where(e)}</small></button>)}
          {!list.length && <p className="muted small">Nothing {cur ? 'else ' : ''}in the inventory goes here.</p>}
        </div>
      </section>}
    </div>
  )
}

/** The same in a panel at the side, opened from the Actions tab. */
export function EquipmentPanel({ onClose, ...props }: TabProps & { onItem: (uid: string) => void; onClose: () => void }) {
  return createPortal(<div className="sd-backdrop" onClick={onClose}><aside className="sd-panel eq-panel" role="dialog" aria-label="Equipment" onClick={(e) => e.stopPropagation()}>
    <header><h3>Equipment</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
    <Equipment {...props} />
  </aside></div>, document.body)
}
