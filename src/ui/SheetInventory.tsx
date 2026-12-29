import { alertSound } from '../sound'
import { ColorInput } from './ColorInput'
import { OffTag } from './OffTag'
import { Section } from './access'
import { carryCalc, type CarryId } from './SheetDetail'
import { eatNow } from '../engine/daily'
import { splitStack } from '../engine/odd'
import { spellsOnItem } from '../engine/itemSpells'
import { ItemSpells } from './ItemSpells'
import { fitsIn, isTreasure } from '../engine/items'
import { Cost, Cp } from './Coin'
import { DmgText } from './DmgText'
import { useEffect, useState } from 'react'
import { ask } from './Ask'
import { Progress } from './Projects'
import { itemOf, requiresAttunement } from '../engine/compute'
import { costCp, CURRENCIES, formatCp, receive, walletCp } from '../engine/coins'
import { barterOf, paidFor, type Barter } from '../engine/barter'
import { loadAt } from '../engine/load'
import { settingsOf } from '../engine/settings'
import type { ItemDef } from '../engine/types'
import { uid } from '../state'
import type { TabProps } from './common'
import { Tint, TintDot } from './Tint'
import { Attunement, AttuneRow } from './Attune'
import { offersAttunement } from '../engine/attunement'
import { AddUnidentified, Identify, IdentifyTag, SheetDisguise, dmKnows, useCampaignOf } from './Identify'
import { BodyEdit, BodyRow } from './ItemBody'
import { EditDeck } from './DeckEditor'
import { ItemTraits } from './ItemTraits'
import { ItemContents, Phrases, PoolSizes } from './ItemContents'
import { useUp as oneLess } from '../engine/powers'
import { MixRow } from './Mixing'
import { ItemActions } from './ItemActions'
import { ItemSlot } from './ItemSlot'
import { StudyRow } from './Study'
import { useGear } from './useGear'
import { handName, toggle, wearStop } from '../engine/equipment'
import { VendorRate } from './VendorRate'
import { GiveCoins, MoveItem, Offered, OfferedTag } from './MoveItem'
import { CarriedForParty, PutInPartyGold } from './PartyStash'
import { addToInventory, CartView, useItemFilters, PossessionsEditor, Charges, ItemCatalog, ItemDetails, pieceWeight, rarityClass, useCart, canEquip, EquipButton, Configurator, baseWord, dropProject } from './EquipmentTab'

import { isConfigurable, isContainer, needsBase, typeLine } from '../engine/items'
import { inBody } from './InBody'
import { meldedOf } from '../engine/shape'

type Inv = TabProps['char']['inventory'][number]
type Panel = { kind: 'item'; uid: string } | { kind: 'add' } | { kind: 'coins' } | { kind: 'possessions' } | null

const RARITIES = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact']
const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder']

