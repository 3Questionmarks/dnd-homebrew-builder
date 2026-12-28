import { attune, attuneFirst, attuneNow, attuneStop, attuneTime, attunedTo, attuningTo, busyWith, endAttunement, IDENTIFY, identifyTime, mysteries, offersAttunement, queueOf } from '../engine/attunement'
import { askText } from '../engine/busy'
import { passTime } from '../engine/clock'
import { itemOf, requiresAttunement } from '../engine/compute'
import { heldBy } from '../engine/curses'
import { typeLine } from '../engine/items'
import { hoursOf } from '../engine/projects'
import type { Attuning, Character, InventoryEntry, ItemDef } from '../engine/types'
import { askLift } from './askLift'
import type { TabProps } from './common'
import { rarityClass } from './EquipmentTab'

/** "1 hour", "30 minutes" */
export const span = (s: number) => { const m = Math.ceil(s / 60); return m < 60 ? `${m} minute${m === 1 ? '' : 's'}` : `${hoursOf(s / 3600)} hour${s === 3600 ? '' : 's'}` }

const DOING = { ammo: 'Recovering', work: 'Working', other: 'Doing it', cast: 'Casting' }
export function AttuneBar({ a, waits }: { a: Attuning; waits?: boolean }) {
  const doing = a.task ? DOING[a.task.kind] : a.identify ? 'Identifying' : 'Attuning'
  return <span className="proj-bar" role="progressbar" aria-label={askText(a)} aria-valuemin={0} aria-valuemax={a.need} aria-valuenow={a.done}><i style={{ width: `${(a.done / a.need) * 100}%` }} /><span>{waits && !a.done ? 'Next' : doing} · {span(a.need - a.done)} left</span></span>
}

/** Attune, how far along it is, or end it. */
export function AttuneControls({ e, char, reg, comp, update, onEnd }: TabProps & { e: InventoryEntry; onEnd?: () => void }) {
  const slots = Math.max(0, comp.stat('attunementSlots')), list = attuningTo(char), at = list.find((a) => a.uid === e.uid), stop = attuneStop(char, reg, slots, e.uid)
  const go = (fn: (c: Character) => Character | null) => () => update((c) => fn(c) ?? c), by = heldBy(char, reg, e.uid)
  const end = async () => { if (!by) update((c) => endAttunement(c, e.uid)); else if (!await askLift(update, reg, by)) return; onEnd?.() }
  if (e.attuned) return <button onClick={() => void end()}>End attunement</button>
  if (at) return <span className="attune-going"><AttuneBar a={at} waits={queueOf(char)[0]?.uid !== e.uid} />
    {!reg.campaign?.time && <button onClick={go((c) => passTime(attuneFirst(c, e.uid), at.need - at.done, reg))}>Pass {span(at.need - at.done)}</button>}
    <button onClick={go((c) => attuneNow(c, e.uid))}>Attune now</button><button onClick={() => void end()}>Cancel</button></span>
  return <span className="attune-going" title={stop || undefined}><button disabled={!!stop} onClick={go((c) => attune(c, reg, slots, e.uid))}>Attune</button>
    {attuneTime(char, reg, itemOf(reg, e)) > 0 && <button disabled={!!stop} onClick={go((c) => (attuneStop(c, reg, slots, e.uid) ? null : attuneNow(c, e.uid)))}>Attune now</button>}</span>
}

/** In an item's panel. */
export function AttuneRow(props: TabProps & { e: InventoryEntry }) {
  const { char, reg, comp } = props
  return <div className="attune-row"><AttuneControls {...props} /><span className="muted small">{attunedTo(char, reg).length + attuningTo(char).length} / {comp.stat('attunementSlots')} slots used</span></div>
}

