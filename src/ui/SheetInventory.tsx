import { fitsIn } from '../engine/items'
import { DmgText } from './DmgText'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { itemOf, requiresAttunement } from '../engine/compute'
import { COIN_CP, walletCp } from '../engine/coins'
import { settingsOf } from '../engine/settings'
import type { ItemDef } from '../engine/types'
import { uid } from '../state'
import type { TabProps } from './common'
import { addToInventory, CartView, catOf, PossessionsEditor, Charges, ItemCatalog, ItemDetails, pieceWeight, rarityClass, useCart, canEquip } from './EquipmentTab'

import { isConfigurable } from '../engine/items'

type Inv = TabProps['char']['inventory'][number]
type Panel = { kind: 'item'; uid: string } | { kind: 'add' } | { kind: 'coins' } | { kind: 'possessions' } | null

const COINS: [string, string][] = [['pp', 'Platinum'], ['gp', 'Gold'], ['ep', 'Electrum'], ['sp', 'Silver'], ['cp', 'Copper']]
const RARITIES = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact']
const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder']
export const isContainer = (it?: ItemDef) => !!it && (!!it.tags?.includes('container') || it.capacity !== undefined)

/** Short type line under an item's name: "Light Armor", "Martial Weapon", "Wondrous item"… */
function typeLine(it: ItemDef) {
  if (it.type === 'weapon' || it.type === 'magic weapon') return [it.category && `${it.category[0].toUpperCase()}${it.category.slice(1)}`, it.ranged ? 'Ranged' : 'Melee', 'Weapon'].filter(Boolean).join(' ')
  if (it.type === 'armor' || it.type === 'magic armor') return `${it.armorType ? `${it.armorType[0].toUpperCase()}${it.armorType.slice(1)} ` : ''}Armor`
  if (it.type === 'shield') return 'Shield'
  return catOf(it) === 'Other gear' ? (it.type === 'gear' ? 'Adventuring gear' : it.type[0].toUpperCase() + it.type.slice(1)) : catOf(it)
}
const needsAttune = requiresAttunement