/** The Sheet's Inventory tab, D&D Beyond style: weight and coins on top, search and filters, a table, and side panels. */
export function SheetInventory(props: TabProps & { onSlots?: () => void; onCarry?: (id: CarryId) => void; onProject?: (id: string) => void }) {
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
  const speedBy = (id: string) => { const src = `Effect: ${reg.rules.effects?.find((e) => e.id === id)?.name}`, d = (comp.adjusted.speed ?? []).filter((a) => a.source === src).reduce((n, a) => n + a.delta, 0); return d ? `${d > 0 ? '+' : '−'}${comp.units.distance(Math.abs(d))} Speed` : 'no Speed change' }
  const level = loadAt(comp)
  // what the load does, unless its effect was switched off on the sheet
  const loadDoes = fx.has('immobileLoad') ? 'Speed 0' : fx.has('overCapacity') ? `Speed at most ${comp.units.distance(5)}`
    : fx.has('loadOver') ? `${speedBy('loadOver')}, Disadvantage on Str/Dex/Con checks, saves and attacks`
    : fx.has('loadHeavy') ? `${speedBy('loadHeavy')}, Disadvantage on Str/Dex/Con checks`
    : fx.has('loadEncumbered') ? speedBy('loadEncumbered') : fx.has('lightLoad') ? speedBy('lightLoad')
    : fx.has('heavilyEncumbered') ? `−${comp.units.distance(20)} Speed, Disadvantage on Str/Dex/Con rolls` : fx.has('encumbered') ? `−${comp.units.distance(10)} Speed` : ''
  const load = level ? `${level.name}${loadDoes ? `: ${loadDoes}` : ''}` : ''
  const w = (lb: number) => comp.units.weight(Math.round(lb * 10) / 10)
  const scaleMax = Math.max(drag, weight) || 1
  const marks: [number, string][] = enc === 'none' ? [] : [
    ...(enc === 'variant' ? [[encAt, 'Encumbered'], [heavyAt, 'Heavily encumbered']] as [number, string][] : []),
    ...(enc === 'graded' ? [[comp.stat('gradedLightAt'), 'Light load up to'], [comp.stat('gradedMidAt'), 'Heavy load over'], [comp.stat('gradedHeavyAt'), 'Encumbered over']] as [number, string][] : []),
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
    ...(cc.bonus ? [`Rules bonus: ${cc.bonus}`] : []),
    '',
    ...(enc === 'variant' ? [tipLine('Encumbered over', encAt, 5, 1 / 3), tipLine('Heavily encumbered over', heavyAt, 10, 2 / 3)] : []),
    tipLine('Carrying capacity', cap, 15, 1),
    ...(enc === 'graded' ? [`Light load up to ${w(comp.stat('gradedLightAt'))} (${o.encLightAt}% of capacity), normal load up to ${w(comp.stat('gradedMidAt'))} (${o.encMidAt}%), heavy load up to ${w(comp.stat('gradedHeavyAt'))} (${o.encHeavyAt}%), encumbered up to ${w(cap)} (100%), overburdened over that`] : []),
    tipLine('Drag / lift / push', drag, 30, 2),
    '',
    `Carried: ${w(weight)}${st.options.coinWeight ? ` (coins ${w(coinWeight(char, comp, reg))})` : ''}`,
  ].join('\n')

  const patch = patcher(update), { toggleEquip, blocked } = useGear(props), gear = comp.gear, melded = meldedOf(char, reg)
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const byUid = new Map(char.inventory.map((e) => [e.uid, e]))
  const parentOf = (e: Inv) => (e.in && byUid.has(e.in) ? e.in : undefined)
  // containers get their own section when worn, or when something is in them
  const containers = char.inventory.filter((e) => isContainer(itemOf(reg, e)) && (e.equipped || char.inventory.some((x) => x.in === e.uid)))
  const contName = containers.length === 1 ? itemOf(reg, containers[0])?.name ?? 'Container' : 'Containers'
  const FILTERS: [string, string][] = [['all', 'All'], ...(gear ? [] : [['equipment', 'Equipment']] as [string, string][]), ...(containers.length ? [['containers', contName]] as [string, string][] : []), ...(comp.attunement && !gear ? [['attunement', 'Attunement']] as [string, string][] : []), ['other', 'Other possessions']]
  const shownFilter = FILTERS.some(([f]) => f === filter) ? filter : 'all'
  const rows = char.inventory.map((e) => ({ e, it: itemOf(reg, e) })).filter(({ e, it }) => {
    const hay = `${it?.name ?? ''} ${it?.type ?? ''} ${it?.rarity ?? ''} ${(it?.tags ?? []).join(' ')} ${e.notes ?? ''}`.toLowerCase()
    if (!words.every((w) => hay.includes(w))) return false
    if (shownFilter === 'equipment') return !!e.equipped && !parentOf(e)
    if (shownFilter === 'containers') return !!parentOf(e)
    if (shownFilter === 'attunement') return requiresAttunement(it) || (!!it?.unidentified && !!e.attuned)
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
  // the lists of what isn't in a container share one colour, picked on the first of them
  const mainTint = char.settings?.inventoryTint, mainKey = groups.find((g) => !g.cont)?.key
  const setMainTint = (color?: string) => update((c) => ({ ...c, settings: { ...c.settings, inventoryTint: color } }))
  const weightOf = (list: typeof rows) => list.reduce((w, r) => w + pieceWeight(r.it) * r.e.qty, 0)
  const contentsWeight = (u: string) => char.inventory.filter((x) => x.in === u).reduce((w, x) => w + pieceWeight(itemOf(reg, x)) * x.qty, 0)

  return (
    <div className="sinv">
      <div className="sinv-top">
        <div className={`sinv-weight ${props.onCarry && enc !== 'none' ? 'clickable' : ''}`} title={enc === 'none' ? undefined : encTip} onClick={enc === 'none' ? undefined : () => props.onCarry?.('carryingCapacity')}>
          <strong>Weight carried: {w(weight)}</strong>
          {load && <div className={`small sinv-load ${level?.id === 'normal' ? 'muted' : level?.id === 'light' ? 'good' : 'bad'}`}>{load}</div>}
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
          {CURRENCIES.map((c) => <span key={c.id} className={char.currency[c.id] ? '' : 'zero'}><b>{(char.currency[c.id] ?? 0).toLocaleString()}</b><i className="coin-dot" style={{ background: c.color }} />{c.short}<Offered coin={c.id} reg={reg} /></span>)}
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
          const tint = cont ? cont.tint : mainTint
          const used = cont ? contentsWeight(cont.uid) : weightOf(list)
          return (
          <tbody key={key} className={tint ? 'tinted' : undefined} style={tint ? { '--box': tint } as React.CSSProperties : undefined}>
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
              {cont && !cont.equipped && <span className="muted small"> · not equipped</span>}
              {(cont || key === mainKey) && <Tint value={tint} label={cont ? `Colour of ${label}` : 'Colour of everything not in a container'} onChange={cont ? (v) => patch(cont.uid, (x) => { x.tint = v }) : setMainTint} />}</td></tr>}
            {list.map(({ e, it }) => (
              <tr key={e.uid} className={`sinv-row ${parentOf(e) ? 'inside' : ''}`} onClick={() => setPanel({ kind: 'item', uid: e.uid })}>
                <td onClick={(ev) => ev.stopPropagation()}>{parentOf(e) ? <span className="muted small" title="In a container">↳</span> : !canEquip(it) ? null : <button className={`act-box ${e.equipped ? 'on' : ''}`} aria-pressed={!!e.equipped} aria-label={e.equipped ? 'Unequip' : 'Equip'} disabled={!!blocked(e.uid)} title={blocked(e.uid) || undefined} onClick={() => toggleEquip(e.uid)} />}</td>
                <td>
                  <span className={`sinv-name ${rarityClass(it?.rarity)} ${e.edits && Object.keys(e.edits).length ? 'edited' : ''}`} style={it?.color ? { color: it.color } : undefined}>
                    {it?.name ?? e.itemId}{e.edits && Object.keys(e.edits).length ? '*' : ''}</span>{e.tint && isContainer(it) && <TintDot color={e.tint} />}{it?.switchedOff && <OffTag />}{melded?.has(e.uid) && <MeldTag comp={comp} />}<OfferedTag uid={e.uid} reg={reg} />
                  {comp.attunement && (requiresAttunement(it) || (it?.unidentified && e.attuned)) && (e.attuned ? <span className="attuned-mark small" title="Attuned"> ◆</span> : <span className="muted small" title="Requires attunement (not attuned)"> ◇</span>)}
                  {(it?.food ?? 0) > 0 && <small className="tag food-tag" title={`Food value ${it!.food} each · ${it!.food! * e.qty} in all`}>food {it!.food! * e.qty}</small>}
                  {(it?.food ?? 0) > 0 && !melded?.has(e.uid) && <button className="linkish small eat-btn" title={`Eat one now (${it!.food} food)`} onClick={(ev) => { ev.stopPropagation(); update((c) => eatNow(c, it!.food!, e.uid)) }}>eat</button>}
                  {it?.familyId && needsBase(reg.items[it.familyId]) && !it.baseId
                    ? <small className="block choose-base">choose {baseWord(reg, reg.items[it.familyId]).toLowerCase()}{it.rarity ? <span className="muted"> · {it.rarity}</span> : null}</small>
                    : it && <small className="muted block">{typeLine(it)}{it.rarity ? ` · ${it.rarity}` : ''}{gear && (gear.side.includes(e.uid) ? ' · side arm' : gear.sheathed.includes(e.uid) ? ' · sheathed' : gear.afloat.includes(e.uid) ? ' · out of your hands' : gear.hands.includes(e.uid) ? ` · ${handName(gear.hands.indexOf(e.uid)).toLowerCase()}` : '')}{spellsOnItem(char, reg, e.uid).map((x) => ` · ${x}`)}</small>}
                  {e.project && <Progress p={e.project} />}
                  {e.unid && <IdentifyTag e={e} char={char} />}
                </td>
                <td className="num muted">{pieceWeight(it) ? comp.units.weight(Math.round(pieceWeight(it) * e.qty * 100) / 100) : '—'}</td>
                <td className="num">{e.qty}<Offered item={e.uid} reg={reg} /></td>
                <td className="num muted">{it?.rarity && !it.cost ? '—' : it?.cost ? <Cost cost={it.cost} /> : '—'}</td>
                <td className="muted small"><DmgText text={[it?.damage && `${it.damage} ${it.damageType ?? ''}`.trim(), ...(it?.extraDamage ?? []).map((x) => `+${x.dice} ${x.type}`), it?.ac && `AC ${it.ac}`].filter(Boolean).join(', ')} />{e.notes ? `${it?.damage || it?.ac ? ', ' : ''}${e.notes}` : ''}</td>
              </tr>
            ))}
            {list.length === 0 && <tr><td /><td colSpan={5} className="muted small">{cont ? 'Empty. Click an item, then choose this under "Move or give".' : 'Nothing here.'}</td></tr>}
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

      {panel && inBody(
        <div className="sd-backdrop" onClick={() => setPanel(null)}>
          <aside className="sd-panel sinv-panel" onClick={(e) => e.stopPropagation()} role="dialog">
            {panel.kind === 'add' && <AddItems {...props} onClose={() => setPanel(null)} />}
            {panel.kind === 'coins' && <Coins {...props} onClose={() => setPanel(null)} />}
            {panel.kind === 'possessions' && <><PanelHead title="Other possessions" onClose={() => setPanel(null)} />
              <PossessionsEditor char={char} update={update} /></>}
            {panel.kind === 'item' && <ItemPanel {...props} onProject={props.onProject && ((id) => { setPanel(null); props.onProject!(id) })} u={panel.uid} patch={patch} toggleEquip={toggleEquip} onClose={() => setPanel(null)} />}
          </aside>
        </div>)}
    </div>
  )
}

/** Carried when the form began: it can't be used until the form ends. */
const MeldTag = ({ comp }: { comp: TabProps['comp'] }) => <small className="tag meld-tag" title={`Melded into your form${comp.shape ? ` (${comp.shape.block.name})` : ''}. It works again once the form ends.`}>melded</small>

function PanelHead({ title, onClose }: { title: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return <header><h3>{title}</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
}

// characters with bartering switched off on the Shop and Sell screens, kept in this browser like the screen last open
const BARTER_OFF = 'dnd.barterOff'
const barterOff = (): string[] => { try { const l = JSON.parse(localStorage.getItem(BARTER_OFF) ?? '[]'); return Array.isArray(l) ? l : [] } catch { return [] } }

/** The item catalog, for adding straight to the inventory from the sheet. */
function AddItems({ update, reg, comp, char, onClose }: TabProps & { onClose: () => void }) {
  const [added, setAdded] = useState<Record<string, number>>({})
  const add = (it: ItemDef) => {
    update((c) => { addToInventory(reg, c.inventory, it, it.bundle || 1); return c })
    setAdded((a) => ({ ...a, [it.id + (it.variantId ?? '') + (it.baseId ?? '')]: (a[it.id + (it.variantId ?? '') + (it.baseId ?? '')] ?? 0) + 1 }))
  }
  const [name, setName] = useState('')
  type Mode = 'free' | 'shop' | 'sell'
  const [unknown, setUnknown] = useState(false)
  const [mode, setMode] = useState<Mode>(() => { const m = localStorage.getItem('dnd.addMode'); return m === 'shop' || m === 'sell' ? m : 'free' })
  const pick = (m: Mode) => { setMode(m); localStorage.setItem('dnd.addMode', m) }
  const [fixed, setFixed] = useState(() => barterOff().includes(char.id))
  const setBarter = (on: boolean) => {
    setFixed(!on)
    localStorage.setItem(BARTER_OFF, JSON.stringify([...barterOff().filter((id) => id !== char.id), ...(on ? [] : [char.id])]))
  }
  const barter = barterOf(char, reg, comp.stat('passive.persuasion'), fixed)
  const shop = useCart({ char, update, reg, pct: barter.buyPct })
  return (
    <>
      <PanelHead title={mode === 'shop' ? 'Shop' : mode === 'sell' ? 'Sell' : 'Manage items'} onClose={onClose} />
      <div className="add-top">
      <div className="seg add-mode">
        <button className={mode === 'free' ? 'on' : ''} onClick={() => pick('free')}>Add</button>
        <button className={mode === 'shop' ? 'on' : ''} onClick={() => pick('shop')}>Shop{shop.cart.length ? ` (${shop.cart.reduce((n, l) => n + l.qty, 0)})` : ''}</button>
        <button className={mode === 'sell' ? 'on' : ''} onClick={() => pick('sell')}>Sell</button>
      </div>
      {mode !== 'free' && barter.allowed && <span className="barter-on">Bartering
        <button className={`switch ${barter.on ? 'on' : ''}`} aria-pressed={barter.on} aria-label="Bartering" onClick={() => setBarter(!barter.on)}><span /></button></span>}
      </div>
      {mode === 'sell' && <SellView {...{ char, reg, comp, update, barter }} />}
      {mode === 'shop' && barter.on && <VendorRate b={barter} buying update={update} />}
      {mode === 'shop' && <CartView update={update} shop={shop} />}
      {mode === 'free' && settingsOf(char, reg).options.unidentified !== false && <button className="unid-open" aria-expanded={unknown} onClick={() => setUnknown(!unknown)}>Unidentified item</button>}
      {mode === 'free' && unknown && <AddUnidentified {...{ reg, comp, update }} />}
      {mode === 'free' && <div className="temp-add">
        <input placeholder="Or add a custom item by name" value={name} onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && name.trim()) { const u = uid(); update((c) => { c.inventory.push({ uid: u, custom: { id: `custom_${u}`, name: name.trim(), type: 'gear' }, qty: 1 }); return c }); setName('') } }} />
        <button disabled={!name.trim()} onClick={() => { const u = uid(); update((c) => { c.inventory.push({ uid: u, custom: { id: `custom_${u}`, name: name.trim(), type: 'gear' }, qty: 1 }); return c }); setName('') }}>Add</button>
      </div>}
      {mode !== 'sell' && <ItemCatalog reg={reg} comp={comp} actions={(it, pv, { blocked, choose }) => {
        const n = added[pv.id + (pv.variantId ?? '') + (pv.baseId ?? '')]
        if (mode === 'shop') {
          const c = shop.inCart(pv), asked = shop.vendorCp(pv)
          return (
            <span className="buy-actions">
              {pv.cost && <span className="price" title={shop.pct !== 100 ? `Listed at ${pv.cost}` : undefined}>{asked !== undefined && shop.pct !== 100 ? <Cp cp={asked} /> : <Cost cost={pv.cost} />}</span>}
              {blocked ? <button onClick={choose}>Choose</button>
                : <button className="good" onClick={() => shop.addToCart(pv)} title={pv.bundle ? `A bundle of ${pv.bundle} for ${asked === undefined ? pv.cost : formatCp(asked)}` : undefined}>Add {pv.bundle ? `${pv.bundle} ` : ''}to cart{c ? ` (${c.qty * (pv.bundle || 1)})` : ''}</button>}
            </span>
          )
        }
        return (
          <span className="buy-actions">
            {blocked ? <button onClick={choose}>Choose</button>
              : <button className="good" onClick={() => add(pv)} title={pv.bundle ? `Adds ${pv.bundle} ${pv.name} (sold in bundles of ${pv.bundle})` : isConfigurable(it) ? `Add ${pv.name}` : undefined}>Add{pv.bundle ? ` ${pv.bundle}` : ''}{n ? ` (${n * (pv.bundle || 1)})` : ''}</button>}
          </span>
        )
      }} />}
    </>
  )
}

