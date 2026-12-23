import { OffTag } from './OffTag'
import { Section } from './access'
import { carryCalc, type CarryId } from './SheetDetail'
import { eatNow } from '../engine/daily'
import { fitsIn } from '../engine/items'
import { Cost, Cp } from './Coin'
import { DmgText } from './DmgText'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { itemOf, requiresAttunement } from '../engine/compute'
import { costCp, CURRENCIES, formatCp, receive, walletCp } from '../engine/coins'
import { settingsOf } from '../engine/settings'
import type { ItemDef } from '../engine/types'
import { uid } from '../state'
import type { TabProps } from './common'
import { CarriedForParty, GiveToParty, PutInPartyGold } from './PartyStash'
import { addToInventory, CartView, catOf, useItemFilters, PossessionsEditor, Charges, ItemCatalog, ItemDetails, pieceWeight, rarityClass, useCart, canEquip, Configurator, baseWord } from './EquipmentTab'

import { isConfigurable, needsBase } from '../engine/items'

type Inv = TabProps['char']['inventory'][number]
type Panel = { kind: 'item'; uid: string } | { kind: 'add' } | { kind: 'coins' } | { kind: 'possessions' } | null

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
export function SheetInventory(props: TabProps & { onSlots?: () => void; onCarry?: (id: CarryId) => void }) {
  const { char, update, reg, comp } = props
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [panel, setPanel] = useState<Panel>(null)
  const st = settingsOf(char, reg)
  const enc = String(st.options.encumbrance ?? 'standard')
  const weight = comp.stat('carried')
  const cap = comp.stat('carryingCapacity'), drag = comp.stat('dragLimit')
  const encAt = comp.stat('encumberedAt'), heavyAt = comp.stat('heavilyEncumberedAt')
  const fx = new Set(comp.activeEffects)
  const o = st.options as Record<string, number>
  comp.stat('speed') // make sure the scaled walking speed has been worked out
  // only encumbrance's own change to walking speed, not Haste or Dash on top
  const ENC_NAME: Record<string, string> = { encOverSpeed: 'Overloaded', encHeavySpeed: 'Heavily encumbered', encMidSpeed: 'Encumbered', encLightSpeed: 'Travelling light' }
  const pctOf = (k: string) => { const d = (comp.adjusted.speed ?? []).filter((a) => a.source.split(': ').at(-1) === ENC_NAME[k]).reduce((n, a) => n + a.delta, 0); return d ? `${d > 0 ? '+' : '−'}${comp.units.distance(Math.abs(d))} Speed` : 'no Speed change' }
  const load = enc === 'none' ? '' : fx.has('immobileLoad') ? "Too heavy to move: Speed 0" : fx.has('overCapacity') ? `Over capacity: Speed at most ${comp.units.distance(5)}`
    : fx.has('loadOver') ? `Overloaded: ${pctOf('encOverSpeed')}, Disadvantage on Str/Dex/Con checks, saves and attacks`
    : fx.has('loadHeavy') ? `Heavily encumbered: ${pctOf('encHeavySpeed')}, Disadvantage on Str/Dex/Con checks`
    : fx.has('loadEncumbered') ? `Encumbered: ${pctOf('encMidSpeed')}` : fx.has('lightLoad') ? `Travelling light: ${pctOf('encLightSpeed')}`
    : fx.has('heavilyEncumbered') ? `Heavily encumbered: −${comp.units.distance(20)} Speed, Disadvantage on Str/Dex/Con rolls` : fx.has('encumbered') ? `Encumbered: −${comp.units.distance(10)} Speed` : 'Unencumbered'
  const w = (lb: number) => comp.units.weight(Math.round(lb * 10) / 10)
  const scaleMax = Math.max(drag, weight) || 1
  const marks: [number, string][] = enc === 'none' ? [] : [
    ...(enc === 'variant' ? [[encAt, 'Encumbered'], [heavyAt, 'Heavily encumbered']] as [number, string][] : []),
    ...(enc === 'graded' ? [[comp.stat('gradedLightAt'), 'Light up to'], [comp.stat('gradedMidAt'), 'Encumbered'], [comp.stat('gradedHeavyAt'), 'Heavily encumbered']] as [number, string][] : []),
    [cap, 'Carrying capacity'], [drag, 'Drag / lift / push'],
  ]

  // the hover tip on the weight section: the rule, and how each limit is worked out
  const cc = carryCalc(char, comp, reg)
  const tipLine = (label: string, v: number, k: number, share: number) => {
    const plain = cc.str * k * cc.mult * (1 + cc.bPct / 100) + cc.bLb * share
    return `${label}: ${w(v)} = ${cc.calc(k, share)}${Math.abs(plain - v) > 0.05 ? ' (then changed on the sheet or by a feature)' : ''}`
  }
  const encTip = [
    `Rule: ${cc.ruleName}`,
    `Size: ${cc.sizeName} (×${cc.mult})`,
    ...(cc.bPct || cc.bLb ? [`Rules bonus: ${[cc.bPct && `${cc.bPct > 0 ? '+' : ''}${cc.bPct}%`, cc.bLb && `${cc.bLb > 0 ? '+' : ''}${cc.bLb} lb`].filter(Boolean).join(', ')}`] : []),
    '',
    ...(enc === 'variant' ? [tipLine('Encumbered over', encAt, 5, 1 / 3), tipLine('Heavily encumbered over', heavyAt, 10, 2 / 3)] : []),
    tipLine('Carrying capacity', cap, 15, 1),
    ...(enc === 'graded' ? [`Light up to ${w(comp.stat('gradedLightAt'))} (${o.encLightAt}% of capacity), encumbered over ${w(comp.stat('gradedMidAt'))} (${o.encMidAt}%), heavily encumbered over ${w(comp.stat('gradedHeavyAt'))} (${o.encHeavyAt}%)`] : []),
    tipLine('Drag / lift / push', drag, 30, 2),
    '',
    `Carried: ${w(weight)}${st.options.coinWeight ? ` (coins ${w(coinWeight(char, comp, reg))})` : ''}`,
    'Click to change these for this character',
  ].join('\n')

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
        <div className={`sinv-weight ${props.onCarry && enc !== 'none' ? 'clickable' : ''}`} title={enc === 'none' ? undefined : encTip} onClick={enc === 'none' ? undefined : () => props.onCarry?.('carryingCapacity')}>
          <strong>Weight carried: {w(weight)}</strong>
          {load && <div className={`small sinv-load ${load === 'Unencumbered' ? 'muted' : load.startsWith('Travelling') ? 'good' : 'bad'}`}>{load}</div>}
          {enc !== 'none' && (
            <>
              <div className="load-bar">
                <div className={`load-fill ${weight > cap ? 'over' : (enc === 'variant' && weight > encAt) || (enc === 'graded' && weight > comp.stat('gradedMidAt')) ? 'warn' : ''}`} style={{ width: `${Math.min(100, (weight / scaleMax) * 100)}%` }} />
                {marks.map(([v, l]) => <span key={l} className="load-mark" style={{ left: `${(v / scaleMax) * 100}%` }} />)}
              </div>
              <div className="muted small load-legend">
                {marks.map(([v, l]) => <span key={l}>{l} <b>{w(v)}</b></span>)}
                {st.options.coinWeight ? <span>Coins <b>{w(coinWeight(char, comp, reg))}</b></span> : null}
              </div>
            </>
          )}
        </div>
        {/* every coin, in a fixed-width grid of three columns: more coin types add rows, never width */}
        <Section id="coins"><button className="sinv-coins" onClick={() => setPanel({ kind: 'coins' })} title="Manage coins">
          {CURRENCIES.map((c) => <span key={c.id} className={char.currency[c.id] ? '' : 'zero'}><b>{(char.currency[c.id] ?? 0).toLocaleString()}</b><i className="coin-dot" style={{ background: c.color }} />{c.short}</span>)}
        </button></Section>
      </div>
      <div className="sinv-search">
        <input type="search" placeholder="Search item names, types, rarities or tags" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="primary" onClick={() => setPanel({ kind: 'add' })}>Manage items</button>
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
                    {it?.name ?? e.itemId}{e.edits && Object.keys(e.edits).length ? '*' : ''}</span>{it?.switchedOff && <OffTag />}
                  {needsAttune(it) && (e.attuned ? <span className="attuned-mark small" title="Attuned"> ◆</span> : <span className="muted small" title="Requires attunement (not attuned)"> ◇</span>)}
                  {(it?.food ?? 0) > 0 && <small className="tag food-tag" title={`Food value ${it!.food} each · ${it!.food! * e.qty} in all`}>food {it!.food! * e.qty}</small>}
                  {(it?.food ?? 0) > 0 && <button className="linkish small eat-btn" title={`Eat one now (${it!.food} food)`} onClick={(ev) => { ev.stopPropagation(); update((c) => eatNow(c, it!.food!, e.uid)) }}>eat</button>}
                  {it?.familyId && needsBase(reg.items[it.familyId]) && !it.baseId
                    ? <small className="block choose-base">choose {baseWord(reg, reg.items[it.familyId]).toLowerCase()}{it.rarity ? <span className="muted"> · {it.rarity}</span> : null}</small>
                    : it && <small className="muted block">{typeLine(it)}{it.rarity ? ` · ${it.rarity}` : ''}</small>}
                </td>
                <td className="num muted">{pieceWeight(it) ? comp.units.weight(Math.round(pieceWeight(it) * e.qty * 100) / 100) : '—'}</td>
                <td className="num">{e.qty}</td>
                <td className="num muted">{it?.rarity && !it.cost ? '—' : it?.cost ? <Cost cost={it.cost} /> : '—'}</td>
                <td className="muted small"><DmgText text={[it?.damage && `${it.damage} ${it.damageType ?? ''}`.trim(), ...(it?.extraDamage ?? []).map((x) => `+${x.dice} ${x.type}`), it?.ac && `AC ${it.ac}`].filter(Boolean).join(', ')} />{e.notes ? `${it?.damage || it?.ac ? ', ' : ''}${e.notes}` : ''}</td>
              </tr>
            ))}
            {list.length === 0 && <tr><td /><td colSpan={5} className="muted small">{cont ? 'Empty. Open an item and choose "Stored in" to put it here.' : 'Nothing here.'}</td></tr>}
          </tbody>
          )
        })}
      </table>}
      {shownFilter === 'all' && <CarriedForParty reg={reg} comp={comp} />}
      {(possessions.length > 0 || shownFilter === 'other') && (
        <Section id="possessions"><table className="inv sinv-table sinv-poss">
          <thead><tr><th>Other possessions <span className="muted">({possessions.length})</span>
            <button className="linkish small sinv-group-act" onClick={() => setPanel({ kind: 'possessions' })}>{possessions.length ? 'Edit' : '+ Add possession'}</button></th>
            <th className="num">Qty</th><th>Notes</th></tr></thead>
          <tbody>
            {possessions.map((p) => <tr key={p.uid} className="sinv-row" onClick={() => setPanel({ kind: 'possessions' })}><td>{p.name || <span className="muted">Unnamed</span>}</td><td className="num">{p.qty}</td><td className="muted small">{p.note}</td></tr>)}
          </tbody>
        </table></Section>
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
  type Mode = 'free' | 'shop' | 'sell'
  const [mode, setMode] = useState<Mode>(() => { const m = localStorage.getItem('dnd.addMode'); return m === 'shop' || m === 'sell' ? m : 'free' })
  const pick = (m: Mode) => { setMode(m); localStorage.setItem('dnd.addMode', m) }
  const shop = useCart({ char, update, reg })
  return (
    <>
      <PanelHead title={mode === 'shop' ? 'Shop' : mode === 'sell' ? 'Sell' : 'Manage items'} onClose={onClose} />
      <div className="seg add-mode">
        <button className={mode === 'free' ? 'on' : ''} onClick={() => pick('free')}>Add</button>
        <button className={mode === 'shop' ? 'on' : ''} onClick={() => pick('shop')}>Shop{shop.cart.length ? ` (${shop.cart.reduce((n, l) => n + l.qty, 0)})` : ''}</button>
        <button className={mode === 'sell' ? 'on' : ''} onClick={() => pick('sell')}>Sell</button>
      </div>
      {mode === 'sell' && <SellView {...{ char, reg, comp, update }} />}
      {mode === 'shop' && <CartView update={update} shop={shop} />}
      {mode === 'free' && <div className="temp-add">
        <input placeholder="Or add a custom item by name" value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) { const u = uid(); update((c) => { c.inventory.push({ uid: u, custom: { id: `custom_${u}`, name: name.trim(), type: 'gear' }, qty: 1 }); return c }); setName('') } }} />
        <button disabled={!name.trim()} onClick={() => { const u = uid(); update((c) => { c.inventory.push({ uid: u, custom: { id: `custom_${u}`, name: name.trim(), type: 'gear' }, qty: 1 }); return c }); setName('') }}>Add</button>
      </div>}
      {mode !== 'sell' && <ItemCatalog reg={reg} comp={comp} actions={(it, pv, { blocked, choose }) => {
        const n = added[pv.id + (pv.variantId ?? '') + (pv.baseId ?? '')]
        if (mode === 'shop') {
          const c = shop.inCart(pv)
          return (
            <span className="buy-actions">
              {pv.cost && <span className="price"><Cost cost={pv.cost} /></span>}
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
      }} />}
    </>
  )
}

