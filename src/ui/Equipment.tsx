import { statTip } from './calcTip'
import { Fragment, useState, type ReactNode } from 'react'
import { itemOf, requiresAttunement } from '../engine/compute'
import { attune, attunedTo, attuningTo, offersAttunement, queueOf } from '../engine/attunement'
import { handName, handsStopSpell, isShield, needsTwoHands, placesFor, SLOT_NAMES, slotOfEntry, type SlotDef, type SlotId, type WornKind } from '../engine/equipment'
import { typeLine } from '../engine/items'
import type { InventoryEntry } from '../engine/types'
import type { TabProps } from './common'
import { AttuneBar, AttuneControls } from './Attune'
import { canEquip, rarityClass } from './EquipmentTab'
import { Icon, type IconName } from './Icon'
import { Portrait } from './Portrait'
import { itemTint, weaponTint } from './iconTint'
import { weaponIcon } from './weaponIcon'
import { useGear } from './useGear'
import { inBody } from './InBody'

export const SLOT_ICONS: Record<SlotId, IconName> = { head: 'slotHead', eyes: 'slotEyes', neck: 'slotNeck', cloak: 'slotCloak', armor: 'slotArmor', robe: 'slotRobe', bracers: 'slotBracers', gloves: 'slotGloves', belt: 'slotBelt', ring: 'slotRing', feet: 'slotFeet', clothes: 'slotClothes', other: 'slotOther', hand: 'slotHand' }
/** `slot`: a worn slot's id, or one of the others */
type Spot = { slot: string; /** which hand */ at?: number; /** what's there */ uid?: string }
const same = (a: Spot | null, b: Spot) => !!a && a.slot === b.slot && a.at === b.at && a.uid === b.uid

