import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { itemOf } from '../engine/compute'
import { loadChange } from '../engine/gifts'
import { withInside } from '../engine/moveItems'
import { settingsOf, viewFor } from '../engine/settings'
import type { Character, InventoryEntry } from '../engine/types'
import { registryFor, useCampaigns, type Campaign, type PartyGift } from '../online/campaigns'
import { outOnOffer, useToAnswer, type Waiting } from '../online/gifts'
import { acceptGift, declineGift, offerGift, withdrawGift } from '../online/party'
import { useStored } from '../state'
import { tell } from './Ask'
import { ItemDetails, rarityClass } from './EquipmentTab'
import { GiftText } from './Gifts'
import { Icon } from './Icon'
import { Link } from './Link'
import { NoticeCard } from './Notices'
import { CoinInputs, evenAway, nameOf, Qty, SidePanel, thing } from './PartyStash'
import { useTask } from './useTask'

// Everything about gifts between players in one panel, opened from the notice or from the party bar on a sheet.

type Tab = 'in' | 'give' | 'out'
let menu: { tab: Tab; /** online id of the character to give from */ character?: string } | null = null
/** Gifts whose notice the player has closed. A new one brings it back. */
let closed: ReadonlySet<string> = new Set()
const subs = new Set<() => void>(), on = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }, tellAll = () => subs.forEach((f) => f())
export function openGifts(tab: Tab, character?: string) { menu = { tab, character }; tellAll() }
const closeGifts = () => { menu = null; tellAll() }
const useMenu = () => useSyncExternalStore(on, () => menu)

const things = (n: number) => `${n} thing${n === 1 ? '' : 's'}`
const list = (names: string[]) => { const u = [...new Set(names)]; return u.length > 2 ? `${u.length} players` : u.join(' and ') }

/** One notice for everything waiting for the player's answer. */
export function GiftNotice() {
  const waiting = useToAnswer(), open = useMenu(), hidden = useSyncExternalStore(on, () => closed)
  if (open || !waiting.some((w) => !hidden.has(w.gift.id))) return null
  const [first] = waiting, n = waiting.length, to = list(waiting.map((w) => w.to))
  return (
    <NoticeCard kind="gift" head={waiting.every((w) => w.gift.quest) ? 'Quest rewards' : 'Gifts'} count={n} onOpen={() => openGifts('in')} onClose={() => { closed = new Set([...closed, ...waiting.map((w) => w.gift.id)]); tellAll() }}>
      {n > 1 ? <span><b>{list(waiting.map((w) => w.by))}</b>: {things(n)} for {to}</span> : <span><b>{first.by}</b>: <GiftText gift={first.gift} name={first.gift.name} /> for {to}{first.gift.carry && ' to carry'}</span>}
    </NoticeCard>
  )
}

/** Opens the menu from a sheet, and says how many are waiting. */
export function GiftsButton({ campaign: c, character }: { campaign: Campaign; character?: string }) {
  const n = useToAnswer().length
  if (!c.gifts || !character) return null
  return <button className="gifts-button" onClick={() => openGifts(n ? 'in' : 'give', character)}><Icon name="gift" /> Gifts{n > 0 && <b className="notice-count">{n}</b>}</button>
}

export function GiftMenu() {
  const m = useMenu()
  return m && <Menu key={`${m.tab}${m.character}`} start={m} />
}

