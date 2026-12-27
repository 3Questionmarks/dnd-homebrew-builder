import { useState } from 'react'
import { itemOf } from '../engine/compute'
import { clash, containersFor, destroyBoth, store, withInside } from '../engine/moveItems'
import { splitStack } from '../engine/odd'
import type { InventoryEntry, Registry } from '../engine/types'
import type { PartyGift } from '../online/campaigns'
import { outOnOffer } from '../online/gifts'
import { giveItem, offerGift, withdrawGift } from '../online/party'
import { may, type Place } from '../online/stash'
import { useOwnCampaigns } from '../online/view'
import { uid } from '../state'
import { useAccess } from './access'
import { ask } from './Ask'
import type { TabProps } from './common'
import { GiftText } from './Gifts'
import { TintDot } from './Tint'
import { CoinInputs, evenAway, PlaceSelect, Qty, roomAt, thing } from './PartyStash'
import { useTask } from './useTask'

/** The campaign of the sheet on screen, when it's the player's own. */
function useParty(reg: Registry) {
  const { campaigns } = useOwnCampaigns(), someoneElses = useAccess()
  const c = someoneElses ? undefined : campaigns.find((x) => x.id === reg.party?.campaign), me = reg.party?.character
  return c && me ? { c, me, others: c.gifts ? c.members.filter((m) => m.character !== me) : [], offered: (c.gifts ?? []).filter((g) => g.from === me) } : null
}