/** Selling: pick things from your inventory, see what the vendor pays, and sell for coins. */
function SellView({ char, reg, comp, update }: Pick<TabProps, 'char' | 'reg' | 'comp' | 'update'>) {
  const o = settingsOf(char, reg).options as Record<string, unknown>
  const n = (k: string, d: number) => (typeof o[k] === 'number' ? (o[k] as number) : d)
  const basePct = Math.max(1, n('sellPct', 50)), maxPct = Math.max(basePct, n('sellMaxPct', 100))
  const adjOn = o.sellAdjust !== false
  const persRaw = comp.stat('passive.persuasion') - 10
  const cap = typeof o.sellPersuasionCap === 'number' ? Math.abs(o.sellPersuasionCap as number) : Infinity
  const pers = Math.max(-cap, Math.min(cap, persRaw))
  const att = Math.max(-100, Math.min(100, char.vendorAttitude ?? 0))
  const div0 = 100 / basePct
  const div = adjOn ? Math.max(100 / maxPct, div0 - pers * n('sellPerPersuasion', 0.1) - att * n('sellPerAttitude', 0.005)) : div0
  const pct = Math.round((100 / div) * 10) / 10
  const [picks, setPicks] = useState<Record<string, number>>({})
  const [prices, setPrices] = useState<Record<string, number>>({})
  // in the checkout: a price per piece typed over the vendor's, and extra adjustments (a guild deal, a fee…)
  const [sale, setSale] = useState<Record<string, number>>({})
  const [mods, setMods] = useState<{ label: string; amount: number; unit: '%' | 'gp' }[]>([])
  // a piece's value in copper: its price (per piece for bundles). Magic items without a set price have none: type one in
  const valueCp = (it?: ItemDef) => {
    const c = costCp(it?.cost)
    return c === undefined ? undefined : c / (it?.bundle || 1)
  }
  const mine = char.inventory.map((e) => ({ e, it: itemOf(reg, e) })).filter((r) => r.it)
  const f = useItemFilters(reg, comp, mine.map((r) => r.it!), 'Search your items')
  const rows = mine.filter((r) => f.pass(r.it!))
  const unitCp = (r: { e: Inv; it?: ItemDef }) => {
    const v = prices[r.e.uid] ?? valueCp(r.it)
    if (sale[r.e.uid] !== undefined) return sale[r.e.uid]
    return v === undefined ? undefined : Math.floor((v * pct) / 100)
  }
  const subtotal = mine.reduce((t, r) => t + (unitCp(r) ?? 0) * (picks[r.e.uid] ?? 0), 0)
  const modCp = (m: (typeof mods)[number]) => Math.round(m.unit === '%' ? (subtotal * m.amount) / 100 : m.amount * 100)
  const total = Math.max(0, subtotal + mods.reduce((t, m) => t + modCp(m), 0))
  const picked = mine.filter((r) => (picks[r.e.uid] ?? 0) > 0)
  const count = Object.values(picks).reduce((a, b) => a + b, 0)
  const missing = mine.some((r) => (picks[r.e.uid] ?? 0) > 0 && unitCp(r) === undefined)
  const sell = () => update((c) => {
    const gone = new Set<string>()
    for (const e of c.inventory) {
      const k = picks[e.uid] ?? 0
      if (!k) continue
      e.qty -= k
      if (e.qty <= 0) gone.add(e.uid)
    }
    const cur = receive(c.currency, total)
    setPicks({}); setSale({})
    return { ...c, currency: cur, inventory: c.inventory.filter((e) => !gone.has(e.uid)).map((e) => (e.in && gone.has(e.in) ? { ...e, in: undefined } : e)) }
  })
  const fmt = (x: number) => (x % 1 ? x.toFixed(3).replace(/0+$/, '') : String(x))
  // what a term does to the divisor: takes it off (−) or adds it (+)
  const sub = (x: number) => { const r = Math.round(x * 1000) / 1000; return r === 0 ? '0' : r > 0 ? `−${fmt(r)}` : `+${fmt(-r)}` }
  return (
    <div className="sell">
      <div className="sell-rate">
        <span className="rtip sell-pct" tabIndex={0}><b>{pct}%</b> of value
          <span className="tip"><strong>What this vendor pays</strong>
            {adjOn ? <>
              <span className="tip-body">Price = value ÷ divisor. Divisor = 100 ÷ {basePct}% = {fmt(div0)}, then:</span>
              <ul className="tip-list">
                <li>Persuasion {pers >= 0 ? '+' : ''}{pers} (passive {persRaw + 10}{pers !== persRaw ? `, capped at ±${cap}` : ''}) × {n('sellPerPersuasion', 0.1)} = {sub(pers * n('sellPerPersuasion', 0.1))}</li>
                <li>Attitude {att} × {n('sellPerAttitude', 0.005)} = {sub(att * n('sellPerAttitude', 0.005))}</li>
              </ul>
              <span className="tip-body">Divisor {fmt(Math.round(div * 1000) / 1000)} (never below {fmt(Math.round((100 / maxPct) * 1000) / 1000)}, so at most {maxPct}%): you get <b>{pct}%</b>. Change the numbers in Build → Rules.</span>
            </> : <span className="tip-body">A flat {basePct}% of value (Build → Rules).</span>}
          </span></span>
        {adjOn && <div className="sell-att">
          <div className="sell-att-head"><span>Vendor attitude</span><b className={att > 0 ? 'good' : att < 0 ? 'bad' : ''}>{att > 0 ? '+' : ''}{att} · {att <= -60 ? 'Hostile' : att < -15 ? 'Unfriendly' : att <= 15 ? 'Indifferent' : att < 60 ? 'Friendly' : 'Adoring'}</b></div>
          <input type="range" min={-100} max={100} step={5} value={att} style={{ '--att': `${(att + 100) / 2}%` } as React.CSSProperties}
            onChange={(e) => update((c) => ({ ...c, vendorAttitude: +e.target.value || undefined }))} onDoubleClick={() => update((c) => ({ ...c, vendorAttitude: undefined }))} title="Double-click to reset to 0" />
          <div className="sell-att-scale"><span>−100</span><span>0</span><span>+100</span></div></div>}
      </div>
      {picked.length === 0 && <section className="card cart sell-cart cart-empty"><h2>Selling</h2><p className="muted">Nothing in the cart yet. Use + on an item below to sell it.</p></section>}
      {picked.length > 0 && <section className="card cart sell-cart">
        <h2>Selling <small className="muted">{count} item{count === 1 ? '' : 's'}</small></h2>
        <table className="inv cart-table">
          <thead><tr><th>Item</th><th>Qty</th><th>Price each (GP)</th><th className="num">Line</th><th /></tr></thead>
          <tbody>
            {picked.map((r) => {
              const k = picks[r.e.uid], u = unitCp(r)
              return (
                <tr key={r.e.uid}>
                  <td><span className={rarityClass(r.it!.rarity)} style={{ color: r.it!.color ?? 'var(--rar, inherit)' }}>{r.it!.name}</span></td>
                  <td className="qty">
                    <button onClick={() => setPicks((p) => ({ ...p, [r.e.uid]: Math.max(0, k - 1) }))}>−</button>
                    <span>{k}</span>
                    <button disabled={k >= r.e.qty} onClick={() => setPicks((p) => ({ ...p, [r.e.uid]: Math.min(r.e.qty, k + 1) }))}>+</button>
                  </td>
                  <td>
                    <input type="number" min={0} step={0.01} className={`price-in ${sale[r.e.uid] !== undefined ? 'changed' : ''} ${u === undefined ? 'needs-price' : ''}`}
                      value={u === undefined ? '' : u / 100} placeholder={u === undefined ? 'Price?' : undefined}
                      onChange={(e) => { if (e.target.value === '') return; const v = Math.max(0, Math.round(+e.target.value * 100)); setSale((p) => ({ ...p, [r.e.uid]: v })) }} />
                    {sale[r.e.uid] !== undefined && <button className="linkish" onClick={() => setSale((p) => { const n = { ...p }; delete n[r.e.uid]; return n })}>reset</button>}
                  </td>
                  <td className="num">{u === undefined ? <span className="muted">—</span> : <Cp cp={u * k} />}</td>
                  <td><button className="danger" title="Don't sell this" onClick={() => setPicks((p) => ({ ...p, [r.e.uid]: 0 }))}>✕</button></td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="sell-mods">
          <span className="lbl">Price adjustments</span>
          {mods.map((m, i) => (
            <div key={i} className="sell-mod">
              <input className="mod-note" placeholder="Why (optional)" value={m.label} onChange={(e) => setMods((xs) => xs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
              <input type="number" step={m.unit === '%' ? 5 : 1} value={m.amount} onChange={(e) => setMods((xs) => xs.map((x, j) => (j === i ? { ...x, amount: +e.target.value || 0 } : x)))} />
              <select value={m.unit} onChange={(e) => setMods((xs) => xs.map((x, j) => (j === i ? { ...x, unit: e.target.value as '%' | 'gp' } : x)))}><option value="%">%</option><option value="gp">gp</option></select>
              <span className="num muted sell-mod-cp">{modCp(m) < 0 ? '−' : '+'}<Cp cp={Math.abs(modCp(m))} /></span>
              <button className="link danger" title="Remove" onClick={() => setMods((xs) => xs.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <button className="link" onClick={() => setMods((xs) => [...xs, { label: '', amount: 10, unit: '%' }])}>+ Add adjustment</button>
        </div>
        <div className="cart-sum">
          <div><span className="muted">Subtotal at {pct}%</span> <Cp cp={subtotal} /></div>
          {mods.map((m, i) => <div key={i}><span className="muted">{m.label || 'Adjustment'} ({m.amount > 0 ? '+' : ''}{m.amount}{m.unit === '%' ? '%' : ' gp'})</span> {modCp(m) < 0 ? '−' : '+'}<Cp cp={Math.abs(modCp(m))} /></div>)}
          <div className="cart-total"><span className="muted">You get</span> <Cp cp={total} /></div>
          {missing && <div className="small bad-text">Set a price for everything you're selling first</div>}
          <span className="row">
            <button onClick={() => { setPicks({}); setSale({}) }}>Clear</button>
            <button className="good" disabled={missing} onClick={sell}>Sell for {formatCp(total)}</button>
          </span>
        </div>
      </section>}
      {f.ui}
      <ul className="sell-list">
        {rows.map((r) => {
          const k = picks[r.e.uid] ?? 0, u = prices[r.e.uid] ?? valueCp(r.it)
          return (
            <li key={r.e.uid} className={k ? 'picked' : ''}>
              <span className="sell-name"><span className={rarityClass(r.it!.rarity)} style={{ color: r.it!.color ?? 'var(--rar, inherit)' }}>{r.it!.name}</span> <span className="muted small">×{r.e.qty}{r.e.equipped ? ' · equipped' : ''}</span></span>
              {u !== undefined
                ? <span className="price" title="Listed value each. What the vendor pays shows in the cart"><Cp cp={u} /></span>
                : <span className="sell-price-in small" title="No set price: type what it's worth"><input type="number" min={0} placeholder="value" aria-label="Value in gp" onChange={(e) => setPrices((p) => ({ ...p, [r.e.uid]: Math.round(+e.target.value * 100) }))} /> gp</span>}
              <span className="qty">
                <button onClick={() => setPicks((p) => ({ ...p, [r.e.uid]: Math.max(0, k - 1) }))} disabled={!k}>−</button>
                <b>{k}</b>
                <button onClick={() => setPicks((p) => ({ ...p, [r.e.uid]: Math.min(r.e.qty, k + 1) }))} disabled={k >= r.e.qty}>+</button>
              </span>
            </li>
          )
        })}
        {rows.length === 0 && <li className="muted">Nothing to sell.</li>}
      </ul>
    </div>
  )
}

/** An entry with everything inside it, at any depth. */
function withInside(inv: Inv[], e: Inv, seen = new Set<string>()): Inv[] {
  if (seen.has(e.uid)) return []
  seen.add(e.uid)
  return [e, ...inv.filter((x) => x.in === e.uid).flatMap((x) => withInside(inv, x, seen))]
}

/** What your coins, and any you carry for the party, weigh (0 when the Rules don't count coin weight). */
export function coinWeight(char: TabProps['char'], comp: TabProps['comp'], reg: TabProps['reg']) {
  if (!settingsOf(char, reg).options.coinWeight) return 0
  const n = [char.currency, reg.party?.coins ?? {}].flatMap((c) => Object.values(c)).reduce((a, b) => a + (b || 0), 0)
  return Math.round(n * comp.evalF(reg.rules.formulas.coinWeight ?? 0.02) * 100) / 100
}

/** Coins: each kind, adjust by an amount, total worth. */
function Coins({ char, comp, reg, update, onClose }: TabProps & { onClose: () => void }) {
  const [amt, setAmt] = useState<Record<string, string>>({})
  const set = (k: string, v: number) => update((c) => ({ ...c, currency: { ...c.currency, [k]: Math.max(0, v) } }))
  const worth = walletCp(char.currency) / 100
  return (
    <>
      <PanelHead title="Currency" onClose={onClose} />
      <table className="coin-table">
        <tbody>
          {CURRENCIES.map(({ id: k, name, short, color, cp }) => {
            const n = parseInt(amt[k] ?? '', 10) || 0
            return (
              <tr key={k}>
                <td><i className="coin-dot big" style={{ background: color }} /></td>
                <td><b style={{ color }}>{name}</b><small className="muted block">{short} · worth <Cp cp={cp} /></small></td>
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
      <p className="coin-total">Total worth <b><Cp cp={worth * 100} /></b></p>
      <p className="coin-total small muted">{settingsOf(char, reg).options.coinWeight ? <>Your coins{Object.keys(reg.party?.coins ?? {}).length ? ' and the party\'s that you carry' : ''} weigh <b>{comp.units.weight(coinWeight(char, comp, reg))}</b></> : 'Coins weigh nothing (Build → Rules)'}</p>
      <PutInPartyGold coins={char.currency} reg={reg} />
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
        {(it?.food ?? 0) > 0 && <button title={`Eat one now: ${it!.food} food. It feeds today and counts towards your next rest's food.`} onClick={() => { update((c) => eatNow(c, it!.food!, u)); if (e.qty <= 1) onClose() }}>Eat one</button>}
        <span className="qty">
          <button onClick={() => patch(u, (x) => { x.qty = Math.max(1, x.qty - 1) })}>−</button>
          <input type="number" className="qty-in" min={1} value={e.qty} onChange={(ev) => patch(u, (x) => { x.qty = Math.max(1, Math.floor(+ev.target.value || 1)) })} />
          <button onClick={() => patch(u, (x) => { x.qty += 1 })}>+</button>
        </span>
        <button className="danger" onClick={() => { update((c) => ({ ...c, inventory: c.inventory.filter((x) => x.uid !== u).map((x) => (x.in === u ? { ...x, in: undefined } : x)) })); onClose() }}>Remove</button>
      </div>
      {it?.familyId && isConfigurable(reg.items[it.familyId]) && <div className="sinv-config"><Configurator reg={reg} fam={reg.items[it.familyId]} value={{ variant: it.variantId, baseId: e.baseId }}
        onChange={(cfg) => patch(u, (x) => { x.itemId = it.familyId!; x.variant = cfg.variant; x.baseId = cfg.baseId })} /></div>}
      {needsAttune(it) && <AttuneToggle {...{ char, reg, comp }} e={e} patch={patch} />}
      <StoredIn char={char} reg={reg} e={e} patch={patch} />
      {it && <Charges it={it} e={e} patch={(fn) => patch(u, fn)} />}
      {it && <ItemDetails item={it} />}
      <GiveToParty key={u} e={e} items={withInside(char.inventory, e)} reg={reg} onDone={onClose} />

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