function Menu({ start }: { start: NonNullable<typeof menu> }) {
  const [tab, setTab] = useState(start.tab), waiting = useToAnswer(), { campaigns } = useCampaigns()
  const out = campaigns.flatMap((c) => (c.gifts ?? []).filter((g) => c.members.some((x) => x.mine && x.character === g.from)).map((gift) => ({ c, gift })))
  // pressing a button that then goes takes the focus out of the panel, so this listens everywhere
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open], .ask-back')) closeGifts() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  const TABS: [Tab, string, number][] = [['in', 'For you', waiting.length], ['give', 'Give', 0], ['out', 'Offered', out.length]]
  return (
    <SidePanel title={<><Icon name="gift" /> Gifts</>} onClose={closeGifts}>
      <div className="seg gift-tabs">{TABS.map(([id, name, n]) => <button key={id} className={tab === id ? 'on' : ''} aria-pressed={tab === id} onClick={() => setTab(id)}>{name}{n > 0 && ` (${n})`}</button>)}</div>
      {tab === 'in' ? <Incoming list={waiting} /> : tab === 'give' ? <Give start={start.character} done={() => setTab('out')} /> : <Outgoing list={out} />}
      <p className="small gift-foot"><Link to={['settings']} onGo={closeGifts}>What to accept without asking</Link></p>
    </SidePanel>
  )
}

function by<T>(all: T[], key: (x: T) => string) {
  const m = new Map<string, T[]>()
  for (const x of all) m.set(key(x), [...(m.get(key(x)) ?? []), x])
  return [...m.entries()]
}
const extra = (g: PartyGift) => (g.carry ? 'To carry for the party' : g.party ? 'From the party gold' : '')

// ---------- for you ----------

function Incoming({ list: all }: { list: Waiting[] }) {
  if (!all.length) return <p className="muted">Nothing waiting for an answer.</p>
  const several = new Set(all.map((w) => w.gift.to)).size > 1
  return <>{by(all, (w) => `${w.gift.to} ${w.gift.from ?? w.by}`).map(([k, ws]) => <From key={k} list={ws} several={several} />)}</>
}

/** Everything from one giver to one character. */
function From({ list: ws, several }: { list: Waiting[]; several: boolean }) {
  const t = useTask(), [w] = ws, worse = ws.length > 1 ? loadChange(ws.map((x) => x.gift), w.char, w.reg) : null
  const take = (some: Waiting[]) => void t.run(async () => {
    const gone: string[] = []
    for (const x of some) if (!await acceptGift(x.gift.id)) gone.push(x.gift.name)
    if (gone.length) void tell(gone.length === 1 ? `${gone[0]} wasn't moved` : `${things(gone.length)} weren't moved`, <p>{gone.length > 1 && `${gone.join(', ')}: `}{w.by} took the offer back, or no longer has it as it was offered.</p>)
  })
  const refuse = (some: Waiting[]) => void t.run(async () => { for (const x of some) await declineGift(x.gift.id) })
  return (
    <section className="gift-group">
      <header><h4>{w.by}{several && <span className="muted"> to {w.to}</span>}</h4>
        {ws.length > 1 && <div className="row"><button className="on" disabled={t.busy} onClick={() => take(ws)}>Accept all</button><button disabled={t.busy} onClick={() => refuse(ws)}>Decline all</button></div>}</header>
      {worse && <p className="warn-text small">All of it would take {several ? w.to : 'you'} from {worse.now} to {worse.then}.</p>}
      <ul>{ws.map((x) => <Row key={x.gift.id} gift={x.gift} reg={x.reg} notes={[extra(x.gift), ...x.why]}>
        <button className="on" disabled={t.busy} onClick={() => take([x])}>Accept</button><button disabled={t.busy} onClick={() => refuse([x])}>Decline</button></Row>)}</ul>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </section>
  )
}

/** One gift. Items open to show what they are. */
function Row({ gift: g, reg, notes, children }: { gift: PartyGift; reg: Waiting['reg']; notes: string[]; children: ReactNode }) {
  const [open, setOpen] = useState(false), it = g.items && itemOf(reg, g.items[0])
  const what = <><GiftText gift={g} name={g.name} />{it?.rarity && <small className={`rar ${rarityClass(it.rarity)}`}> {it.rarity}</small>}</>
  return (
    <li className="gift-row"><div className="gift-line">
      {g.items ? <button className="linkish gift-what" aria-expanded={open} onClick={() => setOpen(!open)}><span className="caret">{open ? '▾' : '▸'}</span> {what}</button> : <span className="gift-what">{what}</span>}
      <span className="row">{children}</span></div>
      {notes.filter(Boolean).map((n) => <p key={n} className="muted small">{n}</p>)}
      {open && g.items!.map((e, i) => { const x = itemOf(reg, e); return <div key={e.uid} className="gift-look">{i > 0 && <h4>Inside: {nameOf(reg, e)}{e.qty > 1 && ` × ${e.qty}`}</h4>}{e.notes && <p>{e.notes}</p>}{x && <ItemDetails item={x} />}</div> })}
    </li>
  )
}

