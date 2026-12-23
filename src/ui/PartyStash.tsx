import { useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CURRENCIES, setCurrencies, walletCp } from '../engine/coins'
import { compute, itemOf, weightOf, type Computed } from '../engine/compute'
import { stacks } from '../engine/items'
import { settingsOf, viewFor } from '../engine/settings'
import type { InventoryEntry, ItemDef, Registry } from '../engine/types'
import { campaignRegistry, type Campaign, type Member } from '../online/campaigns'
import { addPartyItems, deleteBase, moveGold, moveItem, removeItem, saveBase, takeItem, withdrawGift, type GoldTo } from '../online/party'
import { addCoins, asksFirst, coinsAt, elsewhere, inReach, isMine, isOurs, may, placeFrom, placeKey, placeName, samePlace, splitCoins, stashOf, type Base, type PartyItem, type Place } from '../online/stash'
import { useOwnCampaigns } from '../online/view'
import { newCharacter, uid } from '../state'
import { useAccess } from './access'
import { Cp } from './Coin'
import { addToInventory, ItemCatalog, ItemDetails, rarityClass } from './EquipmentTab'
import { ask } from './Ask'
import { useTask } from './useTask'

type Coins = Record<string, number>
export const nameOf = (reg: Registry, e: InventoryEntry) => itemOf(reg, e)?.name ?? e.itemId ?? 'Item'
export const thing = (reg: Registry, items: InventoryEntry[]) => ({ name: nameOf(reg, items[0]), stack: items.length === 1 && stacks(itemOf(reg, items[0])) })
/** The campaign's content and rules, and a stand-in character to work units out with. */
export function useCampaignView(c: Campaign) {
  return useMemo(() => {
    const full = campaignRegistry(c), char = { ...newCharacter(full.rules.abilities.map((a) => a.id)), ownRules: true, settings: {} }
    const st = settingsOf(char, full), reg = viewFor(full, st)
    return { reg, comp: compute(char, reg), st }
  }, [c])
}

