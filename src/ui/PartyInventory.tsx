import { useState, type ReactNode } from 'react'
import { setCurrencies, walletCp } from '../engine/coins'
import { itemOf, weightOf } from '../engine/compute'
import { markMagic } from '../engine/odd'
import type { InventoryEntry, ItemDef } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { addPartyItems, saveBase, setUnidentified, type Thing } from '../online/party'
import { addCoins, awayWith, coinsAt, kindName, may, placeKey, samePlace, stashOf, storageData, whereText, type Base, type Place } from '../online/stash'
import { uid } from '../state'
import { Cp } from './Coin'
import { CustomForm } from './CustomItem'
import { dmKnows, realName, secretOf, UnidentifiedForm } from './Identify'
import { addToInventory, ItemCatalog, type ItemStart } from './EquipmentTab'
import { PartyLoot } from './PartyLoot'
import { Asked, CoinList, GoldPanel, mustFit, PartyItemPanel, PlaceSelect, roomAt, SidePanel, startPlace, thing, useCampaignView, weigh } from './PartyStash'
import { StoragePanel } from './PartyStorage'
import { BasePicture, hasSheet, StorageSheetPanel } from './StorageSheet'
import { thingMatches, ThingTable, THING_FILTERS } from './ThingTable'
import { useTask } from './useTask'

/** The campaign's Inventory page. */
export function PartyInventory({ campaign: c }: { campaign: Campaign }) {
  const { reg, comp, st } = useCampaignView(c), s = stashOf(c), t = useTask()
  const [open, setOpen] = useState<string>(), [panel, setPanel] = useState<'add' | 'gold' | 'storage' | { base: string } | { look: string } | null>(null)
  const [q, setQ] = useState(''), [filter, setFilter] = useState('all'), [at, setAt] = useState('all')
  setCurrencies(st.currencyDefs, st.currencyLook) // the coin table is shared with the player's own sheet
  const store = may(c, 'storage'), narrowed = !!q.trim() || filter !== 'all', total = addCoins(s.purses.map((p) => p.coins))
  const places: { place: Place; base?: Base }[] = [...c.members.map((m) => ({ place: { carrier: m.character } })), ...s.bases.map((b) => ({ place: { base: b.id }, base: b })), { place: {} }]
  const used = places.filter((p) => p.base || s.items.some((i) => samePlace(i, p.place)) || Object.values(coinsAt(s, p.place)).some(Boolean))
  const holder = used.some((p) => placeKey(p.place) === at) ? at : 'all', baseOf = (id?: string) => s.bases.find((b) => b.id === id), edited = panel && typeof panel === 'object' && 'base' in panel ? baseOf(panel.base) : undefined, looked = panel && typeof panel === 'object' && 'look' in panel ? baseOf(panel.look) : undefined
  const groups = used.filter((p) => holder === 'all' || placeKey(p.place) === holder).map(({ place, base }) => {
    const list = s.items.filter((i) => samePlace(i, place) && thingMatches(reg, i, q, filter))
    return { key: placeKey(place), list, base, empty: narrowed ? undefined : 'Empty.', head: <PlaceHead campaign={c} place={place} base={base} busy={t.busy} edit={store && base ? () => setPanel({ base: base.id }) : undefined} look={base && (c.is_dm || hasSheet(base)) ? () => setPanel({ look: base.id }) : undefined}
      reach={store && base && storageData(base).reach === 'there' ? () => void t.run(() => saveBase(c.id, base.id, base.name, !base.reachable)) : undefined} /> }
  }).filter((g) => g.list.length || !narrowed)
  const loot = <PartyLoot campaign={c} />
  return (
    <>
      {!c.is_dm && loot}
      <section className="card">
        <div className="row wrap party-top"><h2>Party inventory</h2><span className="spacer" />
          <button onClick={() => setPanel('gold')}>Gold</button>{store && <button onClick={() => setPanel('storage')}>Add storage</button>}</div>
        <p className="party-gold"><strong>Party gold</strong> <CoinList coins={total} /> <span className="muted small">worth <Cp cp={walletCp(total)} /></span></p>
        <Asked campaign={c} />
        <div className="sinv-search">
          <input type="search" placeholder="Search item names, types, rarities or tags" value={q} onChange={(e) => setQ(e.target.value)} />
          <select aria-label="Who or what has it" value={holder} onChange={(e) => setAt(e.target.value)}><option value="all">Everywhere</option>{used.map(({ place }) => <option key={placeKey(place)} value={placeKey(place)}>{whereText(c, place)}</option>)}</select>
          {(may(c, 'items_add') || may(c, 'custom_add')) && <button className="primary" onClick={() => setPanel('add')}>Add items</button>}
        </div>
        <div className="filter-chips sinv-filters">{THING_FILTERS.filter(([id]) => id !== 'attunement' || comp.attunement).map(([id, name]) => <button key={id} aria-pressed={filter === id} className={`chip ${filter === id ? 'on' : ''}`} onClick={() => setFilter(id)}>{name}</button>)}</div>
        {t.error && <p className="err" role="alert">{t.error}</p>}
        {groups.length ? <ThingTable real={(e) => realName(c, e)} groups={groups} reg={reg} comp={comp} open={setOpen} /> : <p className="muted">{narrowed ? 'Nothing matches.' : 'Nothing here yet.'}</p>}
      </section>
      {c.is_dm && loot}
      {open && <PartyItemPanel campaign={c} item={s.items.find((i) => i.id === open)} reg={reg} onClose={() => setOpen(undefined)} />}
      {panel === 'add' && <AddToParty campaign={c} onClose={() => setPanel(null)} />}
      {panel === 'gold' && <GoldPanel campaign={c} onClose={() => setPanel(null)} />}
      {panel === 'storage' && <StoragePanel campaign={c} onClose={() => setPanel(null)} />}
      {looked && <StorageSheetPanel campaign={c} base={looked} onClose={() => setPanel(null)} edit={store ? () => setPanel({ base: looked.id }) : undefined} />}
      {edited && <StoragePanel key={edited.id} campaign={c} base={edited} onClose={() => setPanel(null)} />}
    </>
  )
}

