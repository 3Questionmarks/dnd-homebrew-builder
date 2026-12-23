import { useState } from 'react'
import { itemOf } from '../engine/compute'
import { COINS, type GiftFrom, type GiftPrefs } from '../engine/giftPrefs'
import type { Gift } from '../engine/gifts'
import { ITEM_CATS } from '../engine/items'
import { useCampaigns, type Campaign, type Member } from '../online/campaigns'
import { dismissTaken, toAnswer, useTaken } from '../online/gifts'
import { acceptGift, declineGift, setGiftFrom } from '../online/party'
import { tell } from './Ask'
import { ItemDetails } from './EquipmentTab'
import { CoinList, nameOf, SidePanel } from './PartyStash'
import { useTask } from './useTask'

export function GiftText({ gift: g, name }: { gift: Gift; name: string }) {
  if (g.coins) return <CoinList coins={g.coins} />
  const n = g.items![0].qty, inside = g.items!.length - 1
  return <><b>{n > 1 && `${n} × `}{name}</b>{inside > 0 && ` with ${inside} thing${inside > 1 ? 's' : ''} inside`}</>
}

/** What other players want to give you, on every page, and what your settings have just taken. */
export function GiftPrompts() {
  const { campaigns } = useCampaigns(), taken = useTaken(), waiting = toAnswer(campaigns)
  return <>
    {waiting.map((w) => <Prompt key={w.gift.id} w={w} />)}
    {taken.map(({ gift, by, to }) => <button key={gift.id} className="gift-taken" onClick={() => dismissTaken(gift.id)}><b>{by}</b> gave {to} <GiftText gift={gift} name={gift.name} />{gift.carry ? ' to carry for the party' : gift.party && ' from the party gold'}</button>)}
  </>
}

function Prompt({ w: { gift: g, by, to, why, reg } }: { w: ReturnType<typeof toAnswer>[number] }) {
  const t = useTask(), [look, setLook] = useState(false)
  return (
    <div className="gift-ask" role="alert">
      {g.carry ? <p><b>{by}</b> asks {to} to carry <GiftText gift={g} name={g.name} /> for the party</p> : <p><b>{by}</b> wants to give {to} <GiftText gift={g} name={g.name} />{g.party && ' from the party gold'}</p>}
      {why.map((x) => <p key={x} className="muted small">{x}</p>)}
      <div className="row"><button className="on" disabled={t.busy} onClick={() => void t.run(async () => { if (!await acceptGift(g.id)) void tell(`${g.name} wasn't moved`, <p>{by} took the offer back, or {g.party ? "the party doesn't have that much any more" : g.carry ? 'someone has used or moved it' : 'no longer has it as it was offered'}.</p>) })}>Accept</button>
        <button disabled={t.busy} onClick={() => void t.run(() => declineGift(g.id))}>Decline</button>
        {g.items && <button disabled={t.busy} onClick={() => setLook(true)}>Look at it</button>}</div>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      {look && g.items && <SidePanel title={g.name} onClose={() => setLook(false)}>
        <p className="muted small">Offered by {by}.</p>
        {g.items.map((e, i) => { const it = itemOf(reg, e); return <div key={e.uid}>{i > 0 && <h4>Inside: {nameOf(reg, e)}{e.qty > 1 && ` × ${e.qty}`}</h4>}{e.notes && <p>{e.notes}</p>}{it && <ItemDetails item={it} />}</div> })}
      </SidePanel>}
    </div>
  )
}

const ASK: ['askCustom' | 'askChanged' | 'askLoad', string, string][] = [
  ['askCustom', 'Custom items', "Items a player made up on their sheet. Homebrew the DM has approved doesn't count."],
  ['askChanged', 'Items with changed values', 'Items whose name, weight, damage or anything else was changed under Customize.'],
  ['askLoad', 'Anything that makes your encumbrance level worse', 'Such as from Light load to Normal load, or from Heavy load to Encumbered.'],
]
/** Settings: what to take from other players without being asked. */
export function GiftSettings({ value: v, onChange }: { value: GiftPrefs; onChange: (v: GiftPrefs) => void }) {
  const kinds = [COINS, ...ITEM_CATS]
  return (
    <section className="card">
      <h2>Items and coins from other players</h2>
      <div className="setting-row">
        <div><strong>When a player gives you something</strong><div className="muted small">You can choose differently for each player on the campaign's Party page.</div></div>
        <div className="seg">{([['ask', 'Ask me'], ['auto', 'Accept it']] as const).map(([id, name]) => <button key={id} className={v.mode === id ? 'on' : ''} aria-pressed={v.mode === id} onClick={() => onChange({ ...v, mode: id })}>{name}</button>)}</div>
      </div>
      <div className="setting-row gift-kinds">
        <div><strong>Always accept</strong><div className="muted small">{v.mode === 'auto' ? 'Everything is accepted already, apart from what you ask about below. Coins picked here are accepted even then.' : 'These are accepted without asking. The rules below still ask first, except for coins, which are then accepted from anyone.'}</div></div>
        <div className="filter-chips">{kinds.map((k) => { const on = v.acceptKinds.includes(k); return <button key={k} className={`chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => onChange({ ...v, acceptKinds: on ? v.acceptKinds.filter((x) => x !== k) : [...v.acceptKinds, k] })}>{k}</button> })}</div>
      </div>
      <h3>Always ask me about</h3>
      {ASK.map(([id, name, what]) => (
        <div key={id} className="setting-row"><div><strong>{name}</strong><div className="muted small">{what}</div></div>
          <button className={`switch ${v[id] ? 'on' : ''}`} aria-pressed={v[id]} aria-label={name} onClick={() => onChange({ ...v, [id]: !v[id] })}><span /></button></div>
      ))}
    </section>
  )
}

const FROM: [GiftFrom | '', string][] = [['', 'My usual settings'], ['auto', 'Accept'], ['ask', 'Ask me']]
/** On the campaign's page: how one of your characters takes gifts from each other player. */
export function GiftsFrom({ campaign: c, m }: { campaign: Campaign; m: Member }) {
  const t = useTask(), from = m.gift_from ?? {}
  const others = [...new Map(c.members.filter((x) => !x.mine).map((x) => [x.folder, x.player])).entries()]
  if (!c.gifts || !others.length) return null
  const pick = (id: string, how: GiftFrom | '') => { const next = { ...from }; if (how) next[id] = how; else delete next[id]; void t.run(() => setGiftFrom(m.character, next)) }
  return (
    <section className="card">
      <h2>Gifts to {m.name}</h2>
      <p className="muted small">Your usual settings are under Settings, in "Items and coins from other players". What you always ask about there still asks, and coins you always accept are still accepted.</p>
      {others.map(([id, player]) => (
        <div key={id} className="setting-row"><span><strong>{player}</strong> <span className="muted">{c.members.filter((x) => x.folder === id).map((x) => x.name).join(', ')}</span></span>
          <div className="seg">{FROM.map(([how, name]) => <button key={how} disabled={t.busy} aria-pressed={(from[id] ?? '') === how} className={(from[id] ?? '') === how ? 'on' : ''} onClick={() => pick(id, how)}>{name}</button>)}</div></div>
      ))}
      {t.error && <p className="err" role="alert">{t.error}</p>}
    </section>
  )
}
