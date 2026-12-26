import { useState } from 'react'
import { coinOf, costCp, CURRENCIES, setCurrencies, walletCp } from '../engine/coins'
import { itemOf } from '../engine/compute'
import { ITEM_CATS } from '../engine/items'
import { evenCoins, PARTY, rewardParts, shareOf, type Share } from '../engine/rewards'
import type { InventoryEntry, Quest, QuestRewards, Registry, RewardItem } from '../engine/types'
import type { Campaign } from '../online/campaigns'
import { giveRewards, type RewardGive } from '../online/party'
import { questsUnsent } from '../online/quests'
import type { Place } from '../online/stash'
import { uid } from '../state'
import { Cp } from './Coin'
import { ItemDetails, RARITIES } from './EquipmentTab'
import { realName } from './Identify'
import { AddItemsPanel } from './PartyInventory'
import { CoinInputs, CoinList, mustFit, nameOf, PlaceSelect, SidePanel, startPlace, thing, useCampaignView } from './PartyStash'
import { useTask } from './useTask'

/** What some of an item is worth, by its listed price. */
function priceOf(reg: Registry, e: InventoryEntry) {
  const it = itemOf(reg, e), cp = costCp(it?.cost)
  return cp === undefined ? undefined : Math.round((cp * e.qty) / (it?.bundle || 1))
}
const kindText = (p: NonNullable<RewardItem['pick']>) => { const t = [p.rarity, p.type?.toLowerCase() ?? 'item'].filter(Boolean).join(' '); return `${/^[aeiou]/.test(t) ? 'An' : 'A'} ${t}${p.text ? ` (${p.text})` : ''}` }