/** Selling: pick things from your inventory, see what the vendor pays, and sell for coins. */
function SellView({ char, reg, comp, update, barter }: Pick<TabProps, 'char' | 'reg' | 'comp' | 'update'> & { barter: Barter }) {
  const pct = barter.sellPct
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
    return v === undefined ? undefined : paidFor(v, isTreasure(r.it) ? Math.max(100, pct) : pct)
  }
  const subtotal = mine.reduce((t, r) => t + (unitCp(r) ?? 0) * (picks[r.e.uid] ?? 0), 0)
  const modCp = (m: (typeof mods)[number]) => Math.round(m.unit === '%' ? (subtotal * m.amount) / 100 : m.amount * 100)
  const total = Math.max(0, subtotal + mods.reduce((t, m) => t + modCp(m), 0))
  const picked = mine.filter((r) => (picks[r.e.uid] ?? 0) > 0)
  const count = Object.values(picks).reduce((a, b) => a + b, 0)
  const missing = mine.some((r) => (picks[r.e.uid] ?? 0) > 0 && unitCp(r) === undefined)
  const sell = () => { alertSound('coins'); update((c) => {
    const gone = new Set<string>()
    for (const e of c.inventory) {
      const k = picks[e.uid] ?? 0
      if (!k) continue
      Object.assign(e, { odd: undefined }, splitStack(e, k)[1])
      if (e.qty <= 0) gone.add(e.uid)
    }
    const cur = receive(c.currency, total)
    setPicks({}); setSale({})
    return { ...c, currency: cur, inventory: c.inventory.filter((e) => !gone.has(e.uid)).map((e) => (e.in && gone.has(e.in) ? { ...e, in: undefined } : e)) }
  }) }
  return (
    <div className="sell">
      <VendorRate b={barter} update={update} />
      {picked.length === 0 && <section className="card cart sell-cart cart-empty"><h2>Selling</h2><p className="muted">Nothing in the cart yet.</p></section>}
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
          <div><span className="muted">Subtotal{picked.some((r) => sale[r.e.uid] !== undefined) ? '' : ` at ${pct}%`}</span> <Cp cp={subtotal} /></div>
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
                <td><input type="number" min={0} className="qty-in" value={char.currency[k] ?? 0} onChange={(e) => set(k, +e.target.value || 0)} /><Offered coin={k} reg={reg} /></td>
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
      <GiveCoins coins={char.currency} reg={reg} />
      <PutInPartyGold coins={char.currency} reg={reg} />
    </>
  )
}