export function SidePanel({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  return createPortal(
    <div className="sd-backdrop" onClick={onClose}>
      <aside className="sd-panel sinv-panel" role="dialog" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') onClose() }}>
        <header><h3>{title}</h3><button className="linkish" onClick={onClose} aria-label="Close">✕</button></header>
        {children}
      </aside>
    </div>, document.body)
}

/** Says when someone else has to agree first. */
function AskNote({ campaign: c, to }: { campaign: Campaign; to: Place }) {
  const away = elsewhere(c, to.carrier)
  return <>{away && <small className="warn-text asks-first">{placeName(c, to)} isn't with you: they're with {away}.</small>}<Asks campaign={c} to={to} /></>
}
/** Before something goes to a character who has split off, or from one: whether to do it anyway. */
export async function evenAway(c: Campaign, character: string) {
  const away = elsewhere(c, character), name = c.members.find((m) => m.character === character)?.name
  return !away || await ask({ title: `Give it to ${name} anyway?`, yes: 'Give it', body: <p>{name} isn't with you right now: they're with {away}.</p> })
}
function Asks({ campaign: c, to }: { campaign: Campaign; to: Place }) {
  if (!asksFirst(c, to)) return null
  return <small className="muted asks-first">{c.view?.own ? `A player would have to ask ${placeName(c, to)} first. You're the DM, so it goes straight away.` : `${placeName(c, to)} is asked first.`}</small>
}

export function PlaceSelect({ campaign: c, value, onChange, not }: { campaign: Campaign; value: Place; onChange: (p: Place) => void; /** where it is already */ not?: Place }) {
  const s = stashOf(c), show = (p: Place) => !not || !samePlace(p, not)
  return <>
    <select value={placeKey(value)} onChange={(e) => onChange(placeFrom(e.target.value))}>
      {c.members.filter((m) => show({ carrier: m.character })).map((m) => <option key={m.character} value={`c:${m.character}`}>Carried by {m.name}</option>)}
      {s.bases.filter((b) => show({ base: b.id })).map((b) => <option key={b.id} value={`b:${b.id}`} disabled={!inReach(c, { base: b.id })}>At {b.name}{b.reachable ? '' : ' (out of reach)'}</option>)}
      {show({}) && <option value="">With nobody</option>}
    </select>
    <AskNote campaign={c} to={value} />
  </>
}
/** Where something new goes to begin with: with the player's own character, or else nobody. */
const startPlace = (c: Campaign): Place => { const m = c.members.find((x) => x.mine); return m ? { carrier: m.character } : {} }

export function Qty({ value, max, onChange }: { value: number; max: number; onChange: (n: number) => void }) {
  return (
    <span className="qty">
      <button type="button" disabled={value <= 1} onClick={() => onChange(value - 1)}>−</button>
      <input type="number" className="qty-in" aria-label="How many" min={1} max={max} value={value} onChange={(e) => onChange(Math.max(1, Math.min(max, Math.floor(+e.target.value || 1))))} />
      <button type="button" disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>+</button>
      <span className="muted small">of {max}</span>
    </span>
  )
}

export function CoinInputs({ value, onChange, max }: { value: Coins; onChange: (c: Coins) => void; max?: Coins }) {
  return (
    <div className="coin-inputs">{CURRENCIES.map((k) => (
      <label key={k.id} title={k.name}><span><i className="coin-dot" style={{ background: k.color }} /> {k.short}</span>
        <input type="number" min={0} max={max ? max[k.id] ?? 0 : undefined} placeholder={max ? String(max[k.id] ?? 0) : '0'} value={value[k.id] || ''}
          onChange={(e) => { const n = Math.max(0, Math.floor(+e.target.value || 0)), next = { ...value }; if (n) next[k.id] = max ? Math.min(n, max[k.id] ?? 0) : n; else delete next[k.id]; onChange(next) }} /></label>
    ))}</div>
  )
}
export function CoinList({ coins }: { coins: Coins }) {
  const has = CURRENCIES.filter((k) => coins[k.id])
  // a coin that's since been taken out of the rules still shows
  const other = Object.keys(coins).filter((k) => coins[k] && !CURRENCIES.some((c) => c.id === k))
  return <span className="coin-list">{has.map((k) => <span key={k.id}><b>{coins[k.id].toLocaleString()}</b> <i className="coin-dot" style={{ background: k.color }} />{k.short}</span>)}{other.map((k) => <span key={k}><b>{coins[k]}</b> {k}</span>)}{!has.length && !other.length && <span className="muted">No coins</span>}</span>
}

// ---------- one item ----------

/** A party item's side panel. */
export function PartyItemPanel({ campaign: c, item, reg, onClose }: { campaign: Campaign; item: PartyItem | undefined; reg: Registry; onClose: () => void }) {
  if (!item) return <SidePanel title="No longer in the party inventory" onClose={onClose}><p className="muted">Someone took or moved it.</p></SidePanel>
  return <Item key={item.id} {...{ campaign: c, item, reg, onClose }} />
}
function Item({ campaign: c, item, reg, onClose }: { campaign: Campaign; item: PartyItem; reg: Registry; onClose: () => void }) {
  const e = item.items[0], it = itemOf(reg, e), whole = item.items.length > 1
  const here: Place = { carrier: item.carrier, base: item.base }, ours = isOurs(c, item.carrier), own = ours || isMine(c, item.carrier), takes = own || may(c, 'items_take'), moves = own || may(c, 'items_move'), removes = ours || may(c, 'items_remove'), away = elsewhere(c, item.carrier), reach = inReach(c, here)
  const takers = c.is_dm ? c.members : c.members.filter((m) => m.mine)
  const [want, setQty] = useState(e.qty), [who, setWho] = useState((takers.find((m) => m.mine) ?? takers[0])?.character ?? '')
  const places = [...c.members.map((m): Place => ({ carrier: m.character })), ...stashOf(c).bases.filter((b) => inReach(c, { base: b.id })).map((b): Place => ({ base: b.id })), {}].filter((p) => !samePlace(p, here))
  const [picked, setTo] = useState<Place>(places[0]), to = places.find((p) => samePlace(p, picked)) ?? places[0]
  const t = useTask(), qty = Math.min(want, e.qty), n = whole || qty >= e.qty ? null : qty, what = thing(reg, item.items)
  const go = (fn: () => Promise<void>) => void t.run(fn).then((ok) => { if (ok) onClose() })
  const remove = async () => {
    if (await ask({ title: `Remove ${n ?? e.qty} × ${what.name}?`, yes: 'Remove', danger: true, body: <p>It's gone for the whole party.{whole && " What's inside goes too."}</p> })) go(() => removeItem(item.id, n, what.name))
  }
  return (
    <SidePanel title={<span className={rarityClass(it?.rarity)} style={it?.color ? { color: it.color } : { color: 'var(--rar, inherit)' }}>{what.name}</span>} onClose={onClose}>
      <p className="muted small">{item.carrier ? `Carried by ${placeName(c, here)}` : item.base ? `At ${placeName(c, here)}` : 'With nobody'} · added by {item.by}</p>
      {away && <p className="warn-text small">{placeName(c, here)} isn't with you: they're with {away}.</p>}
      {!takes && !moves && !removes ? <p>Your roles don't let you take or move party items.</p> : !reach ? <p>{placeName(c, here)} is out of reach right now, so this can't be moved.</p> : (
        <div className="party-act">
          {!whole && e.qty > 1 && <div className="row"><span>How many</span><Qty value={qty} max={e.qty} onChange={setQty} /></div>}
          {takes && takers.length > 0 && <div className="row"><button className="good" disabled={t.busy} onClick={() => go(() => takeItem(item.id, who, n, what))}>{c.is_dm ? 'Give to' : 'Take'}</button>
            {takers.length > 1 ? <select aria-label="Which character" value={who} onChange={(x) => setWho(x.target.value)}>{takers.map((m) => <option key={m.character} value={m.character}>{m.name}</option>)}</select>
              : <span className="muted small">{c.is_dm ? takers[0].name : `into ${takers[0].name}'s own inventory`}</span>}</div>}
          {moves && <div className="row"><button disabled={t.busy} onClick={() => go(() => moveItem(item.id, n, to, what))}>Move</button><PlaceSelect campaign={c} value={to} onChange={setTo} not={here} /></div>}
          {removes && <div className="row"><button className="danger" disabled={t.busy} onClick={() => void remove()}>Remove</button><span className="muted small">Used up, sold or lost.</span></div>}
        </div>
      )}
      {t.error && <p className="err" role="alert">{t.error}</p>}
      <Asked campaign={c} item={e.uid} />
      {e.notes && <p>{e.notes}</p>}
      {whole && <><h4>Inside</h4><ul className="join-notes">{item.items.slice(1).map((x) => <li key={x.uid}>{nameOf(reg, x)}{x.qty > 1 ? ` × ${x.qty}` : ''}</li>)}</ul></>}
      {it && <ItemDetails item={it} />}
    </SidePanel>
  )
}

/** On your own sheet: put some of your coins in the party's. */
export function PutInPartyGold({ coins, reg }: { coins: Coins; reg: Registry }) {
  const { campaigns } = useOwnCampaigns(), someoneElses = useAccess(), c = campaigns.find((x) => x.id === reg.party?.campaign)
  const [put, setPut] = useState<Coins>({}), [to, setTo] = useState<Place>({ carrier: reg.party?.character }), t = useTask()
  if (!c || someoneElses || !reg.party || !may(c, 'gold_add')) return null
  const character = reg.party.character
  return (
    <details className="feat-custom give-party"><summary>Put in the party gold</summary>
      <div className="party-act"><CoinInputs value={put} onChange={setPut} max={coins} />
        <div className="row"><button className="good" disabled={t.busy || !Object.keys(put).length} onClick={() => void t.run(() => moveGold(c.id, { character }, [{ ...to, coins: put }])).then((ok) => { if (ok) setPut({}) })}>Put in</button><PlaceSelect campaign={c} value={to} onChange={setTo} /></div>
        {t.error && <p className="err" role="alert">{t.error}</p>}</div>
    </details>
  )
}

/** On a sheet: what the character carries for the party. */
export function CarriedForParty({ reg, comp }: { reg: Registry; comp: Computed }) {
  const { campaigns } = useOwnCampaigns(), c = campaigns.find((x) => x.id === reg.party?.campaign), [open, setOpen] = useState<string>()
  if (!c || !reg.party) return null
  const { character } = reg.party, items = stashOf(c).items.filter((i) => i.carrier === character), coins = coinsAt(stashOf(c), { carrier: character }), gold = Object.values(coins).some(Boolean)
  if (!items.length && !gold) return null
  return (
    <div className="carried-party">
      <h4>Carrying for the party <span className="muted small">· {comp.units.weight(weightOf(reg, reg.party.items))} · counts toward the load</span></h4>
      {gold && <CoinList coins={coins} />}
      <Rows items={items} reg={reg} comp={comp} open={setOpen} />
      {open && <PartyItemPanel campaign={c} item={items.find((i) => i.id === open)} reg={reg} onClose={() => setOpen(undefined)} />}
    </div>
  )
}

function Rows({ items, reg, comp, open }: { items: PartyItem[]; reg: Registry; comp: Computed; open: (id: string) => void }) {
  if (!items.length) return null
  return (
    <ul className="party-items">{items.map((i) => {
      const e = i.items[0], it = itemOf(reg, e), w = weightOf(reg, i.items)
      return <li key={i.id}><button onClick={() => open(i.id)}>
        <span className={`sinv-name ${rarityClass(it?.rarity)}`} style={it?.color ? { color: it.color } : undefined}>{nameOf(reg, e)}{e.qty > 1 && <b> × {e.qty}</b>}</span>
        <span className="muted small">{[i.items.length > 1 && `${i.items.length - 1} thing${i.items.length > 2 ? 's' : ''} inside`, e.notes].filter(Boolean).join(' · ')}</span>
        <span className="muted small num">{w ? comp.units.weight(Math.round(w * 100) / 100) : '—'}</span></button></li>
    })}</ul>
  )
}

/** What the player has asked others to carry for the party, until they answer. `item`: only this one. */
function Asked({ campaign: c, item }: { campaign: Campaign; item?: string }) {
  const t = useTask(), mine = c.members.filter((m) => m.mine).map((m) => m.character)
  const list = (c.gifts ?? []).filter((g) => (g.carry || g.party) && mine.includes(g.from) && !mine.includes(g.to) && (!item || g.items?.[0].uid === item))
  return <>
    {list.map((g) => <p key={g.id} className="small offer">You've {g.party ? 'offered' : 'asked'} {placeName(c, { carrier: g.to })} {!g.party && 'to carry '}{g.coins ? <CoinList coins={g.coins} /> : <b>{g.items![0].qty > 1 && `${g.items![0].qty} × `}{g.name}</b>}{g.party && ' of the party gold'}. It stays where it is until they accept. <button disabled={t.busy} onClick={() => void t.run(() => withdrawGift(g.id))}>Take back</button></p>)}
    {t.error && <p className="err small" role="alert">{t.error}</p>}
  </>
}

// ---------- the campaign page ----------

export function PartyInventory({ campaign: c }: { campaign: Campaign }) {
  const { reg, comp, st } = useCampaignView(c), s = stashOf(c)
  const [open, setOpen] = useState<string>(), [panel, setPanel] = useState<'add' | 'gold' | null>(null), [q, setQ] = useState('')
  setCurrencies(st.currencyDefs, st.currencyLook) // the coin table is shared with the player's own sheet
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const match = (i: PartyItem) => { const hay = i.items.map((e) => `${nameOf(reg, e)} ${itemOf(reg, e)?.type ?? ''} ${e.notes ?? ''}`).join(' ').toLowerCase(); return words.every((w) => hay.includes(w)) }
  const places: { place: Place; name: string; note?: string; base?: Base }[] = [
    ...c.members.map((m) => ({ place: { carrier: m.character }, name: `Carried by ${m.name}`, note: 'counts toward their load' })),
    ...s.bases.map((b) => ({ place: { base: b.id }, name: b.name, note: b.reachable ? 'a base · weighs on nobody' : 'a base · out of reach', base: b })),
    { place: {}, name: 'With nobody', note: 'weighs on nobody until someone carries it' },
  ]
  const total = addCoins(s.purses.map((p) => p.coins))
  return (
    <>
      <section className="card">
        <div className="row wrap party-top"><h2>Party inventory</h2><span className="spacer" />
          {(may(c, 'items_add') || may(c, 'custom_add')) && <button className="on" onClick={() => setPanel('add')}>Add items</button>}<button onClick={() => setPanel('gold')}>Gold…</button></div>
        <p className="party-gold"><strong>Party gold</strong> <CoinList coins={total} /> <span className="muted small">worth <Cp cp={walletCp(total)} /></span></p>
        <Asked campaign={c} />
        {s.items.length > 8 && <input type="search" placeholder="Search the party's items" value={q} onChange={(e) => setQ(e.target.value)} />}
        {!s.items.length && <p className="muted">Nothing here yet. Add items here, or click one on your sheet's Inventory and choose Party inventory.</p>}
        {places.map((p) => {
          const items = s.items.filter((i) => samePlace(i, p.place)), coins = coinsAt(s, p.place), gold = Object.values(coins).some(Boolean)
          if (!items.length && !gold && !p.base) return null
          return (
            <div key={placeKey(p.place)} className="party-place">
              <h3>{p.name} <small className="muted">· {items.length ? `${comp.units.weight(Math.round(items.reduce((w, i) => w + weightOf(reg, i.items), 0) * 100) / 100)} · ` : ''}{p.note}</small></h3>
              {gold && <CoinList coins={coins} />}
              <Rows items={items.filter(match)} reg={reg} comp={comp} open={setOpen} />
              {!items.length && !gold && <p className="muted small">Empty.</p>}
            </div>
          )
        })}
      </section>
      {(may(c, 'storage') || s.bases.length > 0) && <Bases campaign={c} />}
      {open && <PartyItemPanel campaign={c} item={s.items.find((i) => i.id === open)} reg={reg} onClose={() => setOpen(undefined)} />}
      {panel === 'add' && <AddPanel campaign={c} reg={reg} comp={comp} onClose={() => setPanel(null)} />}
      {panel === 'gold' && <GoldPanel campaign={c} onClose={() => setPanel(null)} />}
    </>
  )
}

function AddPanel({ campaign: c, reg, comp, onClose }: { campaign: Campaign; reg: Registry; comp: Computed; onClose: () => void }) {
  const [to, setTo] = useState<Place>(() => startPlace(c)), [name, setName] = useState(''), [added, setAdded] = useState<string[]>([]), t = useTask()
  const add = (entries: InventoryEntry[], say: string) => void t.run(async () => {
    for (const e of entries) await addPartyItems(c.id, [e], to, thing(reg, [e]))
    setAdded((a) => [say, ...a].slice(0, 5))
  })
  const custom = () => { if (!name.trim()) return; const u = uid(); add([{ uid: u, custom: { id: `custom_${u}`, name: name.trim(), type: 'gear' }, qty: 1 }], name.trim()); setName('') }
  return (
    <SidePanel title="Add to the party inventory" onClose={onClose}>
      <label className="stored-in">Goes to<PlaceSelect campaign={c} value={to} onChange={setTo} /></label>
      {added.length > 0 && <p className="good small" role="status">Added {added.join(', ')}</p>}
      {t.error && <p className="err" role="alert">{t.error}</p>}
      {may(c, 'custom_add') && <div className="temp-add"><input placeholder="Or add a custom item by name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') custom() }} /><button disabled={!name.trim() || t.busy} onClick={custom}>Add</button></div>}
      {may(c, 'items_add') && <ItemCatalog reg={reg} comp={comp} actions={(_it: ItemDef, pv, { blocked, choose }) => <span className="buy-actions">{blocked ? <button onClick={choose}>Choose…</button>
        : <button className="good" disabled={t.busy} onClick={() => { const list: InventoryEntry[] = []; addToInventory(reg, list, pv, pv.bundle || 1); add(list, pv.name) }}>Add{pv.bundle ? ` ${pv.bundle}` : ''}</button>}</span>} />}
    </SidePanel>
  )
}

type GoldMode = 'found' | 'take' | 'share' | 'move' | 'spend'
function GoldPanel({ campaign: c, onClose }: { campaign: Campaign; onClose: () => void }) {
  const s = stashOf(c), mine = c.members.filter((m) => m.mine)
  const has = (p: Place) => Object.values(coinsAt(s, p)).some(Boolean)
  const holders = [...c.members.map((m): Place => ({ carrier: m.character })), ...s.bases.map((b): Place => ({ base: b.id })), {}].filter((p) => has(p) && inReach(c, p))
  const [picked, setMode] = useState<GoldMode>(), [coins, setCoins] = useState<Coins>({}), [to, setTo] = useState<Place>(() => startPlace(c)), [fromKey, setFrom] = useState<string>()
  const [who, setWho] = useState<string>(mine[0]?.character ?? c.members[0]?.character ?? ''), [not, setNot] = useState<string[]>([]), [done, setDone] = useState(''), t = useTask()
  // what the player carries can always be taken back or put down
  const fromFor = (m: GoldMode) => (may(c, m === 'take' ? 'gold_take' : 'gold_manage') ? holders : holders.filter((p) => isOurs(c, p.carrier) || ((m === 'take' || m === 'move') && isMine(c, p.carrier))))
  const MODES = ([['found', 'Add found gold'], ['share', 'Share out'], ['take', c.is_dm ? 'Give' : 'Take'], ['move', 'Move'], ['spend', 'Spend']] as [GoldMode, string][]).filter(([m]) => (m === 'found' ? may(c, 'gold_add') : fromFor(m).length > 0))
  const mode = MODES.find(([m]) => m === picked)?.[0] ?? MODES[0]?.[0] ?? 'found', able = MODES.length > (may(c, 'gold_add') ? 1 : 0) || may(c, 'gold_take') || may(c, 'gold_manage')
  const sources = fromFor(mode), from = sources.find((p) => placeKey(p) === fromKey) ?? sources[0], out = mode !== 'found'
  const sharing = c.members.filter((m) => !not.includes(m.character)), { each, left } = splitCoins(coins, Math.max(1, sharing.length))
  const anyone = may(c, 'gold_take') || (out && isOurs(c, from?.carrier))
  const max = out && from ? coinsAt(s, from) : undefined, any = Object.keys(coins).length > 0
  const over = !!max && Object.entries(coins).some(([k, v]) => v > (max[k] ?? 0))
  const target = to && from && mode === 'move' && samePlace(to, from) ? undefined : to
  const ready = any && !over && (mode !== 'share' || (sharing.length > (anyone ? 0 : 1) && Object.keys(each).length > 0)) && (mode !== 'move' || !!target)
  const go = () => void t.run(async () => {
    const list: GoldTo[] = mode === 'share' ? sharing.map((m) => ({ character: m.character, coins: each })) : mode === 'take' ? [{ character: who, coins }] : mode === 'spend' ? [{ spent: true, coins }] : [{ ...to, coins }]
    await moveGold(c.id, out ? from : { new: true }, list)
    setCoins({}); setDone('Done.')
  })
  const pick = (m: GoldMode) => { setMode(m); setCoins({}); setDone('') }
  return (
    <SidePanel title="Party gold" onClose={onClose}>
      <div className="seg gold-modes">{MODES.map(([id, name]) => <button key={id} className={mode === id ? 'on' : ''} onClick={() => pick(id)}>{name}</button>)}</div>
      {!able && <p className="muted small">Your roles don't let you take party gold{may(c, 'gold_add') ? ', but you can add to it' : ''}.</p>}
      {may(c, 'gold_add') && <p className="muted small">To put in your own coins, open the coins on your sheet's Inventory.</p>}
      {out && from && <label className="stored-in">From<select value={placeKey(from)} onChange={(e) => { setFrom(e.target.value); setCoins({}) }}>{sources.map((p) => <option key={placeKey(p)} value={placeKey(p)}>{p.carrier ? `Carried by ${placeName(c, p)}` : placeName(c, p)}</option>)}</select></label>}
      {MODES.length > 0 && (!out || from) && <CoinInputs value={coins} onChange={(x) => { setCoins(x); setDone('') }} max={max} />}
      {max && <button className="linkish small" onClick={() => setCoins(Object.fromEntries(Object.entries(max).filter(([, v]) => v > 0)))}>All of it</button>}
      {(mode === 'found' || mode === 'move') && <label className="stored-in">Goes to<PlaceSelect campaign={c} value={to} onChange={setTo} /></label>}
      {mode === 'move' && !target && <p className="muted small">It's already there. Pick somewhere else.</p>}
      {mode === 'take' && <label className="stored-in">Into the purse of<select value={who} onChange={(e) => setWho(e.target.value)}>{(anyone ? c.members : mine).map((m: Member) => <option key={m.character} value={m.character}>{m.name}</option>)}</select><AskNote campaign={c} to={{ carrier: who }} /></label>}
      {mode === 'share' && <div className="share-out"><h4>Between</h4>
        {c.members.map((m) => <label key={m.character} className="row"><input type="checkbox" checked={!not.includes(m.character)} onChange={(e) => setNot(e.target.checked ? not.filter((x) => x !== m.character) : [...not, m.character])} /> {m.name}</label>)}
        {any && <p>Each gets <CoinList coins={each} />{Object.keys(left).length > 0 && <span className="muted small block"><CoinList coins={left} /> can't be split evenly, so it stays with the party.</span>}</p>}
        {sharing.some((m) => asksFirst(c, { carrier: m.character })) && <p className="muted small">{c.view?.own ? "A player's share for someone else would wait until they accept. You're the DM, so it goes straight away." : 'Other players are asked first. Their share stays with the party until they accept.'}</p>}</div>}
      {MODES.length > 0 && <p><button className="good" disabled={!ready || t.busy} onClick={go}>{MODES.find(([id]) => id === mode)?.[1]}</button> {done && <span className="good small" role="status">{done}</span>}</p>}
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </SidePanel>
  )
}

function Bases({ campaign: c }: { campaign: Campaign }) {
  const s = stashOf(c), able = may(c, 'storage'), [name, setName] = useState(''), [renaming, setRenaming] = useState<{ id: string; name: string }>(), t = useTask()
  const remove = async (id: string, called: string) => {
    if (await ask({ title: `Remove ${called}?`, yes: 'Remove base', danger: true, body: <p>What's there stays in the party inventory, with nobody.</p> })) void t.run(() => deleteBase(c.id, id))
  }
  return (
    <section className="card"><h2>Bases</h2>
      <p className="muted small">Things kept at a base weigh on nobody. Mark one out of reach while the party is away, and only {c.is_dm ? 'you' : c.dm} can move what's there.</p>
      {s.bases.length === 0 && <p className="muted">No bases yet.</p>}
      {s.bases.map((b) => (
        <div key={b.id} className="setting-row">{renaming?.id === b.id ? <form className="row wrap" onSubmit={(e) => { e.preventDefault(); void t.run(() => saveBase(c.id, b.id, renaming.name.trim(), b.reachable)).then((ok) => { if (ok) setRenaming(undefined) }) }}>
          <input autoFocus aria-label="Base name" maxLength={60} value={renaming.name} onChange={(e) => setRenaming({ id: b.id, name: e.target.value })} /><button disabled={t.busy || !renaming.name.trim()}>Save</button><button type="button" onClick={() => setRenaming(undefined)}>Cancel</button></form> : <strong>{b.name}</strong>}{able ? renaming?.id !== b.id && <span className="row wrap base-acts">
          <button disabled={t.busy} aria-pressed={b.reachable} className={b.reachable ? 'on' : ''} onClick={() => void t.run(() => saveBase(c.id, b.id, b.name, !b.reachable))}>{b.reachable ? 'Within reach' : 'Out of reach'}</button>
          <button disabled={t.busy} onClick={() => setRenaming({ id: b.id, name: b.name })}>Rename</button>
          <button className="danger" disabled={t.busy} onClick={() => void remove(b.id, b.name)}>Remove</button></span>
          : <span className="muted">{b.reachable ? 'Within reach' : 'Out of reach'}</span>}</div>
      ))}
      {able && <form className="row wrap" onSubmit={(e) => { e.preventDefault(); void t.run(() => saveBase(c.id, null, name.trim(), true)).then((ok) => { if (ok) setName('') }) }}>
        <input className="grow" aria-label="New base" placeholder="A base, such as Bell's Keep" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} /><button disabled={t.busy || !name.trim()}>Add a base</button></form>}
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </section>
  )
}
