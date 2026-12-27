import { useState } from 'react'
import { itemOf } from '../engine/compute'
import type { InventoryEntry, ItemDef, Registry } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { uid as newUid } from '../state'
import { addLoot, deleteLoot, giveAllLoot, giveLoot, removeLoot, saveLoot } from '../online/party'
import { may, type LootList, type Place } from '../online/stash'
import { ask } from './Ask'
import { CustomsPanel, CustomTools } from './CustomItem'
import { EditDeck } from './DeckEditor'
import { ItemContents, PoolSizes } from './ItemContents'
import { ItemTraits } from './ItemTraits'
import { MixRow } from './Mixing'
import { ItemDetails, rarityClass } from './EquipmentTab'
import { DmDisguise, DmIdentify, realName } from './Identify'
import { NotesAbout } from './DmNotes'
import { LootGenerator } from './LootGenerator'
import { AddItemsPanel } from './PartyInventory'
import { CoinInputs, CoinList, nameOf, PlaceSelect, Qty, roomAt, SidePanel, startPlace, thing, useCampaignView } from './PartyStash'
import { ThingTable } from './ThingTable'
import { useTask } from './useTask'

type Open = { list: string; what: 'add' | 'coins' | 'all' | { uid: string } } | 'customs' | 'generate' | null

/** What the DM has prepared to give out. Players see the lists they've been shown. */
export function PartyLoot({ campaign: c }: { campaign: Campaign }) {
  const lists = c.things?.loot, [open, setOpen] = useState<Open>(null), [name, setName] = useState(''), t = useTask()
  if (!lists || (!c.is_dm && !lists.length)) return null
  const at = open && typeof open === 'object' ? lists.find((l) => l.id === open.list) : undefined, close = () => setOpen(null), what = open && typeof open === 'object' ? open.what : null
  return (
    <section className="card">
      <div className="row wrap party-top"><h2>Loot</h2><span className="spacer" />{c.is_dm && <button onClick={() => setOpen('generate')}>Generate loot</button>}{c.is_dm && <button onClick={() => setOpen('customs')}>Custom items</button>}</div>
      {lists.map((l) => <List key={l.id} campaign={c} list={l} open={(what) => setOpen({ list: l.id, what })} />)}
      {c.is_dm && <form className="row wrap" onSubmit={(e) => { e.preventDefault(); void t.run(() => saveLoot(c.id, crypto.randomUUID(), name.trim(), false)).then((ok) => { if (ok) setName('') }) }}>
        <input className="grow" aria-label="New loot list" placeholder="Goblin cave" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /><button disabled={t.busy || !name.trim()}>Add a list</button></form>}
      {t.error && <p className="err" role="alert">{t.error}</p>}
      {open === 'generate' && c.is_dm && <LootGenerator campaign={c} onClose={close} />}
      {open === 'customs' && <CustomsPanel campaign={c} onClose={close} />}
      {at && what === 'add' && <AddItemsPanel campaign={c} title={`Add to ${at.name}`} catalog custom onAdd={(e, th) => addLoot(at.id, [e], null, th.stack)} onClose={close} />}
      {at && what === 'coins' && <Coins campaign={c} list={at} onClose={close} />}
      {at && what === 'all' && <All campaign={c} list={at} onClose={close} />}
      {at && what && typeof what === 'object' && <Thing key={what.uid} campaign={c} list={at} uid={what.uid} onClose={close} />}
    </section>
  )
}