/** What a party quest pays, who gets which part of it, and handing it all out. */
export function QuestRewardsBox({ campaign: c, quest: q, edit, give, set }: { campaign: Campaign; quest: Quest; edit: boolean; give: boolean; set: (r: QuestRewards | undefined) => void }) {
  const { reg, st } = useCampaignView(c), r = q.rewards, can = (edit || give) && !r?.given, t = useTask()
  const [panel, setPanel] = useState<'add' | 'kind' | { pick: string } | { look: InventoryEntry } | null>(null), [to, setTo] = useState<Place>(() => startPlace(c))
  if (!r) return can ? <p><button onClick={() => set({})}>+ Rewards</button></p> : null
  setCurrencies(st.currencyDefs, st.currencyLook)
  const items = r.items ?? [], put = (p: Partial<QuestRewards>) => set({ ...r, ...p }), change = (id: string, p: Partial<RewardItem>) => put({ items: items.map((i) => (i.id === id ? { ...i, ...p } : i)) })
  const listed = (i: RewardItem) => i.item && priceOf(reg, i.item), worth = (id: string) => { const i = items.find((x) => x.id === id)!; return listed(i) ?? i.value ?? 0 }
  const name = (i: RewardItem) => (i.item ? `${i.item.qty > 1 ? `${i.item.qty} × ` : ''}${nameOf(reg, i.item)}` : kindText(i.pick ?? {}))
  const people = c.members.map((m) => m.character), shares = rewardParts(q, people, worth), who = (id: string) => c.members.find((m) => m.character === id)?.name ?? 'Party'
  const gold = coinOf('gp') ?? CURRENCIES[0], unpicked = items.filter((i) => !i.item), any = items.length > 0 || walletCp(r.coins ?? {}) > 0
  const has = (s: (typeof shares)[number]) => s.items.length > 0 || Object.values(s.coins).some(Boolean), party = shares.at(-1)!, coins = CURRENCIES.filter((k) => r.coins?.[k.id])
  const setCoins = (s: Share, k: string, n: number) => put({ split: Object.fromEntries(shares.filter((x) => x.id !== PARTY).map((x) => [x.id, x.id === s.id ? { ...x.coins, [k]: Math.min(n, (s.coins[k] ?? 0) + (party.coins[k] ?? 0)) } : x.coins] as const).map(([id, x]) => [id, Object.fromEntries(Object.entries(x).filter(([, v]) => v > 0))] as const).filter(([, x]) => Object.keys(x).length)) })
  const handOut = () => void t.run(async () => {
    const at = c.board?.quests.find((x) => x.data.id === q.id), entries = (ids: string[]) => items.filter((i) => ids.includes(i.id)).map((i) => ({ items: [i.item!], ...thing(reg, [i.item!]) }))
    if (has(party)) mustFit(c, to, { items: party.items.flatMap((id) => items.find((i) => i.id === id)?.item ?? []), coins: party.coins })
    const gives = shares.filter(has).map((s): RewardGive => ({ ...(s.id !== PARTY && { character: s.id }), ...(Object.values(s.coins).some(Boolean) && { coins: s.coins }), ...(s.items.length && { items: entries(s.items) }) }))
    if (!at || !await giveRewards(c.id, q.id, at.version, gives, to)) throw new Error('Someone else has just changed this quest. Check it and try again.')
  })
  return (
    <div className="q-rewards">
      <span className="field-label mt">Rewards {r.given && <b className="good">· handed out</b>}</span>
      {can ? <CoinInputs value={r.coins ?? {}} onChange={(coins) => put({ coins })} /> : walletCp(r.coins ?? {}) > 0 && <p><CoinList coins={r.coins!} /></p>}
      {items.length > 0 && <ul className="q-reward-items">{items.map((i) => (
        <li key={i.id}>
          {i.item ? <button className="linkish" onClick={() => setPanel({ look: i.item! })}>{name(i)}</button> : <b>{name(i)}</b>}{i.item && realName(c, i.item) && <small className="tag" title="Only you see this">{realName(c, i.item)}</small>}
          {i.item && i.pick && <small className="muted">{kindText(i.pick)}</small>}
          <span className="spacer" />
          {listed(i) !== undefined ? <Cp cp={listed(i)!} /> : can ? <label className={i.value === undefined ? 'warn-text' : ''}>Worth <input type="number" min={0} step="any" aria-label={`What ${name(i)} is worth, in ${gold.name}`} value={i.value === undefined ? '' : i.value / gold.cp} onChange={(e) => change(i.id, { value: e.target.value === '' ? undefined : Math.max(0, Math.round(+e.target.value * gold.cp) || 0) })} /> {gold.short}</label>
            : i.value !== undefined ? <Cp cp={i.value} /> : <small className="muted">No price</small>}
          {can && <select aria-label={`Who gets ${name(i)}`} value={i.to && c.members.some((m) => m.character === i.to) ? i.to : ''} onChange={(e) => change(i.id, { to: e.target.value || undefined })}>{c.members.map((m) => <option key={m.character} value={m.character}>{m.name}</option>)}<option value="">Party</option></select>}
          {can && i.pick && <button onClick={() => setPanel({ pick: i.id })}>{i.item ? 'Change' : 'Pick the item'}</button>}
          {can && <button className="linkish" aria-label={`Remove ${name(i)}`} onClick={() => put({ items: items.filter((x) => x.id !== i.id) })}>✕</button>}
        </li>))}</ul>}
      {can && <div className="row wrap"><button onClick={() => setPanel('add')}>+ Item</button><button onClick={() => setPanel('kind')}>+ Kind of item</button>{!any && <button onClick={() => set(undefined)}>No rewards</button>}</div>}
      {can && walletCp(r.coins ?? {}) > 0 && <div className="row"><button onClick={() => put({ split: evenCoins(q, people, worth) })}>Even out the coins</button></div>}
      {any && (!r.given || r.split) && <div className="q-parts">{shares.filter((s) => can || has(s)).map((s) => (
        <section key={s.id} aria-label={who(s.id)}>
          <header><b>{who(s.id)}</b><Cp cp={s.worth} /></header>
          {can && s.id !== PARTY ? coins.length > 0 && <div className="q-part-coins">{coins.map((k) => <label key={k.id} title={k.name}>
            <input type="number" min={0} max={(s.coins[k.id] ?? 0) + (party.coins[k.id] ?? 0)} placeholder="0" aria-label={`${k.name} for ${who(s.id)}`} value={s.coins[k.id] || ''} onChange={(e) => setCoins(s, k.id, Math.max(0, Math.floor(+e.target.value || 0)))} /><i className="coin-dot" style={{ background: k.color }} />{k.short}</label>)}</div>
            : Object.values(s.coins).some(Boolean) && <CoinList coins={s.coins} />}
          {s.items.length > 0 && <ul>{s.items.map((id) => <li key={id}>{name(items.find((i) => i.id === id)!)}</li>)}</ul>}
          {can && <label className="q-part-n"><input type="number" min={0} max={99} step="any" aria-label={`${who(s.id)}'s number of shares`} value={shareOf(q, s.id)} onChange={(e) => put({ shares: { ...r.shares, [s.id]: Math.min(99, Math.max(0, +e.target.value || 0)) } })} />{shareOf(q, s.id) === 1 ? 'share' : 'shares'}</label>}
        </section>))}</div>}
      {give && !r.given && any && q.status === 'done' && <div className="party-act">
        {has(party) && <label className="stored-in">The party's part goes to<PlaceSelect campaign={c} value={to} onChange={setTo} load={{ coins: party.coins }} /></label>}
        {unpicked.length > 0 && <p className="warn-text small">Pick {unpicked.map((i) => kindText(i.pick ?? {}).toLowerCase()).join(' and ')} first.</p>}
        <button className="primary" disabled={t.busy || unpicked.length > 0 || questsUnsent(c.id)} onClick={handOut}>Hand out rewards</button>
        {t.error && <p className="err small" role="alert">{t.error}</p>}
      </div>}
      {panel === 'add' && <Adding q={q} campaign={c} set={set} onClose={() => setPanel(null)} />}
      {panel === 'kind' && <Kind onClose={() => setPanel(null)} onAdd={(pick) => { put({ items: [...items, { id: uid(), pick }] }); setPanel(null) }} />}
      {panel && typeof panel === 'object' && 'pick' in panel && <Pick campaign={c} item={items.find((i) => i.id === panel.pick)} onClose={() => setPanel(null)} onPick={(item) => { change(panel.pick, { item }); setPanel(null) }} />}
      {panel && typeof panel === 'object' && 'look' in panel && <SidePanel title={nameOf(reg, panel.look)} onClose={() => setPanel(null)}>{panel.look.notes && <p>{panel.look.notes}</p>}{itemOf(reg, panel.look) && <ItemDetails item={itemOf(reg, panel.look)!} />}</SidePanel>}
    </div>
  )
}

function Adding({ q, campaign, set, onClose }: { q: Quest; campaign: Campaign; set: (r: QuestRewards) => void; onClose: () => void }) {
  // a pack is added one thing at a time, sooner than the page is drawn again
  const [had] = useState(() => ({ r: q.rewards ?? {} }))
  return <AddItemsPanel campaign={campaign} title="Add to the rewards" catalog custom onClose={onClose} onAdd={async (item) => { had.r = { ...had.r, items: [...had.r.items ?? [], { id: uid(), item }] }; set(had.r) }} />
}
function Pick({ campaign, item, onPick, onClose }: { campaign: Campaign; item?: RewardItem; onPick: (e: InventoryEntry) => void; onClose: () => void }) {
  if (!item) return null
  return <AddItemsPanel campaign={campaign} title={`Pick ${kindText(item.pick ?? {}).toLowerCase()}`} catalog custom say="Pick" start={item.pick} onClose={onClose} onAdd={async (e) => onPick(e)} />
}
function Kind({ onAdd, onClose }: { onAdd: (p: NonNullable<RewardItem['pick']>) => void; onClose: () => void }) {
  const [p, setP] = useState<NonNullable<RewardItem['pick']>>({ rarity: 'uncommon' }), put = (x: typeof p) => setP(JSON.parse(JSON.stringify({ ...p, ...x })))
  return (
    <SidePanel title="A kind of item" onClose={onClose}>
      <form className="sinv-edit" onSubmit={(e) => { e.preventDefault(); onAdd({ ...p, ...(p.text !== undefined && { text: p.text.trim() || undefined }) }) }}>
        <label>Rarity<select value={p.rarity ?? ''} onChange={(e) => put({ rarity: e.target.value || undefined })}><option value="">Any</option>{RARITIES.map((x) => <option key={x} value={x}>{x[0].toUpperCase() + x.slice(1)}</option>)}</select></label>
        <label>Type<select value={p.type ?? ''} onChange={(e) => put({ type: e.target.value || undefined })}><option value="">Any</option>{ITEM_CATS.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="wide">Words to look for<input maxLength={60} value={p.text ?? ''} onChange={(e) => put({ text: e.target.value || undefined })} /></label>
        <div className="wide row"><button className="good">Add</button></div>
      </form>
    </SidePanel>
  )
}