// ---------- offered ----------

function Outgoing({ list: all }: { list: { c: Campaign; gift: PartyGift }[] }) {
  if (!all.length) return <p className="muted">Nothing offered at the moment.</p>
  return <>{by(all, (x) => `${x.gift.from} ${x.gift.to}`).map(([k, xs]) => <To key={k} list={xs} several={new Set(all.map((x) => x.gift.from)).size > 1} />)}</>
}
function To({ list: xs, several }: { list: { c: Campaign; gift: PartyGift }[]; several: boolean }) {
  const t = useTask(), [{ c, gift }] = xs, name = (id: string | null) => c.members.find((m) => m.character === id)?.name ?? 'someone'
  const local = Object.entries(useCampaigns().ids).find(([, id]) => id === gift.from)?.[0], reg = registryFor(local ?? '')
  const back = (some: typeof xs) => void t.run(async () => { for (const x of some) await withdrawGift(x.gift.id) })
  return (
    <section className="gift-group">
      <header><h4>{several && <span className="muted">{name(gift.from)} </span>}To {name(gift.to)}</h4>{xs.length > 1 && <button disabled={t.busy} onClick={() => back(xs)}>Take all back</button>}</header>
      <ul>{xs.map((x) => <Row key={x.gift.id} gift={x.gift} reg={reg} notes={[extra(x.gift)]}><button disabled={t.busy} onClick={() => back([x])}>Take back</button></Row>)}</ul>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </section>
  )
}

// ---------- give ----------

function Give({ start, done }: { start?: string; done: () => void }) {
  const { campaigns, ids } = useCampaigns(), [chars] = useStored<Character[]>('chars', []), [picked, setPicked] = useState(start)
  const own = campaigns.filter((c) => c.gifts).flatMap((c) => c.members.filter((m) => m.mine && c.members.length > 1).flatMap((m) => {
    const local = Object.keys(ids).find((k) => ids[k] === m.character), char = chars.find((x) => x.id === local)
    return char ? [{ c, me: m.character, char }] : []
  }))
  const from = own.find((x) => x.me === picked) ?? own[0]
  if (!from) return <p className="muted">There's nobody to give anything to yet.</p>
  return <>
    {own.length > 1 && <div className="move-line gift-from"><span>From</span><div className="move-to"><select aria-label="From" value={from.me} onChange={(e) => setPicked(e.target.value)}>{own.map((x) => <option key={x.me} value={x.me}>{x.char.name} ({x.c.name})</option>)}</select></div></div>}
    <GiveFrom key={from.me} {...from} done={done} />
  </>
}