/** Made up, or going to be. */
const made = (x: InventoryEntry) => !!(x.custom ?? x.project?.makes?.custom)
/** In an item's panel: put it in a container, hand it to the party, or give it to another player. */
export function MoveItem({ char, reg, update, comp, e, onGone }: Pick<TabProps, 'char' | 'reg' | 'update' | 'comp'> & { e: InventoryEntry; /** all of it has left the inventory */ onGone: () => void }) {
  const p = useParty(reg), t = useTask(), [want, setWant] = useState<number>()
  const [to, setTo] = useState<Place>({ carrier: reg.party?.character })
  const items = withInside(char.inventory, e), whole = items.length > 1, boxes = containersFor(char.inventory, e, reg)
  const qty = whole ? e.qty : Math.min(want ?? e.qty, e.qty), part = qty < e.qty ? qty : null
  const toParty = !!p && (items.every(made) || may(p.c, 'items_add')) && (!items.some(made) || may(p.c, 'custom_add'))
  const load = { items: [{ ...items[0], qty }, ...items.slice(1)] }
  if (!p && !boxes.length) return null
  const put = async (box: string | undefined) => {
    const place = () => { update((c) => ({ ...c, inventory: store(c.inventory, e.uid, qty, box, reg, uid()) })); setWant(undefined) }
    const into = clash(char.inventory, e, box, reg), to = char.inventory.find((x) => x.uid === box), it = itemOf(reg, e), nameOf = (x?: InventoryEntry) => (x && itemOf(reg, x)?.name) ?? 'it'
    if (into) {
      const what = items.find((x) => itemOf(reg, x)?.extradimensional)!
      if (await ask({ title: `${nameOf(what)} inside ${nameOf(into)}?`, yes: 'Destroy both', danger: true, also: { label: 'Put it in anyway', run: place },
        body: <p>Putting one extradimensional space inside another instantly destroys both items and opens a gate to the Astral Plane. Any creature within 10 feet of the gate is sucked through it. Everything in both is lost.</p> })) {
        update((c) => { const x = c.inventory.find((y) => y.uid === e.uid), at = c.inventory.find((y) => y.uid === into.uid); return x && at ? { ...c, inventory: destroyBoth(c.inventory, x, at) } : c })
        onGone()
      }
    } else if (to && it?.food && itemOf(reg, to)?.devours) {
      if (await ask({ title: `Devour ${it.name}?`, yes: 'Devoured', danger: true, also: { label: 'Put it in anyway', run: place }, body: <p>Animal or vegetable matter placed wholly in the bag is devoured and lost forever.</p> })) {
        update((c) => ({ ...c, inventory: c.inventory.flatMap((x) => (x.uid !== e.uid ? [x] : x.qty > qty ? [splitStack(x, qty)[1]] : [])) }))
        if (part === null) onGone()
      }
    } else place()
  }
  const send = (fn: () => Promise<void>) => void t.run(fn).then((ok) => { if (ok) setWant(undefined) })
  return (
    <section className="move-item">
      <h4>Move or give</h4>
      {whole ? <p className="muted small">What's inside goes with it.</p> : e.qty > 1 && <div className="move-line"><span>How many</span><Qty value={qty} max={e.qty} onChange={setWant} /></div>}
      {boxes.length > 0 && <div className="move-line"><span>Keep it</span><div className="move-to">
        <button className={`role-chip ${e.in ? '' : 'on'}`} aria-pressed={!e.in} disabled={!e.in} onClick={() => void put(undefined)}>On you</button>
        {boxes.map((b) => { const it = itemOf(reg, b), here = e.in === b.uid, holds = it?.capacity !== undefined ? `Holds ${comp.units.weight(it.capacity)}` : it?.holds ? `Holds ${it.holds.count ?? ''} ${it.holds.label}` : ''
          return <button key={b.uid} className={`role-chip ${here ? 'on' : ''}`} aria-pressed={here} disabled={here} title={[holds, !b.equipped && 'Not equipped'].filter(Boolean).join(' · ') || undefined} onClick={() => void put(b.uid)}>{b.tint && <TintDot color={b.tint} />}In {it?.name}</button> })}
      </div></div>}
      {p && toParty && <div className="move-line"><span>Party</span><div className="move-to">
        <button className="role-chip" disabled={t.busy || roomAt(p.c, to, load).full} onClick={() => send(async () => { await giveItem(p.me, e.uid, part, to, thing(reg, items)); if (part === null) onGone() })}>Party inventory</button>
        <PlaceSelect campaign={p.c} value={to} onChange={setTo} load={load} /></div></div>}
      {p && p.others.length > 0 && <div className="move-line"><span>Give to</span><div className="move-to">
        {p.others.map((m) => <button key={m.character} className="role-chip" disabled={t.busy} title={m.mine ? 'Another of your characters' : `Played by ${m.player}`} onClick={() => void evenAway(p.c, m.character).then((ok) => { if (ok) send(() => offerGift(p.me, m.character, { uid: e.uid, qty: part }, thing(reg, items))) })}>{m.name}</button>)}</div></div>}
      {p && <Offers list={p.offered.filter((g) => g.items?.[0].uid === e.uid)} nameOf={(id) => p.c.members.find((m) => m.character === id)?.name ?? 'someone'} />}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </section>
  )
}

/** What's been offered and not answered yet. */
function Offers({ list, nameOf }: { list: PartyGift[]; nameOf: (character: string) => string }) {
  const t = useTask()
  return <>
    {list.map((g) => <p key={g.id} className="small offer">Offered <GiftText gift={g} name={g.name} /> to {nameOf(g.to)}. You keep it until they accept. <button disabled={t.busy} onClick={() => void t.run(() => withdrawGift(g.id))}>Take back</button></p>)}
    {t.error && <p className="err small" role="alert">{t.error}</p>}
  </>
}

/** Under a quantity or a coin count, while some of it is offered to someone. */
export function Offered({ item, coin, reg }: { /** its uid */ item?: string; coin?: string; reg: Registry }) {
  const p = useParty(reg), all = p && outOnOffer(p.c.gifts, p.me), o = item ? all?.items[item] : coin ? all?.coins[coin] : undefined
  if (!p || !o) return null
  return <small className="on-offer" title={`Offered to ${o.to.map((id) => p.c.members.find((m) => m.character === id)?.name ?? 'someone').join(', ')}`}>{o.qty.toLocaleString()} offered</small>
}

/** Beside an item's name in the inventory, while it's offered to someone. */
export function OfferedTag({ uid: u, reg }: { uid: string; reg: Registry }) {
  const p = useParty(reg), o = p && outOnOffer(p.c.gifts, p.me).items[u]
  return o ? <small className="tag">offered to {o.to.map((id) => p.c.members.find((m) => m.character === id)?.name ?? 'someone').join(', ')}</small> : null
}

/** On your own sheet: give some of your coins to another player. */
export function GiveCoins({ coins, reg }: { coins: Record<string, number>; reg: Registry }) {
  const p = useParty(reg), t = useTask(), [give, setGive] = useState<Record<string, number>>({})
  if (!p?.others.length) return null
  const any = Object.keys(give).length > 0
  return (
    <details className="feat-custom give-party" open={p.offered.some((g) => g.coins && !g.carry && !g.party) || undefined}><summary>Give to another player</summary>
      <div className="party-act"><CoinInputs value={give} onChange={setGive} max={coins} />
        <div className="move-line"><span>Give to</span><div className="move-to">{p.others.map((m) => <button key={m.character} className="role-chip" disabled={t.busy || !any} title={`Played by ${m.player}`}
          onClick={() => void evenAway(p.c, m.character).then((yes) => { if (yes) void t.run(() => offerGift(p.me, m.character, { coins: give }, { name: 'Coins', stack: false })).then((ok) => { if (ok) setGive({}) }) })}>{m.name}</button>)}</div></div>
        <Offers list={p.offered.filter((g) => g.coins && !g.carry && !g.party)} nameOf={(id) => p.c.members.find((m) => m.character === id)?.name ?? 'someone'} />
        {t.error && <p className="err small" role="alert">{t.error}</p>}</div>
    </details>
  )
}