/** One item: its details, quantity, equip, remove, and everything about it you can change for this character. */
function ItemPanel({ char, reg, comp, update, u, patch, toggleEquip, onClose, onProject }: TabProps & {
  onProject?: (id: string) => void; u: string; patch: (u: string, fn: (e: Inv) => void) => void; toggleEquip: (u: string) => void; onClose: () => void
}) {
  const e = char.inventory.find((x) => x.uid === u), campaign = useCampaignOf(reg), melds = !!meldedOf(char, reg)?.has(u)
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
          : <EquipButton e={e} side={comp.gear?.side.includes(u)} why={melds ? 'Melded into your form' : comp.gear ? toggle(char, reg, comp.gear.limits, u).why ?? '' : wearStop(char, reg, u)} onClick={() => toggleEquip(u)} />}
        {melds && <MeldTag comp={comp} />}
        {(it?.food ?? 0) > 0 && !melds && <button title={`Eat one now: ${it!.food} food. It feeds today and counts towards your next rest's food.`} onClick={() => { update((c) => eatNow(c, it!.food!, u)); if (e.qty <= 1) onClose() }}>Eat one</button>}
        {e.project && onProject && <button className="good" onClick={() => onProject(e.project!.id)}>Open the project</button>}
        {!e.project && <span className="qty">
          <button onClick={() => patch(u, (x) => { x.qty = Math.max(1, x.qty - 1) })}>−</button>
          <input type="number" className="qty-in" min={1} value={e.qty} onChange={(ev) => patch(u, (x) => { x.qty = Math.max(1, Math.floor(+ev.target.value || 1)) })} />
          <button onClick={() => patch(u, (x) => { x.qty += 1 })}>+</button>
        </span>}
        <button className="danger" onClick={async () => { if (e.project && !await ask(dropProject(it?.name))) return; update((c) => ({ ...c, inventory: c.inventory.filter((x) => x.uid !== u).map((x) => (x.in === u ? { ...x, in: undefined } : x)) })); onClose() }}>Remove</button>
      </div>
      {it?.familyId && isConfigurable(reg.items[it.familyId]) && <div className="sinv-config"><Configurator reg={reg} fam={reg.items[it.familyId]} value={{ variant: it.variantId, baseId: e.baseId }}
        onChange={(cfg) => patch(u, (x) => { x.itemId = it.familyId!; x.variant = cfg.variant; x.baseId = cfg.baseId })} /></div>}
      {e.unid && <Identify key={`id${u}`} {...{ char, reg, comp, update }} e={e} />}
      {e.odd && <SheetDisguise key={`odd${u}`} {...{ reg, comp }} e={e} />}
      {comp.attunement && offersAttunement(char, reg, e) && <AttuneRow {...{ char, reg, comp, update }} e={e} />}
      {it?.study && <StudyRow {...{ char, reg, comp, update, it, e, onProject }} />}
      <MoveItem key={u} {...{ char, reg, update, comp, e }} onGone={onClose} />
      {it && <Charges it={it} e={e} patch={(fn) => patch(u, fn)} />}
      {it && <BodyRow {...{ it, e, reg, update }} />}
      {it && !e.unid && !e.project && <>
        <ItemContents {...{ it, e }} dm={dmKnows(campaign)} set={(n) => update((c) => ({ ...c, inventory: c.inventory.map((x) => (x.uid === u ? n : x)) }))} />
        <PoolSizes {...{ it, e }} set={(n) => patch(u, (x) => { x.poolMax = n.poolMax; x.spent = n.spent })} />
        <Phrases {...{ it, e }} set={(n) => patch(u, (x) => { x.phrases = n.phrases })} />
        <MixRow key={`mix${u}`} {...{ reg, it, e, char, campaign }} set={(n) => patch(u, (x) => { x.edits = n.edits; x.odd = n.odd })} take={(uid) => update((c) => oneLess(c, uid))} />
      </>}
      {it && !e.unid && !e.project && <ItemTraits key={`tr${u}`} {...{ reg, it }} traits={e.traits} set={(t) => patch(u, (x) => { x.traits = t })} />}
      {it?.deck && !e.unid && <EditDeck key={`dk${u}`} {...{ reg, it }} deck={e.deck} save={(deck) => patch(u, (x) => { x.deck = deck })} />}
      {e.project && <Progress p={e.project} />}
      {it && <ItemDetails item={it} />}
      {it && !e.unid && <ItemSpells {...{ char, comp, reg, e, it }} />}

      <details className="feat-custom" open={!!e.edits}>
      <summary>Customize {e.edits ? <span className="muted small">· {Object.keys(e.edits).length} changed</span> : null}</summary>
      <div className="sinv-edit">
        <label>Name {mark('name')}<input value={it?.name ?? ''} onChange={(ev) => setEdit('name', ev.target.value)} /></label>
        <label>Colour {mark('color')}
          <span className="row tight"><ColorInput value={it?.color ?? '#d8dbe0'} onChange={(color) => setEdit('color', color)} />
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
        {it && !it.food && <ItemSlot it={it} reg={reg} base={base ?? it} comp={comp} set={setEdit} mark={mark} />}
        {it?.type === 'ammunition' && <label>Recovered after a fight {mark('unbreakable')}<select value={it.unbreakable ? 'all' : 'half'} onChange={(ev) => setEdit('unbreakable', (ev.target.value === 'all') === !!base?.unbreakable ? undefined : ev.target.value === 'all')}>
          <option value="half">Half</option><option value="all">All, it doesn't break</option></select></label>}
        {it && !e.unid && !e.project && <BodyEdit it={it} set={(b) => setEdit('body', b ?? (base?.body ? { ...base.body, hp: 0 } : undefined))} mark={mark('body')} />}
        {it && !e.unid && !e.project && !it.randomProperties && !e.traits && (it.rarity || e.custom) && <div className="wide"><ItemTraits any {...{ reg, it }} set={(t) => patch(u, (x) => { x.traits = t })} /></div>}
        {it && e.custom && <ItemActions abilities={reg.rules.abilities} it={it} set={(p) => { for (const [k, v] of Object.entries(p)) setEdit(k as keyof ItemDef, v) }} />}
        <label className="wide">Notes<input value={e.notes ?? ''} onChange={(ev) => patch(u, (x) => { x.notes = ev.target.value || undefined })} /></label>
        {comp.attunement && requiresAttunement(it) && <label>Hours to attune {mark('attuneHours')}<input type="number" min={0} step="any" placeholder="By the rules" value={it?.attuneHours ?? ''} onChange={(ev) => setEdit('attuneHours', ev.target.value === '' ? undefined : Math.max(0, +ev.target.value || 0))} /></label>}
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

/** Changing one inventory entry. */
const patcher = (update: TabProps['update']) => (u: string, fn: (e: Inv) => void) => update((c) => { const e = c.inventory.find((x) => x.uid === u); if (e) fn(e); return c })

/** An item's side panel (equip, quantity, customize…), opened from elsewhere on the sheet, e.g. a weapon in Actions. */
export function ItemSidePanel({ u, onClose, ...props }: TabProps & { u: string; onClose: () => void }) {
  const patch = patcher(props.update), { toggleEquip } = useGear(props)
  return inBody(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel sinv-panel" onClick={(e) => e.stopPropagation()} role="dialog">
        <ItemPanel {...props} u={u} patch={patch} toggleEquip={toggleEquip} onClose={onClose} />
      </aside>
    </div>)
}