/** The Sheet's Inventory tab, D&D Beyond style: weight and coins on top, search and filters, a table, and side panels. */
export function SheetInventory(props: TabProps & { onSlots?: () => void }) {
  const { char, update, reg, comp } = props
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [panel, setPanel] = useState<Panel>(null)
  const st = settingsOf(char, reg)
  const enc = String(st.options.encumbrance ?? 'standard')
  const coins = Object.values(char.currency).reduce((a, b) => a + (b || 0), 0)
  const weight = comp.stat('carried')
  const cap = comp.stat('carryingCapacity'), drag = comp.stat('dragLimit')
  const encAt = comp.stat('encumberedAt'), heavyAt = comp.stat('heavilyEncumberedAt')
  const fx = new Set(comp.activeEffects)
  const o = st.options as Record<string, number>
  comp.stat('speed') // make sure the scaled walking speed has been worked out
  const pctOf = (_k: string) => { const d = comp.scaled.speed ?? 0; return d ? `${d > 0 ? '+' : '−'}${comp.units.distance(Math.abs(d))} Speed` : 'no Speed change' }
  const load = enc === 'none' ? '' : fx.has('immobileLoad') ? "Too heavy to move: Speed 0" : fx.has('overCapacity') ? `Over capacity: Speed at most ${comp.units.distance(5)}`
    : fx.has('loadOver') ? `Overloaded: ${pctOf('encOverSpeed')}, Disadvantage on Str/Dex/Con checks, saves and attacks`
    : fx.has('loadHeavy') ? `Heavily encumbered: ${pctOf('encHeavySpeed')}, Disadvantage on Str/Dex/Con checks`
    : fx.has('loadEncumbered') ? `Encumbered: ${pctOf('encMidSpeed')}` : fx.has('lightLoad') ? `Travelling light: ${pctOf('encLightSpeed')}`
    : fx.has('heavilyEncumbered') ? `Heavily encumbered: −${comp.units.distance(20)} Speed, Disadvantage on Str/Dex/Con rolls` : fx.has('encumbered') ? `Encumbered: −${comp.units.distance(10)} Speed` : 'Unencumbered'
  const w = (lb: number) => comp.units.weight(Math.round(lb * 10) / 10)
  const scaleMax = Math.max(drag, weight) || 1
  const marks: [number, string][] = enc === 'none' ? [] : [
    ...(enc === 'variant' ? [[encAt, 'Encumbered'], [heavyAt, 'Heavily encumbered']] as [number, string][] : []),
    ...(enc === 'graded' ? [[cap * o.encLightAt / 100, 'Light up to'], [cap * o.encMidAt / 100, 'Encumbered'], [cap * o.encHeavyAt / 100, 'Heavily encumbered']] as [number, string][] : []),
    [cap, 'Carrying capacity'], [drag, 'Drag / lift / push'],
  ]

  const { patch, toggleEquip } = invOps(props)
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const byUid = new Map(char.inventory.map((e) => [e.uid, e]))
  const parentOf = (e: Inv) => (e.in && byUid.has(e.in) ? e.in : undefined)
  // containers get their own section when worn, or when something is in them
  const containers = char.inventory.filter((e) => isContainer(itemOf(reg, e)) && (e.equipped || char.inventory.some((x) => x.in === e.uid)))
  const contName = containers.length === 1 ? itemOf(reg, containers[0])?.name ?? 'Container' : 'Containers'
  const FILTERS: [string, string][] = [['all', 'All'], ['equipment', 'Equipment'], ...(containers.length ? [['containers', contName]] as [string, string][] : []), ['attunement', 'Attunement'], ['other', 'Other possessions']]
  const shownFilter = FILTERS.some(([f]) => f === filter) ? filter : 'all'
  const rows = char.inventory.map((e) => ({ e, it: itemOf(reg, e) })).filter(({ e, it }) => {
    const hay = `${it?.name ?? ''} ${it?.type ?? ''} ${it?.rarity ?? ''} ${(it?.tags ?? []).join(' ')} ${e.notes ?? ''}`.toLowerCase()
    if (!words.every((w) => hay.includes(w))) return false
    if (shownFilter === 'equipment') return !!e.equipped && !parentOf(e)
    if (shownFilter === 'containers') return !!parentOf(e)
    if (shownFilter === 'attunement') return needsAttune(it)
    if (shownFilter === 'other') return false
    return true
  })
  const possessions = (char.possessions ?? []).filter((p) => (shownFilter === 'all' || shownFilter === 'other') && words.every((w) => `${p.name} ${p.note ?? ''}`.toLowerCase().includes(w)))
  type Group = { key: string; label: string; list: typeof rows; cont?: Inv }
  const groups: Group[] = shownFilter === 'all' || shownFilter === 'containers'
    ? ([
      ...(shownFilter === 'all' ? [{ key: 'eq', label: 'Equipment', list: rows.filter((r) => r.e.equipped && !parentOf(r.e) && canEquip(r.it)) }] : []),
      ...containers.map((c) => ({ key: c.uid, label: itemOf(reg, c)?.name ?? 'Container', list: rows.filter((r) => parentOf(r.e) === c.uid), cont: c })),
      ...(shownFilter === 'all' ? [{ key: 'loose', label: 'Not equipped', list: rows.filter((r) => !r.e.equipped && !parentOf(r.e) && canEquip(r.it)) }] : []),
      ...(shownFilter === 'all' ? [{ key: 'items', label: 'Other items', list: rows.filter((r) => !parentOf(r.e) && !canEquip(r.it)) }] : []),
    ] as Group[]).filter((g) => g.list.length || g.cont)
    : [{ key: shownFilter, label: FILTERS.find(([f]) => f === shownFilter)![1], list: rows }]
  const weightOf = (list: typeof rows) => list.reduce((w, r) => w + pieceWeight(r.it) * r.e.qty, 0)
  const contentsWeight = (u: string) => char.inventory.filter((x) => x.in === u).reduce((w, x) => w + pieceWeight(itemOf(reg, x)) * x.qty, 0)

  return (
    <div className="sinv">
      <div className="sinv-top">
        <div className="sinv-weight">
          <strong>Weight carried: {w(weight)}</strong>
          {load && <div className={`small sinv-load ${load === 'Unencumbered' ? 'muted' : load.startsWith('Travelling') ? 'good' : 'bad'}`}>{load}</div>}
          {enc !== 'none' && (
            <>
              <div className="load-bar" title={marks.map(([v, l]) => `${l}: ${w(v)}`).join('\n')}>
                <div className={`load-fill ${weight > cap ? 'over' : (enc === 'variant' && weight > encAt) || (enc === 'graded' && weight > cap * o.encMidAt / 100) ? 'warn' : ''}`} style={{ width: `${Math.min(100, (weight / scaleMax) * 100)}%` }} />
                {marks.map(([v, l]) => <span key={l} className="load-mark" style={{ left: `${(v / scaleMax) * 100}%` }} />)}
              </div>
              <div className="muted small load-legend">
                {marks.map(([v, l]) => <span key={l}>{l} <b>{w(v)}</b></span>)}
                {st.options.coinWeight ? <span>includes coins</span> : null}
              </div>
            </>
          )}
        </div>
        <button className="sinv-coins" onClick={() => setPanel({ kind: 'coins' })} title="Manage coins">
          {COINS.filter(([k]) => char.currency[k]).map(([k]) => <span key={k}><b>{(char.currency[k] ?? 0).toLocaleString()}</b><i className={`coin-dot coin-${k}`} />{k.toUpperCase()}</span>)}
          {!coins && <span className="muted">No coins</span>}
        </button>
      </div>
      <div className="sinv-search">
        <input type="search" placeholder="Search item names, types, rarities or tags" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="primary" onClick={() => setPanel({ kind: 'add' })}>Add items</button>
      </div>
      <div className="filter-chips sinv-filters">
        {FILTERS.map(([id, label]) => <button key={id} className={`chip ${shownFilter === id ? 'on' : ''}`} onClick={() => setFilter(id)}>{label}</button>)}
      </div>
      {shownFilter === 'attunement' ? <Attunement {...props} words={words} onItem={(u) => setPanel({ kind: 'item', uid: u })} /> : <>
      {shownFilter !== 'other' && <table className="inv sinv-table">
        <thead><tr><th>Active</th><th>Name</th><th className="num">Weight</th><th className="num">Qty</th><th className="num">Cost</th><th>Notes</th></tr></thead>
        {groups.filter((g) => shownFilter !== 'other' || g.list.length).map(({ key, label, list, cont }) => {
          const cit = cont && itemOf(reg, cont)
          const used = cont ? contentsWeight(cont.uid) : weightOf(list)
          return (
          <tbody key={key}>
            {(shownFilter === 'all' || shownFilter === 'containers') && <tr className="sinv-group"><td /><td colSpan={5}><b className={rarityClass(cit?.rarity)} style={cit?.color ? { color: cit.color } : undefined}>{label}</b> <span className="muted">({list.length})</span>
              {cit?.capacity !== undefined
                ? <span className={`small ${used > cit.capacity ? 'bad' : 'muted'}`}> · {w(used)} / {w(cit.capacity)}{used > cit.capacity ? ' · over capacity' : ''}</span>
                : <span className="muted small"> · {w(used)}</span>}
              {cit?.holds && (() => {
                const n = list.filter(({ it }) => fitsIn(cit, it)).reduce((k, { e }) => k + e.qty, 0)
                const wrong = list.filter(({ it }) => !fitsIn(cit, it))
                const over = cit.holds.count !== undefined && n > cit.holds.count
                return <span className={`small ${over || wrong.length ? 'bad' : 'muted'}`}> · {cit.holds.count !== undefined ? `${n} / ${cit.holds.count} ` : 'holds '}{cit.holds.label}{over ? ` · ${n - cit.holds.count!} too many` : ''}{wrong.length ? ` · ${wrong.map((x) => x.it?.name).join(', ')} doesn't fit` : ''}</span>
              })()}
              {cit?.weightless && <span className="muted small"> · doesn't count toward your load</span>}
              {cont && !cont.equipped && <span className="muted small"> · not equipped</span>}</td></tr>}
            {list.map(({ e, it }) => (
              <tr key={e.uid} className={`sinv-row ${parentOf(e) ? 'inside' : ''}`} onClick={() => setPanel({ kind: 'item', uid: e.uid })}>
                <td onClick={(ev) => ev.stopPropagation()}>{parentOf(e) ? <span className="muted small" title="In a container">↳</span> : !canEquip(it) ? null : <button className={`act-box ${e.equipped ? 'on' : ''}`} aria-pressed={!!e.equipped} aria-label={e.equipped ? 'Unequip' : 'Equip'} onClick={() => toggleEquip(e.uid)} />}</td>
                <td>
                  <span className={`sinv-name ${rarityClass(it?.rarity)} ${e.edits && Object.keys(e.edits).length ? 'edited' : ''}`} style={it?.color ? { color: it.color } : undefined}>
                    {it?.name ?? e.itemId}{e.edits && Object.keys(e.edits).length ? '*' : ''}</span>
                  {needsAttune(it) && (e.attuned ? <span className="attuned-mark small" title="Attuned"> ◆</span> : <span className="muted small" title="Requires attunement (not attuned)"> ◇</span>)}
                  {(it?.food ?? 0) > 0 && <small className="tag food-tag" title={`Food value ${it!.food} each · ${it!.food! * e.qty} in all`}>food {it!.food! * e.qty}</small>}
                  {it && <small className="muted block">{typeLine(it)}{it.rarity ? ` · ${it.rarity}` : ''}</small>}
                </td>
                <td className="num muted">{pieceWeight(it) ? comp.units.weight(Math.round(pieceWeight(it) * e.qty * 100) / 100) : '—'}</td>
                <td className="num">{e.qty}</td>
                <td className="num muted">{it?.rarity && !it.cost ? '—' : it?.cost ?? '—'}</td>
                <td className="muted small"><DmgText text={[it?.damage && `${it.damage} ${it.damageType ?? ''}`.trim(), ...(it?.extraDamage ?? []).map((x) => `+${x.dice} ${x.type}`), it?.ac && `AC ${it.ac}`].filter(Boolean).join(', ')} />{e.notes ? `${it?.damage || it?.ac ? ', ' : ''}${e.notes}` : ''}</td>
              </tr>
            ))}
            {list.length === 0 && <tr><td /><td colSpan={5} className="muted small">{cont ? 'Empty. Open an item and choose "Stored in" to put it here.' : 'Nothing here.'}</td></tr>}
          </tbody>
          )
        })}
      </table>}
      {(possessions.length > 0 || shownFilter === 'other') && (
        <table className="inv sinv-table sinv-poss">
          <thead><tr><th>Other possessions <span className="muted">({possessions.length})</span>
            <button className="linkish small sinv-group-act" onClick={() => setPanel({ kind: 'possessions' })}>{possessions.length ? 'Edit' : '+ Add possession'}</button></th>
            <th className="num">Qty</th><th>Notes</th></tr></thead>
          <tbody>
            {possessions.map((p) => <tr key={p.uid} className="sinv-row" onClick={() => setPanel({ kind: 'possessions' })}><td>{p.name || <span className="muted">Unnamed</span>}</td><td className="num">{p.qty}</td><td className="muted small">{p.note}</td></tr>)}
          </tbody>
        </table>
      )}
      {shownFilter !== 'other' && char.inventory.length === 0 && <p className="muted">Nothing yet. Use <b>Add items</b>.</p>}
      </>}

      {panel && createPortal(
        <div className="sd-backdrop" onClick={() => setPanel(null)}>
          <aside className="sd-panel sinv-panel" onClick={(e) => e.stopPropagation()} role="dialog">
            {panel.kind === 'add' && <AddItems {...props} onClose={() => setPanel(null)} />}
            {panel.kind === 'coins' && <Coins {...props} onClose={() => setPanel(null)} />}
            {panel.kind === 'possessions' && <><PanelHead title="Other possessions" onClose={() => setPanel(null)} />
              <p className="muted small">Things you carry that aren't items, like a letter or a keepsake. The same list as in Build → Equipment.</p>
              <PossessionsEditor char={char} update={update} /></>}
            {panel.kind === 'item' && <ItemPanel {...props} u={panel.uid} patch={patch} toggleEquip={toggleEquip} onClose={() => setPanel(null)} />}
          </aside>
        </div>, document.body)}
    </div>
  )
}

function PanelHead({ title, onClose }: { title: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return <header><h3>{title}</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
}

/** The item catalog, for adding straight to the inventory from the sheet. */
function AddItems({ update, reg, comp, char, onClose }: TabProps & { onClose: () => void }) {
  const [added, setAdded] = useState<Record<string, number>>({})
  const add = (it: ItemDef) => {
    update((c) => { addToInventory(reg, c.inventory, it, it.bundle || 1); return c })
    setAdded((a) => ({ ...a, [it.id + (it.variantId ?? '') + (it.baseId ?? '')]: (a[it.id + (it.variantId ?? '') + (it.baseId ?? '')] ?? 0) + 1 }))
  }
  const [name, setName] = useState('')
  const [mode, setMode] = useState<'free' | 'shop'>(() => (localStorage.getItem('dnd.addMode') === 'shop' ? 'shop' : 'free'))
  const pick = (m: 'free' | 'shop') => { setMode(m); localStorage.setItem('dnd.addMode', m) }
  const shop = useCart({ char, update, reg })
  return (
    <>
      <PanelHead title={mode === 'shop' ? 'Shop' : 'Add items'} onClose={onClose} />
      <div className="seg add-mode">
        <button className={mode === 'free' ? 'on' : ''} onClick={() => pick('free')}>Add</button>
        <button className={mode === 'shop' ? 'on' : ''} onClick={() => pick('shop')}>Shop{shop.cart.length ? ` (${shop.cart.reduce((n, l) => n + l.qty, 0)})` : ''}</button>
      </div>
      {mode === 'shop' && <CartView update={update} shop={shop} />}
      {mode === 'free' && <div className="temp-add">
        <input placeholder="Or add a custom item by name" value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) { const u = uid(); update((c) => { c.inventory.push({ uid: u, custom: { id: `custom_${u}`, name: name.trim(), type: 'gear' }, qty: 1 }); return c }); setName('') } }} />
        <button disabled={!name.trim()} onClick={() => { const u = uid(); update((c) => { c.inventory.push({ uid: u, custom: { id: `custom_${u}`, name: name.trim(), type: 'gear' }, qty: 1 }); return c }); setName('') }}>Add</button>
      </div>}
      <ItemCatalog reg={reg} comp={comp} actions={(it, pv, { blocked, choose }) => {
        const n = added[pv.id + (pv.variantId ?? '') + (pv.baseId ?? '')]
        if (mode === 'shop') {
          const c = shop.inCart(pv)
          return (
            <span className="buy-actions">
              {pv.cost && <span className="price">{pv.cost}</span>}
              {blocked ? <button onClick={choose}>Choose…</button>
                : <button className="good" onClick={() => shop.addToCart(pv)} title={pv.bundle ? `A bundle of ${pv.bundle} for ${pv.cost}` : undefined}>Add {pv.bundle ? `${pv.bundle} ` : ''}to cart{c ? ` (${c.qty * (pv.bundle || 1)})` : ''}</button>}
            </span>
          )
        }
        return (
          <span className="buy-actions">
            {blocked ? <button onClick={choose}>Choose…</button>
              : <button className="good" onClick={() => add(pv)} title={pv.bundle ? `Adds ${pv.bundle} ${pv.name} (sold in bundles of ${pv.bundle})` : isConfigurable(it) ? `Add ${pv.name}` : undefined}>Add{pv.bundle ? ` ${pv.bundle}` : ''}{n ? ` (${n * (pv.bundle || 1)})` : ''}</button>}
          </span>
        )
      }} />
    </>
  )
}