/** In a rest: what to attune to while it lasts. */
export function AttunePicker({ char, reg, comp, picked, set }: Omit<TabProps, 'update'> & { picked: string[]; set: (p: string[]) => void }) {
  const slots = Math.max(0, comp.stat('attunementSlots')), going = attuningTo(char)
  const list = comp.attunement ? char.inventory.filter((e) => !e.attuned && offersAttunement(char, reg, e)) : [], unknown = mysteries(char, reg) ? char.inventory.filter((e) => e.unid && !e.unid.done) : []
  if (!list.length && !unknown.length) return null
  // one item is done one way or the other, so picking one takes back the other
  const flip = (key: string, other: string) => set(picked.includes(key) ? picked.filter((u) => u !== key) : [...picked.filter((u) => u !== other), key])
  const chip = (key: string, other: string, name: string | undefined, time: number, stop = '') => { const n = picked.indexOf(key)
    return <button key={key} className={`role-chip ${n >= 0 ? 'on' : ''}`} aria-pressed={n >= 0} disabled={!!stop} title={stop || undefined} onClick={() => flip(key, other)}>{picked.length > 1 && n >= 0 ? `${n + 1}. ` : ''}{name} <small>{span(time)}</small></button> }
  // picked ones take their slots, so the next is checked against them
  const as: Character = { ...char, settings: { ...char.settings, attuning: [...going, ...picked.filter((u) => !u.startsWith(IDENTIFY) && !going.some((a) => a.uid === u)).map((uid) => ({ uid, name: '', done: 0, need: 1 }))] } }
  return <>
    {list.length > 0 && <><h4>Attune to</h4><div className="row wrap">{list.map((e) => {
      const at = going.find((a) => a.uid === e.uid), it = itemOf(reg, e)
      return chip(e.uid, IDENTIFY + e.uid, it?.name, at ? at.need - at.done : attuneTime(char, reg, it), picked.includes(e.uid) ? '' : attuneStop(as, reg, slots, e.uid)) })}</div></>}
    {unknown.length > 0 && <><h4>Identify</h4><div className="row wrap">{unknown.map((e) => {
      const at = busyWith(char).find((a) => a.identify && a.uid === e.uid)
      return chip(IDENTIFY + e.uid, e.uid, itemOf(reg, e)?.name, at ? at.need - at.done : identifyTime(char, reg)) })}</div></>}
  </>
}

/** The Attunement view: your slots on the left, items that need attunement on the right. */
export function Attunement({ words, onItem, onSlots, ...props }: TabProps & { words: string[]; onItem: (u: string) => void; onSlots?: () => void }) {
  const { char, reg, comp } = props, slots = Math.max(0, comp.stat('attunementSlots')), going = attuningTo(char)
  const need = char.inventory.map((e) => ({ e, it: itemOf(reg, e) })).filter(({ e, it }) => requiresAttunement(it) || (e.unid && (e.attuned || going.some((a) => a.uid === e.uid))))
  const used = [...need.filter(({ e }) => e.attuned), ...need.filter(({ e }) => going.some((a) => a.uid === e.uid))]
  const match = ({ it }: { it?: ItemDef }) => words.every((w) => `${it?.name ?? ''} ${it?.type ?? ''} ${it?.rarity ?? ''}`.toLowerCase().includes(w))
  const name = (e: InventoryEntry, it?: ItemDef) => (
    <span className={`sinv-name ${rarityClass(it?.rarity)}`} style={it?.color ? { color: it.color } : undefined}>{it?.name ?? e.itemId}{e.edits && Object.keys(e.edits).length ? '*' : ''}</span>
  )
  return (
    <div className="attune">
      <section>
        <h4>Attuned items <button className={`linkish small ${comp.adjusted.attunementSlots?.length || (char.statAdjust?.override?.attunementSlots ?? null) !== null ? 'overridden' : ''}`} onClick={onSlots} title="Change the number of slots">{used.length} / {slots} slots</button></h4>
        <ul className="attune-slots">
          {used.map(({ e, it }, i) => { const at = going.find((a) => a.uid === e.uid)
            return <li key={e.uid} className={`attune-slot filled ${i >= slots ? 'over' : ''}`} onClick={() => onItem(e.uid)}>
              {name(e, it)}{at ? <AttuneBar a={at} waits={queueOf(char)[0]?.uid !== at.uid} /> : it && <small className="muted block">{typeLine(it)}{i >= slots ? ' · over the limit' : ''}</small>}
            </li> })}
          {Array.from({ length: Math.max(0, slots - used.length) }, (_, i) => <li key={`empty${i}`} className="attune-slot empty muted small">Empty slot</li>)}
        </ul>
      </section>
      <section>
        <h4>Items requiring attunement</h4>
        {need.length === 0 ? <p className="muted small">None of your items need attunement.</p> : (
          <ul className="attune-list">
            {need.filter(match).map(({ e, it }) => <li key={e.uid}>
              <span className="attune-item" onClick={() => onItem(e.uid)}>{name(e, it)}{it && <small className="muted block">{typeLine(it)}{it.rarity ? ` · ${it.rarity}` : ''}</small>}</span>
              <AttuneControls {...props} e={e} />
            </li>)}
          </ul>
        )}
      </section>
    </div>
  )
}