function GiveFrom({ c, me, char, done }: { c: Campaign; me: string; char: Character; done: () => void }) {
  const t = useTask(), full = registryFor(char.id), reg = viewFor(full, settingsOf(char, full)), others = c.members.filter((m) => m.character !== me)
  const [to, setTo] = useState(others.length === 1 ? others[0].character : ''), [q, setQ] = useState(''), [picks, setPicks] = useState<Record<string, number>>({}), [coins, setCoins] = useState<Record<string, number>>({})
  const out = outOnOffer(c.gifts, me), inv = char.inventory
  const left = (e: InventoryEntry) => Math.max(0, e.qty - (out.items[e.uid]?.qty ?? 0))
  const purse = Object.fromEntries(Object.entries(char.currency).map(([k, n]) => [k, Math.max(0, n - (out.coins[k]?.qty ?? 0))]))
  /** goes along inside something else that's picked */
  const inside = (e: InventoryEntry, seen = new Set<string>()): InventoryEntry | undefined => {
    const box = e.in && !seen.has(e.uid) ? inv.find((x) => x.uid === e.in) : undefined
    return box && (picks[box.uid] ? box : inside(box, seen.add(e.uid)))
  }
  const chosen = inv.filter((e) => picks[e.uid] && left(e) && !inside(e)), money = Object.fromEntries(Object.entries(coins).map(([k, n]) => [k, Math.min(n, purse[k] ?? 0)]).filter(([, n]) => n)) as Record<string, number>
  const n = chosen.length + (Object.keys(money).length ? 1 : 0), name = others.find((m) => m.character === to)?.name
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const rows = inv.map((e) => ({ e, it: itemOf(reg, e), name: nameOf(reg, e) })).filter((r) => words.every((w) => `${r.name} ${r.it?.type ?? ''}`.toLowerCase().includes(w))).sort((a, b) => a.name.localeCompare(b.name))
  const send = async () => {
    if (!await evenAway(c, to)) return
    const ok = await t.run(async () => {
      for (const e of chosen) {
        const items = withInside(inv, e), qty = items.length > 1 ? e.qty : Math.min(picks[e.uid], left(e))
        await offerGift(me, to, { uid: e.uid, qty: qty < e.qty ? qty : null }, thing(reg, items))
        setPicks((p) => { const x = { ...p }; delete x[e.uid]; return x })
      }
      if (Object.keys(money).length) { await offerGift(me, to, { coins: money }, { name: 'Coins', stack: false }); setCoins({}) }
    })
    if (ok) done()
  }
  return <>
    <div className="move-line"><span>Give to</span><div className="move-to">{others.map((m) => <button key={m.character} className={`role-chip ${to === m.character ? 'on' : ''}`} aria-pressed={to === m.character} title={m.mine ? 'Another of your characters' : `Played by ${m.player}`} onClick={() => setTo(m.character)}>{m.name}</button>)}</div></div>
    <CoinInputs value={coins} onChange={setCoins} max={purse} />
    {inv.length > 8 && <input type="search" className="gift-search" placeholder="Search your items" value={q} onChange={(e) => setQ(e.target.value)} />}
    <ul className="gift-pick">{rows.map(({ e, it, name }) => {
      const box = inside(e), whole = withInside(inv, e).length > 1, can = left(e), blocked = !can || (whole && can < e.qty), on = !!picks[e.uid] && !box && !blocked
      return <li key={e.uid} className={on ? 'on' : ''}>
        <button className="gift-choose" aria-pressed={on} disabled={blocked || !!box} onClick={() => setPicks((p) => { const x = { ...p }; if (on) delete x[e.uid]; else x[e.uid] = can; return x })}>
          <span className={`act-box ${on ? 'on' : ''}`} aria-hidden="true" /><span><span className={rarityClass(it?.rarity)} style={it?.color ? { color: it.color } : { color: 'var(--rar, inherit)' }}>{name}</span>{e.qty > 1 && <span className="muted"> × {e.qty}</span>}
            <small className="muted">{[whole && 'with what\'s inside', e.equipped && 'equipped', box && `goes with ${nameOf(reg, box)}`, e.qty > can && `${e.qty - can} offered`].filter(Boolean).map((x) => ` · ${x}`)}</small></span></button>
        {on && can > 1 && !whole && <Qty value={Math.min(picks[e.uid], can)} max={can} onChange={(k) => setPicks((p) => ({ ...p, [e.uid]: k }))} />}</li>
    })}{!rows.length && <li className="muted small">{inv.length ? 'Nothing matches.' : 'No items.'}</li>}</ul>
    <div className="gift-send"><button className="on" disabled={t.busy || !n || !to} onClick={() => void send()}>{t.busy ? 'Offering…' : `Offer ${n ? things(n) : ''}${name ? ` to ${name}` : ''}`}</button>
      {t.error && <p className="err small" role="alert">{t.error}</p>}</div>
  </>
}