/** Above what's in one place: what it is, what it holds, and how full it is. */
function PlaceHead({ campaign: c, place, base, busy, edit, look, reach }: { look?: () => void; campaign: Campaign; place: Place; base?: Base; busy: boolean; edit?: () => void; reach?: () => void }) {
  const { reg, comp } = useCampaignView(c), s = stashOf(c), coins = coinsAt(s, place), room = roomAt(c, place), d = base && storageData(base), away = awayWith(c, place)
  const lb = base ? room.lb : s.items.filter((i) => samePlace(i, place)).reduce((w, i) => w + weightOf(reg, i.items), 0)
  const sh = d?.sheet?.type === 'creature' ? d.sheet : undefined
  const notes = [base && kindName(base), sh?.ac !== undefined && `AC ${sh.ac}`, sh?.max !== undefined && `${sh.hp ?? sh.max}/${sh.max} HP`, away && `with ${away}`, base && !base.reachable && !reach && 'out of reach'].filter(Boolean).join(' · ')
  return <div className="place-head">
    <div className="row wrap">{d?.pic && <BasePicture pic={d.pic} className="place-thumb" />}<b>{base ? base.name : whereText(c, place)}</b>{notes && <span className="muted small">{notes}</span>}
      {room.limit !== undefined ? <span className={`small ${room.over ? 'bad' : 'muted'}`}>{weigh(comp, lb)} / {weigh(comp, room.limit)}</span> : lb > 0 && <span className="muted small">{weigh(comp, lb)}</span>}
      <span className="spacer" />{reach && <button aria-pressed={base!.reachable} className={base!.reachable ? 'on' : ''} disabled={busy} onClick={reach}>{base!.reachable ? 'Within reach' : 'Out of reach'}</button>}{look && <button aria-label={`Open ${base!.name}`} onClick={look}>Open</button>}{edit && <button aria-label={`Edit ${base!.name}`} onClick={edit}>Edit</button>}</div>
    {d?.text && <p className="muted small place-text">{d.text}</p>}
    {Object.values(coins).some(Boolean) && <CoinList coins={coins} />}
  </div>
}