function List({ campaign: c, list: l, open }: { campaign: Campaign; list: LootList; open: (what: Extract<Open, object>['what']) => void }) {
  const { reg, comp } = useCampaignView(c), t = useTask(), [name, setName] = useState<string>(), gold = Object.values(l.coins).some(Boolean)
  const save = (n: string, shown: boolean) => t.run(() => saveLoot(c.id, l.id, n, shown))
  const remove = async () => {
    if ((!l.items.length && !gold) || await ask({ title: `Remove ${l.name}?`, yes: 'Remove', danger: true, body: <p>Everything still in it goes too.</p> })) void t.run(() => deleteLoot(l.id))
  }
  return (
    <div className="party-place">
      <div className="row wrap">{name === undefined ? <h3>{l.name}</h3> : <form className="row" onSubmit={(e) => { e.preventDefault(); void save(name.trim(), l.shown).then((ok) => { if (ok) setName(undefined) }) }}>
        <input autoFocus aria-label="Name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /><button disabled={t.busy || !name.trim()}>Save</button><button type="button" onClick={() => setName(undefined)}>Cancel</button></form>}
        <span className="spacer" />
        {c.is_dm && <><button aria-pressed={l.shown} className={l.shown ? 'on' : ''} disabled={t.busy} onClick={() => void save(l.name, !l.shown)}>{l.shown ? 'Shown to players' : 'Hidden'}</button>
          <button onClick={() => open('add')}>Add items</button><button onClick={() => open('coins')}>Coins</button>
          <button disabled={!l.items.length && !gold} onClick={() => open('all')}>Give all to the party</button>
          <button onClick={() => setName(l.name)}>Rename</button><button className="danger" disabled={t.busy} onClick={() => void remove()}>Remove</button></>}
        {!c.is_dm && gold && <button onClick={() => open('coins')}>Take coins</button>}</div>
      {c.is_dm && <NotesAbout campaign={c} link={{ kind: 'loot', id: l.id }} />}
      {gold && <p><CoinList coins={l.coins} /></p>}
      {l.items.length > 0 ? <ThingTable real={(e) => realName(c, e)} reg={reg} comp={comp} groups={[{ key: l.id, list: l.items.map((items) => ({ id: items[0].uid, items })) }]} open={(uid) => open({ uid })} /> : !gold && <p className="muted small">Empty.</p>}
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </div>
  )
}

/** Who gets it: a character's own things, or the party inventory. */
function GiveTo({ campaign: c, busy, load, perm, give }: { campaign: Campaign; busy: boolean; load: Parameters<typeof roomAt>[2]; perm: 'items_add' | 'gold_add'; give: (to: Place | { character: string }) => void }) {
  const takers = c.is_dm ? c.members : c.members.filter((m) => m.mine)
  const [who, setWho] = useState((takers.find((m) => m.mine) ?? takers[0])?.character ?? ''), [to, setTo] = useState<Place>(() => startPlace(c))
  return <>
    {takers.length > 0 && <div className="row"><button className="good" disabled={busy} onClick={() => give({ character: who })}>{c.is_dm ? 'Give to' : 'Take'}</button>
      {takers.length > 1 ? <select aria-label="Which character" value={who} onChange={(e) => setWho(e.target.value)}>{takers.map((m) => <option key={m.character} value={m.character}>{m.name}</option>)}</select> : <span className="muted small">{takers[0].name}</span>}</div>}
    {may(c, perm) && <div className="row"><button disabled={busy || roomAt(c, to, load).full} onClick={() => give(to)}>Put in the party inventory</button><PlaceSelect campaign={c} value={to} onChange={setTo} load={load} /></div>}
  </>
}

function Thing({ campaign: c, list: l, uid, onClose }: { campaign: Campaign; list: LootList; uid: string; onClose: () => void }) {
  const { reg } = useCampaignView(c), t = useTask(), [want, setWant] = useState<number>(), items = l.items.find((g) => g[0].uid === uid)
  if (!items) return <SidePanel title="No longer there" onClose={onClose}><p className="muted">Someone took it.</p></SidePanel>
  const e = items[0], it = itemOf(reg, e), whole = items.length > 1, qty = whole ? e.qty : Math.min(want ?? e.qty, e.qty), n = qty < e.qty ? qty : null
  const go = (fn: () => Promise<void>) => void t.run(fn).then((ok) => { if (ok) onClose() })
  // the new one goes first and the old one last, so nothing is lost if the connection is
  const change = async (next: InventoryEntry) => { await addLoot(l.id, [{ ...next, uid: newUid() }], null, false); await removeLoot(l.id, e.uid, null, null) }, swap = (next: InventoryEntry) => t.run(() => change(next))
  return (
    <SidePanel title={<span className={rarityClass(it?.rarity)}>{nameOf(reg, e)}</span>} onClose={onClose}>
      <div className="party-act">
        {!whole && e.qty > 1 && <div className="row"><span>How many</span><Qty value={qty} max={e.qty} onChange={setWant} /></div>}
        <GiveTo campaign={c} busy={t.busy} perm="items_add" load={{ items: [{ ...e, qty }, ...items.slice(1)] }} give={(to) => go(() => giveLoot(l.id, { uid, qty: n }, to, thing(reg, items)))} />
        {c.is_dm && <div className="row"><button className="danger" disabled={t.busy} onClick={() => go(() => removeLoot(l.id, uid, n, null))}>Remove</button></div>}
      </div>
      {t.error && <p className="err" role="alert">{t.error}</p>}
      {e.notes && <p>{e.notes}</p>}
      {whole && <><h4>Inside</h4><ul className="join-notes">{items.slice(1).map((x) => <li key={x.uid}>{nameOf(reg, x)}{x.qty > 1 ? ` × ${x.qty}` : ''}</li>)}</ul></>}
      {it && c.is_dm && !whole && !e.unid && <LootEdit key={e.uid} {...{ reg, it, e }} busy={t.busy} save={swap} onDone={onClose} />}
      {it && c.is_dm && !whole && !e.unid && <MixRow {...{ reg, it, e }} campaign={c} set={async (n) => { await change(n); onClose() }} />}
      {it?.deck && c.is_dm && !whole && !e.unid && <EditDeck {...{ reg, it }} deck={e.deck} busy={t.busy} save={(deck) => go(async () => {
        await addLoot(l.id, [{ ...e, uid: newUid(), deck }], null, false)
        await removeLoot(l.id, e.uid, null, null)
      })} />}
      {it && <ItemDetails item={it} />}
      {e.unid && <DmIdentify campaign={c} e={e} />}
      {!whole && <DmDisguise campaign={c} e={e} list={l.id} />}
      {c.is_dm && e.custom && <CustomTools campaign={c} item={e.custom} />}
    </SidePanel>
  )
}

/** For the DM: what can be set about something before it's handed out: its properties and runes, what's in it, its gems. */
function LootEdit({ reg, it, e, busy, save, onDone }: { reg: Registry; it: ItemDef; e: InventoryEntry; busy: boolean; save: (e: InventoryEntry) => Promise<boolean>; onDone: () => void }) {
  const [draft, setDraft] = useState(e), now = itemOf(reg, draft) ?? it
  if (!it.rarity && !e.custom) return null
  return <><ItemTraits any={!it.randomProperties} {...{ reg, it }} traits={draft.traits} set={(traits) => setDraft({ ...draft, traits })} />
    <ItemContents it={now} e={draft} set={setDraft} dm /><PoolSizes it={now} e={draft} set={setDraft} />
    {draft !== e && <div className="row"><button className="good" disabled={busy} onClick={() => void save(draft).then((ok) => { if (ok) onDone() })}>Save</button><button disabled={busy} onClick={() => setDraft(e)}>Undo</button></div>}</>
}

function Coins({ campaign: c, list: l, onClose }: { campaign: Campaign; list: LootList; onClose: () => void }) {
  const has = Object.values(l.coins).some(Boolean), [adding, setAdding] = useState(c.is_dm && !has), [coins, setCoins] = useState<Record<string, number>>({}), t = useTask(), any = Object.keys(coins).length > 0
  const go = (fn: () => Promise<void>) => void t.run(fn).then((ok) => { if (ok) onClose() })
  const pick = (a: boolean) => { setAdding(a); setCoins({}) }
  return (
    <SidePanel title={`Coins in ${l.name}`} onClose={onClose}>
      {c.is_dm && <div className="seg gold-modes"><button className={adding ? 'on' : ''} onClick={() => pick(true)}>Add</button><button className={adding ? '' : 'on'} disabled={!has} onClick={() => pick(false)}>Give out</button></div>}
      <CoinInputs value={coins} onChange={setCoins} max={adding ? undefined : l.coins} />
      {!adding && <button className="linkish small" onClick={() => setCoins(Object.fromEntries(Object.entries(l.coins).filter(([, v]) => v > 0)))}>All of it</button>}
      <div className="party-act">{adding ? <div className="row"><button className="good" disabled={t.busy || !any} onClick={() => go(() => addLoot(l.id, null, coins))}>Add</button></div>
        : <><GiveTo campaign={c} busy={t.busy || !any} perm="gold_add" load={{ coins }} give={(to) => go(() => giveLoot(l.id, { coins }, to, { name: 'Coins', stack: false }))} />
          {c.is_dm && <div className="row"><button className="danger" disabled={t.busy || !any} onClick={() => go(() => removeLoot(l.id, null, null, coins))}>Remove</button></div>}</>}</div>
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </SidePanel>
  )
}

function All({ campaign: c, list: l, onClose }: { campaign: Campaign; list: LootList; onClose: () => void }) {
  const [to, setTo] = useState<Place>(() => startPlace(c)), t = useTask(), load = { items: l.items.flat(), coins: l.coins }
  return (
    <SidePanel title={`Give ${l.name} to the party`} onClose={onClose}>
      <label className="stored-in">Goes to<PlaceSelect campaign={c} value={to} onChange={setTo} load={load} /></label>
      <p><button className="good" disabled={t.busy || roomAt(c, to, load).full} onClick={() => void t.run(() => giveAllLoot(l.id, to)).then((ok) => { if (ok) onClose() })}>Give all</button></p>
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </SidePanel>
  )
}