/** What's worn and held, slot by slot, in the manner of Baldur's Gate 3. Clicking a slot lists what can go there. */
export function Equipment({ onItem, onSlots, ...props }: TabProps & { onItem: (uid: string) => void; /** opens the number of attunement slots */ onSlots?: () => void }) {
  const { char, reg, comp, update } = props, gear = comp.gear!, { limits } = gear
  const g = useGear(props), [spot, setSpot] = useState<Spot | null>(null)
  const byUid = new Map(char.inventory.map((e) => [e.uid, e]))
  const label = (e: InventoryEntry) => { const it = itemOf(reg, e); return <span className={rarityClass(it?.rarity)} style={it?.color ? { color: it.color } : { color: 'var(--rar, inherit)' }}>{it?.name ?? e.itemId}</span> }

  const slots = Math.max(0, comp.stat('attunementSlots')), attuned = attunedTo(char, reg), going = attuningTo(char), taken = attuned.length + going.length
  const tile = (s: Spot, name: string, icon: IconName, extra?: ReactNode, over?: boolean) => {
    const e = s.uid ? byUid.get(s.uid) : undefined, it = e && itemOf(reg, e), at = going.find((a) => a.uid === s.uid)
    return <button key={`${s.slot}${s.at ?? ''}${s.uid ?? 'empty'}`} className={`eq-slot ${e ? 'filled' : 'empty'} ${s.slot === 'hand' && e && !gear.hands.includes(e.uid) ? 'away' : ''} ${rarityClass(it?.rarity)} ${over ? 'over' : ''} ${same(spot, s) ? 'open' : ''}`} aria-pressed={same(spot, s)}
      onClick={() => { g.setNote(''); setSpot(same(spot, s) ? null : s) }}>
      <Icon name={isShield(it) ? 'ac' : (e && weaponIcon(reg, e)) ?? icon} tint={e && (weaponIcon(reg, e) ? weaponTint(reg, e) : itemTint(it))} className="eq-icon" />
      <span className="eq-text">{(name || extra) && <small className="muted">{name}{extra}</small>}{e && <span className="eq-name">{label(e)}{comp.attunement && s.slot !== 'attune' && (requiresAttunement(it) || (it?.unidentified && e.attuned)) && (e.attuned ? <small className="attuned-mark" title="Attuned"> ◆</small> : <small className="muted" title="Requires attunement (not attuned)"> ◇</small>)}</span>}{at && s.slot === 'attune' && <AttuneBar a={at} waits={queueOf(char)[0]?.uid !== at.uid} />}{e && s.slot !== 'attune' && comp.sameNamed.has(e.uid) && <small className="muted">Doesn't stack</small>}</span>
    </button>
  }
  const nameOfSlot = (s: SlotDef) => s.name || s.accepts.map((k) => SLOT_NAMES[k]).join(', ')
  /** Empty places: each its own tile, or one for all of them where there are many. */
  const empties = (free: number, make: (i: number, extra?: string) => ReactNode) => (free > 2 ? [make(0, ` · ${free} free`)] : Array.from({ length: Math.max(0, free) }, (_, i) => make(i)))
  /** A slot with a lot in it moves under the board, where there's room to spread out. */
  const placeOf = (s: SlotDef) => ((gear.worn[s.id]?.length ?? 0) > 4 ? 'below' : s.at)
  const worn = (s: SlotDef) => {
    const on = gear.worn[s.id] ?? [], max = s.count, name = nameOfSlot(s), many = placeOf(s) === 'below'
    const icon = (uid?: string) => SLOT_ICONS[uid ? slotOfEntry(reg, byUid.get(uid)!) : (s.accepts[0] ?? 'other') as WornKind]
    const tiles = [...on.map((uid, i) => tile({ slot: s.id, uid }, many ? '' : name, icon(uid), null, max !== null && i >= max)),
      ...empties(max === null ? 1 : max - on.length, (i, extra) => tile({ slot: s.id, at: i }, many ? 'Add' : name, icon(), extra))]
    if (!many) return tiles
    const of = max !== null && <span className={on.length > max ? 'bad' : 'muted'}> {on.length} / {max}</span>
    return <Fragment key={s.id}><h4>{name}{of}</h4><div className="eq-row">{tiles}</div></Fragment>
  }
  const col = (at: SlotDef['at']) => limits.slots.filter((s) => placeOf(s) === at).map(worn)
  const hands = gear.hands.map((held, i) => {
    const away = held === undefined ? gear.sheathed[i] : undefined, uid = held ?? away
    const it = uid && itemOf(reg, byUid.get(uid)!), first = uid === undefined || gear.hands.indexOf(uid) === i || !!away
    return tile({ slot: 'hand', at: i, uid }, handName(i), 'slotHand', uid && it && (away ? ' · sheathed' : needsTwoHands(it) ? ' · both hands' : first && gear.both.has(uid) ? ' · two-handed grip' : null))
  })
  const stuck = handsStopSpell(char, reg, gear, { somatic: true }, comp.somaticHandsFull.length > 0)

  const attuneTo = (uid: string, instead?: string) => update((c) => attune(c, reg, slots, uid, instead) ?? c)

  // what can go in the open slot: what's in the inventory for it, in a container or not
  const def = limits.slots.find((s) => s.id === spot?.slot), cur = spot?.uid ? byUid.get(spot.uid) : undefined, held = spot && (spot.slot === 'hand' || spot.slot === 'side')
  const list = spot ? char.inventory.filter((e) => {
    const it = itemOf(reg, e)
    if (e.uid === spot.uid || e.project) return false
    if (spot.slot === 'attune') return offersAttunement(char, reg, e) && !e.attuned && !going.some((a) => a.uid === e.uid)
    if (!canEquip(it)) return false
    const places = placesFor(reg, limits, e)
    if (held !== !places) return false
    if (spot.slot === 'side') return !gear.side.includes(e.uid) && !isShield(it)
    return spot.slot === 'hand' || (!!def && !!places?.includes(def) && !gear.worn[def.id]?.includes(e.uid))
  }) : []
  const where = (e: InventoryEntry) => {
    if (e.in) return `In ${itemOf(reg, byUid.get(e.in) ?? {})?.name ?? 'a container'}`
    const h = gear.hands.indexOf(e.uid)
    const on = limits.slots.find((s) => gear.worn[s.id]?.includes(e.uid))
    const s = gear.sheathed.indexOf(e.uid)
    return h >= 0 ? handName(h) : s >= 0 ? `${handName(s)}, sheathed` : gear.side.includes(e.uid) ? 'Side arm' : gear.afloat.includes(e.uid) ? 'Out of your hands' : on ? nameOfSlot(on) : typeLine(itemOf(reg, e)!)
  }
  const choose = (e: InventoryEntry) => {
    if (spot!.slot === 'hand') void g.hold(e.uid, spot!.at)
    else if (spot!.slot === 'side') void g.side(e.uid)
    // what it's attuning to now stays open, with its bar
    else if (spot!.slot === 'attune') { attuneTo(e.uid, spot!.uid); setSpot({ slot: 'attune', uid: e.uid }); return }
    else void g.wear(e.uid, spot!.slot, spot!.uid)
    setSpot(null)
  }
  const does = (fn: (u: string) => unknown) => () => { void fn(cur!.uid); setSpot(null) }

  return (
    <div className="eq">
      <div className="eq-board">
        <div className="eq-col">{col('left')}</div>
        <div className="eq-who"><Portrait char={char} update={update} /><strong>{char.name}</strong>
          <span className="muted small">Armor Class <b style={{ color: comp.acColor }} {...statTip(comp, 'ac', 'Armor Class')}>{comp.stat('ac')}</b></span></div>
        <div className="eq-col">{col('right')}</div>
      </div>
      <h4>Hands</h4>
      <div className="eq-row">{hands}{hands.length === 0 && <span className="muted small">No hands to hold anything.</span>}</div>
      <p className="small muted">{stuck ? 'No free hand for Somatic components' : gear.hands.length > new Set(gear.hands.filter(Boolean)).size ? 'A hand is free for Somatic components' : `Somatic components with full hands: ${comp.somaticHandsFull.join(', ')}`}</p>
      {gear.afloat.length > 0 && <><h4>Out of your hands</h4><div className="eq-row">{gear.afloat.map((uid) => tile({ slot: 'afloat', uid }, '', 'slotHand'))}</div></>}
      <h4>Side arms{limits.side !== null && <span className={gear.side.length > limits.side ? 'bad' : 'muted'}> {gear.side.length} / {limits.side}</span>}</h4>
      <div className="eq-row">
        {gear.side.map((uid, i) => tile({ slot: 'side', uid }, '', 'slotSide', null, limits.side !== null && i >= limits.side))}
        {(limits.side === null || gear.side.length < limits.side) && tile({ slot: 'side' }, 'Add', 'slotSide')}
      </div>
      {comp.attunement && <>
        <h4>Attunement <button className="linkish small" disabled={!onSlots} onClick={onSlots} title="Change the number of slots"><span className={taken > slots ? 'bad' : ''}>{taken} / {slots}</span></button></h4>
        <div className="eq-row">
          {attuned.map((e, i) => tile({ slot: 'attune', uid: e.uid }, '', 'attune', null, i >= slots))}
          {going.map((a, i) => tile({ slot: 'attune', uid: a.uid }, '', 'attune', null, attuned.length + i >= slots))}
          {empties(slots - taken, (i, extra) => tile({ slot: 'attune', at: i }, 'Empty', 'attune', extra))}
        </div>
      </>}
      {col('below')}
      {gear.loose.length > 0 && <><h4>No slot for these</h4><div className="eq-row">{gear.loose.map((uid) => tile({ slot: 'loose', uid }, '', SLOT_ICONS[slotOfEntry(reg, byUid.get(uid)!)], null, true))}</div></>}

      {g.note && <p className="small eq-note" role="status">{g.note}</p>}
      {spot && <section className="eq-pick" aria-label="Choose what goes here">
        <header><strong>{cur ? label(cur) : spot.slot === 'attune' ? 'Attune to' : spot.slot === 'side' ? 'Side arm' : spot.slot === 'hand' ? handName(spot.at!) : def && nameOfSlot(def)}</strong>
          <button className="linkish" aria-label="Close" onClick={() => setSpot(null)}>✕</button></header>
        {cur && <div className="row">
          {spot.slot === 'side' && <button className="good" onClick={does(g.hold)}>Draw</button>}
          {spot.slot === 'hand' && !isShield(itemOf(reg, cur)) && <span className="seg"><button className={gear.hands.includes(cur.uid) ? 'on' : ''} aria-pressed={gear.hands.includes(cur.uid)} onClick={() => { if (!gear.hands.includes(cur.uid)) void g.hold(cur.uid) }}>Drawn</button><button className={gear.sheathed.includes(cur.uid) ? 'on' : ''} aria-pressed={gear.sheathed.includes(cur.uid)} onClick={() => void g.sheathe(cur.uid)}>Sheathed</button></span>}
          {spot.slot === 'hand' && !isShield(itemOf(reg, cur)) && (limits.side === null || gear.side.length < limits.side) && <button onClick={does(g.side)}>Make it a side arm</button>}
          {spot.slot !== 'attune' && <button onClick={does(g.off)}>{held && !isShield(itemOf(reg, cur)) ? 'Put away' : 'Take off'}</button>}
          <button onClick={() => onItem(cur.uid)}>Details</button>
        </div>}
        {cur && comp.attunement && offersAttunement(char, reg, cur) && <AttuneControls {...props} e={cur} onEnd={() => { if (spot.slot === 'attune') setSpot(null) }} />}
        <div className="eq-options">
          {list.map((e) => <button key={e.uid} disabled={!!e.in && spot.slot !== 'attune'} title={e.in && spot.slot !== 'attune' ? 'Take it out of the container to equip it' : undefined} onClick={() => choose(e)}>{label(e)}<small className="muted">{where(e)}</small></button>)}
          {!list.length && <p className="muted small">Nothing {cur ? 'else ' : ''}in the inventory {spot.slot === 'attune' ? 'needs attunement' : 'goes here'}.</p>}
        </div>
      </section>}
    </div>
  )
}

/** The same in a panel at the side, opened from the Actions tab. */
export function EquipmentPanel({ onClose, ...props }: TabProps & { onItem: (uid: string) => void; onSlots?: () => void; onClose: () => void }) {
  return inBody(<div className="sd-backdrop" onClick={onClose}><aside className="sd-panel eq-panel" role="dialog" aria-label="Equipment" onClick={(e) => e.stopPropagation()}>
    <header><h3>Equipment</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
    <Equipment {...props} />
  </aside></div>)
}