function AddToParty({ campaign: c, onClose }: { campaign: Campaign; onClose: () => void }) {
  const [to, setTo] = useState<Place>(() => startPlace(c))
  return <AddItemsPanel campaign={c} title="Add to the party inventory" catalog={may(c, 'items_add')} custom={may(c, 'custom_add')} onClose={onClose}
    head={<label className="stored-in">Goes to<PlaceSelect campaign={c} value={to} onChange={setTo} /></label>}
    onAdd={(e, what) => { mustFit(c, to, { items: [e] }); return addPartyItems(c.id, [e], to, what) }} />
}

/** Pick from the catalogue, or make something up. `onAdd` gets one thing at a time. */
export function AddItemsPanel({ campaign: c, title, head, catalog, custom, onAdd, onClose, say = 'Add', start }: { /** on its buttons */ say?: string; /** what to look for to begin with */ start?: ItemStart; campaign: Campaign; title: string; head?: ReactNode; catalog: boolean; custom: boolean; onAdd: (e: InventoryEntry, what: Thing) => Promise<void>; onClose: () => void }) {
  const { reg, comp, st } = useCampaignView(c), [mode, setMode] = useState<'items' | 'custom' | 'unid'>(catalog ? 'items' : 'custom'), unid = catalog && !start && st.options.unidentified !== false, [added, setAdded] = useState<string[]>([]), t = useTask()
  const add = (entries: InventoryEntry[], say: string) => t.run(async () => {
    for (const e of entries) await onAdd(dmKnows(c) ? markMagic(e, itemOf(reg, e)) : e, thing(reg, [e]))
    setAdded((a) => [say, ...a].slice(0, 5))
  })
  return (
    <SidePanel title={title} onClose={onClose}>
      {head}
      {catalog && (custom || unid) && <div className="seg add-mode">{([['items', 'Items'], ...(custom ? [['custom', 'Custom item']] : []), ...(unid ? [['unid', 'Unidentified']] : [])] as [typeof mode, string][]).map(([id, name]) => <button key={id} className={mode === id ? 'on' : ''} onClick={() => setMode(id)}>{name}</button>)}</div>}
      {added.length > 0 && <p className="good small" role="status">Added {added.join(', ')}</p>}
      {t.error && <p className="err" role="alert">{t.error}</p>}
      {mode === 'unid' ? <UnidentifiedForm reg={reg} comp={comp} dm={dmKnows(c)} busy={t.busy} label={say} onAdd={(e, real) => t.run(async () => {
        // first what it is, so there's never one the DM thinks is set and isn't
        if (real) await setUnidentified(c.id, secretOf(e), real.item, real.name)
        const what = thing(reg, [e]); await onAdd(e, what)
        setAdded((a) => [real?.name ?? what.name, ...a].slice(0, 5))
      })} /> : mode === 'custom' ? custom && <CustomForm reg={reg} comp={comp} busy={t.busy} label={say} onSave={(it) => add([{ uid: uid(), custom: it, qty: 1 }], it.name)} />
        : <ItemCatalog reg={reg} comp={comp} start={start} actions={(_it: ItemDef, pv, { blocked, choose }) => <span className="buy-actions">{blocked ? <button onClick={choose}>Choose</button>
          : <button className="good" disabled={t.busy} onClick={() => { const list: InventoryEntry[] = []; addToInventory(reg, list, pv, pv.bundle || 1); void add(list, pv.name) }}>{say}{pv.bundle ? ` ${pv.bundle}` : ''}</button>}</span>} />}
    </SidePanel>
  )
}