/** Coins: each kind, adjust by an amount, total worth. */
function Coins({ char, update, onClose }: TabProps & { onClose: () => void }) {
  const [amt, setAmt] = useState<Record<string, string>>({})
  const set = (k: string, v: number) => update((c) => ({ ...c, currency: { ...c.currency, [k]: Math.max(0, v) } }))
  const worth = walletCp(char.currency) / 100
  return (
    <>
      <PanelHead title="Currency" onClose={onClose} />
      <table className="coin-table">
        <tbody>
          {COINS.map(([k, name]) => {
            const n = parseInt(amt[k] ?? '', 10) || 0
            return (
              <tr key={k}>
                <td><i className={`coin-dot big coin-${k}`} /></td>
                <td><b>{name}</b><small className="muted block">{k.toUpperCase()} · {COIN_CP[k] >= 100 ? `${COIN_CP[k] / 100} GP` : `${COIN_CP[k]} CP`}</small></td>
                <td><input type="number" min={0} className="qty-in" value={char.currency[k] ?? 0} onChange={(e) => set(k, +e.target.value || 0)} /></td>
                <td className="coin-adj">
                  <input type="number" min={0} placeholder="±" className="qty-in" value={amt[k] ?? ''} onChange={(e) => setAmt({ ...amt, [k]: e.target.value })} />
                  <button disabled={!n} onClick={() => { set(k, (char.currency[k] ?? 0) + n); setAmt({ ...amt, [k]: '' }) }}>Add</button>
                  <button disabled={!n || n > (char.currency[k] ?? 0)} onClick={() => { set(k, (char.currency[k] ?? 0) - n); setAmt({ ...amt, [k]: '' }) }}>Spend</button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="coin-total">Total worth <b>{(Math.round(worth * 100) / 100).toLocaleString()} GP</b></p>
    </>
  )
}

/** One item: its details, quantity, equip, remove, and everything about it you can change for this character. */
function ItemPanel({ char, reg, comp, update, u, patch, toggleEquip, onClose }: TabProps & {
  u: string; patch: (u: string, fn: (e: Inv) => void) => void; toggleEquip: (u: string) => void; onClose: () => void
}) {
  const e = char.inventory.find((x) => x.uid === u)
  if (!e) return <PanelHead title="Item removed" onClose={onClose} />
  const it = itemOf(reg, e)
  const base = itemOf(reg, { ...e, edits: undefined })
  const ed = e.edits ?? {}
  const setEdit = (k: keyof ItemDef, v: unknown) => patch(u, (x) => {
    const n = { ...(x.edits ?? {}) } as Record<string, unknown>
    if (v === undefined || v === '' || (base && JSON.stringify(base[k]) === JSON.stringify(v))) delete n[k]; else n[k] = v
    x.edits = Object.keys(n).length ? n as Partial<ItemDef> : undefined
  })
  const isWeapon = !!it?.damage || it?.type === 'weapon' || it?.type === 'magic weapon'
  const extra = it?.extraDamage ?? []
  const mark = (k: keyof ItemDef) => (k in ed ? <span className="ovr-tag">changed</span> : null)
  return (
    <>
      <PanelHead title={<span className={rarityClass(it?.rarity)} style={it?.color ? { color: it.color } : { color: 'var(--rar, inherit)' }}>{it?.name ?? e.itemId}</span>} onClose={onClose} />
      <div className="sinv-actions">
        {!canEquip(it) ? null : e.in && !e.equipped
          ? <span title="Take it out of the container to equip it"><button className="equip" disabled>Equip</button></span>
          : <button className={`equip ${e.equipped ? 'on' : ''}`} onClick={() => toggleEquip(u)}>{e.equipped ? 'Equipped' : 'Equip'}</button>}
        <span className="qty">
          <button onClick={() => patch(u, (x) => { x.qty = Math.max(1, x.qty - 1) })}>−</button>
          <input type="number" className="qty-in" min={1} value={e.qty} onChange={(ev) => patch(u, (x) => { x.qty = Math.max(1, Math.floor(+ev.target.value || 1)) })} />
          <button onClick={() => patch(u, (x) => { x.qty += 1 })}>+</button>
        </span>
        <button className="danger" onClick={() => { update((c) => ({ ...c, inventory: c.inventory.filter((x) => x.uid !== u).map((x) => (x.in === u ? { ...x, in: undefined } : x)) })); onClose() }}>Remove</button>
      </div>
      {needsAttune(it) && <AttuneToggle {...{ char, reg, comp }} e={e} patch={patch} />}
      <StoredIn char={char} reg={reg} e={e} patch={patch} />
      {it && <Charges it={it} e={e} patch={(fn) => patch(u, fn)} />}
      {it && <ItemDetails item={it} />}

      <details className="feat-custom" open={!!e.edits}>
      <summary>Customize {e.edits ? <span className="muted small">· {Object.keys(e.edits).length} changed</span> : null}</summary>
      <div className="sinv-edit">
        <label>Name {mark('name')}<input value={it?.name ?? ''} onChange={(ev) => setEdit('name', ev.target.value)} /></label>
        <label>Colour {mark('color')}
          <span className="row tight"><input type="color" value={it?.color ?? '#d8dbe0'} onChange={(ev) => setEdit('color', ev.target.value)} />
            {'color' in ed && <button className="linkish small" onClick={() => setEdit('color', undefined)}>use rarity colour</button>}</span>
        </label>
        <label>Rarity {mark('rarity')}
          <select value={it?.rarity ?? ''} onChange={(ev) => setEdit('rarity', ev.target.value || undefined)}>
            <option value="">None (mundane)</option>
            {RARITIES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label>Cost {mark('cost')}<input placeholder="e.g. 15 gp" value={it?.cost ?? ''} onChange={(ev) => setEdit('cost', ev.target.value)} /></label>
        <label>Weight ({comp.units.weightUnit}) {mark('weight')}<input type="number" min={0} step="any" value={it?.weight !== undefined ? Math.round(comp.units.weightValue(it.weight) * 100) / 100 : ''}
          onChange={(ev) => setEdit('weight', ev.target.value === '' ? undefined : +ev.target.value / (comp.units.weightValue(1) || 1))} /></label>
        <label>Food value {mark('food')}<input type="number" min={0} placeholder="0 (Rations: 10)" value={it?.food ?? ''} onChange={(ev) => setEdit('food', ev.target.value === '' ? undefined : Math.max(0, +ev.target.value))} /></label>
        <label className="wide">Notes<input value={e.notes ?? ''} onChange={(ev) => patch(u, (x) => { x.notes = ev.target.value || undefined })} /></label>
        {isWeapon && <>
          <label>Damage {mark('damage')}<input placeholder="e.g. 1d8" value={it?.damage ?? ''} onChange={(ev) => setEdit('damage', ev.target.value)} /></label>
          <label>Damage type {mark('damageType')}
            <select value={it?.damageType ?? ''} onChange={(ev) => setEdit('damageType', ev.target.value)}>
              {DAMAGE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <div className="wide">
            <span className="lbl">Extra damage {mark('extraDamage')}</span>
            {extra.map((x, i) => (
              <div key={i} className="row tight extra-dmg">
                <input placeholder="1d6" value={x.dice} onChange={(ev) => setEdit('extraDamage', extra.map((y, j) => (j === i ? { ...y, dice: ev.target.value } : y)))} />
                <select value={x.type} onChange={(ev) => setEdit('extraDamage', extra.map((y, j) => (j === i ? { ...y, type: ev.target.value } : y)))}>
                  {DAMAGE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
                <button className="link danger" onClick={() => setEdit('extraDamage', extra.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            <button className="small" onClick={() => setEdit('extraDamage', [...extra, { dice: '1d6', type: 'fire' }])}>+ Add damage</button>
          </div>
          <label>Two-handed damage {mark('versatile')}<input placeholder="versatile only, e.g. 1d10" value={it?.versatile ?? ''} onChange={(ev) => setEdit('versatile', ev.target.value || undefined)} /></label>
          <label>Magic bonus {mark('bonus')}<input type="number" placeholder="0" value={it?.bonus ?? ''} onChange={(ev) => setEdit('bonus', ev.target.value === '' ? undefined : Math.floor(+ev.target.value))} /></label>
          <label>Melee or ranged {mark('ranged')}
            <select value={it?.ranged ? 'ranged' : 'melee'} onChange={(ev) => setEdit('ranged', (ev.target.value === 'ranged') === !!base?.ranged ? undefined : ev.target.value === 'ranged')}>
              <option value="melee">Melee</option><option value="ranged">Ranged</option>
            </select>
          </label>
          <label>Range {mark('range')}<input placeholder="e.g. 80/320 ft" value={it?.range ?? ''} onChange={(ev) => setEdit('range', ev.target.value || undefined)} /></label>
          <label>Attack stat {mark('attackAbility')}
            <select value={it?.attackAbility ?? ''} onChange={(ev) => setEdit('attackAbility', ev.target.value || undefined)}>
              <option value="">Worked out (Finesse, ranged…)</option>
              {reg.rules.abilities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
          <label>Proficient {mark('proficient')}
            <select value={it?.proficient === undefined ? '' : it.proficient ? 'yes' : 'no'} onChange={(ev) => setEdit('proficient', ev.target.value === '' ? undefined : ev.target.value === 'yes')}>
              <option value="">From your proficiencies</option><option value="yes">Yes</option><option value="no">No</option>
            </select>
          </label>
        </>}
      </div>
      {e.edits && <button className="mt" onClick={() => patch(u, (x) => { x.edits = undefined })}>Undo all changes</button>}
      </details>
    </>
  )
}

/** Which container an item is in. Putting it in one unequips it; a container can't go inside itself or its own contents. */
function StoredIn({ char, reg, e, patch }: Pick<TabProps, 'char' | 'reg'> & { e: Inv; patch: (u: string, fn: (e: Inv) => void) => void }) {
  const inside = (c: Inv): boolean => { const seen = new Set<string>(); for (let x: Inv | undefined = c; x && !seen.has(x.uid); x = char.inventory.find((y) => y.uid === x!.in)) { if (x.uid === e.uid) return true; seen.add(x.uid) } return false }
  const me = itemOf(reg, e)
  const options = char.inventory.filter((c) => c.uid !== e.uid && isContainer(itemOf(reg, c)) && !inside(c) && (fitsIn(itemOf(reg, c), me) || c.uid === e.in))
  if (!options.length) return null
  return (
    <label className="stored-in">Stored in
      <select value={e.in ?? ''} onChange={(ev) => patch(e.uid, (x) => { x.in = ev.target.value || undefined; if (x.in) x.equipped = false })}>
        <option value="">On you (not in a container)</option>
        {options.map((c) => { const it = itemOf(reg, c); return <option key={c.uid} value={c.uid}>{it?.name}{it?.capacity !== undefined ? ` (holds ${it.capacity} lb)` : it?.holds ? ` (holds ${it.holds.count !== undefined ? `${it.holds.count} ` : ''}${it.holds.label})` : ''}{c.equipped ? '' : ' · not equipped'}</option> })}
      </select>
    </label>
  )
}

/** Attune / end attunement, with the slot limit. */
function AttuneToggle({ char, reg, comp, e, patch }: Pick<TabProps, 'char' | 'reg' | 'comp'> & { e: Inv; patch: (u: string, fn: (e: Inv) => void) => void }) {
  const slots = comp.stat('attunementSlots')
  const used = char.inventory.filter((x) => x.attuned && requiresAttunement(itemOf(reg, x))).length
  const full = !e.attuned && used >= slots
  return (
    <div className="attune-row">
      <span title={full ? `All ${slots} attunement slots are in use. End attunement with another item first.` : undefined}>
        <button className={`act-box ${e.attuned ? 'on' : ''}`} disabled={full} aria-pressed={!!e.attuned} onClick={() => patch(e.uid, (x) => { x.attuned = !x.attuned || undefined })} />
      </span>
      <span>{e.attuned ? 'Attuned' : 'Attune'} <span className="muted small">· {used} / {slots} slots used</span></span>
    </div>
  )
}

/** The Attunement view: your slots on the left, items that need attunement on the right. */
function Attunement({ char, reg, comp, update, words, onItem, onSlots }: TabProps & { words: string[]; onItem: (u: string) => void; onSlots?: () => void }) {
  const slots = Math.max(0, comp.stat('attunementSlots'))
  const need = char.inventory.map((e) => ({ e, it: itemOf(reg, e) })).filter(({ it }) => requiresAttunement(it))
  const attuned = need.filter(({ e }) => e.attuned)
  const used = attuned.length
  const toggle = (u: string) => update((c) => ({ ...c, inventory: c.inventory.map((x) => (x.uid === u ? { ...x, attuned: !x.attuned || undefined } : x)) }))
  const match = ({ it }: { it?: ItemDef }) => words.every((w) => `${it?.name ?? ''} ${it?.type ?? ''} ${it?.rarity ?? ''}`.toLowerCase().includes(w))
  const name = (e: Inv, it?: ItemDef) => (
    <span className={`sinv-name ${rarityClass(it?.rarity)}`} style={it?.color ? { color: it.color } : undefined}>{it?.name ?? e.itemId}{e.edits && Object.keys(e.edits).length ? '*' : ''}</span>
  )
  return (
    <div className="attune">
      <section>
        <h4>Attuned items <button className={`linkish small ${comp.adjusted.attunementSlots?.length || (char.statAdjust?.override?.attunementSlots ?? null) !== null ? 'overridden' : ''}`} onClick={onSlots} title="Change the number of slots">{used} / {slots} slots</button></h4>
        <ul className="attune-slots">
          {attuned.map(({ e, it }, i) => (
            <li key={e.uid} className={`attune-slot filled ${i >= slots ? 'over' : ''}`} onClick={() => onItem(e.uid)}>
              {name(e, it)}{it && <small className="muted block">{typeLine(it)}{i >= slots ? ' · over the limit' : ''}</small>}
            </li>
          ))}
          {Array.from({ length: Math.max(0, slots - used) }, (_, i) => <li key={`empty${i}`} className="attune-slot empty muted small">Empty slot</li>)}
        </ul>
      </section>
      <section>
        <h4>Items requiring attunement</h4>
        {need.length === 0 ? <p className="muted small">None of your items need attunement.</p> : (
          <ul className="attune-list">
            {need.filter(match).map(({ e, it }) => {
              const full = !e.attuned && used >= slots
              return (
                <li key={e.uid}>
                  <span title={full ? `All ${slots} slots are in use. End attunement with another item first.` : e.attuned ? 'End attunement' : 'Attune'}>
                    <button className={`act-box ${e.attuned ? 'on' : ''}`} disabled={full} aria-pressed={!!e.attuned} onClick={() => toggle(e.uid)} />
                  </span>
                  <span className="attune-item" onClick={() => onItem(e.uid)}>
                    {name(e, it)}{it && <small className="muted block">{typeLine(it)}{it.rarity ? ` · ${it.rarity}` : ''}</small>}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

/** Changing one inventory entry, and equipping (one armor and one shield at a time, never from a container). */
function invOps({ update, reg }: Pick<TabProps, 'update' | 'reg'>) {
  const patch = (u: string, fn: (e: Inv) => void) => update((c) => { const e = c.inventory.find((x) => x.uid === u); if (e) fn(e); return c })
  const toggleEquip = (u: string) => update((c) => {
    const e = c.inventory.find((x) => x.uid === u)!
    const it = itemOf(reg, e)
    const on = !e.equipped
    if (on && e.in) return c // must be on your person to equip
    if (on && it && (it.type === 'armor' || it.type === 'shield')) for (const o of c.inventory) if (o !== e && itemOf(reg, o)?.type === it.type) o.equipped = false
    e.equipped = on
    return c
  })
  return { patch, toggleEquip }
}

/** An item's side panel (equip, quantity, customize…), opened from elsewhere on the sheet, e.g. a weapon in Actions. */
export function ItemSidePanel({ u, onClose, ...props }: TabProps & { u: string; onClose: () => void }) {
  const { patch, toggleEquip } = invOps(props)
  return createPortal(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel sinv-panel" onClick={(e) => e.stopPropagation()} role="dialog">
        <ItemPanel {...props} u={u} patch={patch} toggleEquip={toggleEquip} onClose={onClose} />
      </aside>
    </div>, document.body)
}
