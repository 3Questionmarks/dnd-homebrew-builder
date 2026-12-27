import { useEffect, useState, useSyncExternalStore } from 'react'
import { attuneFirst, endAttunement, stopIdentifying } from '../engine/attunement'
import { askOther, dropTask, taskOf } from '../engine/busy'
import type { Character } from '../engine/types'
import { registryFor, useCampaigns, type Campaign, type Member } from '../online/campaigns'
import { change } from '../online/casts'
import { fightIn } from '../online/fights'
import { mayTime } from '../online/stash'
import { allAsks, asksToPass, type MemberAsks } from '../online/timeAsks'
import { useSeen } from '../online/view'
import { uid, useStored } from '../state'
import { Icon } from './Icon'
import { NoticeCard } from './Notices'
import { SidePanel } from './PartyStash'
import { dayIn, groupOf, mostOf, spanText, timekeepers, usePass } from './PartyTime'
import { restIn } from './Rest'

// What everyone in the party needs time for, and letting it pass. One character's requests come one after the other;
// those of different characters run side by side, so the longest covers them all.

let menu: { campaign: string; group: string | null } | null = null
/** Requests whose notice the player has closed. A new one brings it back. */
let closed: ReadonlySet<string> = new Set()
const subs = new Set<() => void>(), on = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }, tellAll = () => subs.forEach((f) => f())
const openMenu = (campaign: string, group: string | null) => { menu = { campaign, group }; tellAll() }
const closeMenu = () => { menu = null; tellAll() }
const useMenu = () => useSyncExternalStore(on, () => menu)

const groupIdOf = (c: Campaign, m?: Member) => groupOf(c, m?.group ?? null)?.id ?? null
/** The player's own characters in this browser, by online id. */
function useOwn() {
  const { ids } = useCampaigns(), [chars] = useStored<Character[]>('chars', [])
  return (character: string) => chars.find((x) => ids[x.id] === character)
}
const useAsks = (c: Campaign, group: string | null) => { const own = useOwn(); return allAsks(c, own).filter(({ m }) => groupIdOf(c, m) === group) }

/** For whoever can let the time pass, on any page. */
export function TimeNotice() {
  const { campaigns } = useCampaigns(), open = useMenu(), hidden = useSyncExternalStore(on, () => closed)
  const all = campaigns.filter((c) => c.time).map((c) => ({ c, list: asksToPass(c) })), keys = all.flatMap(({ list }) => list.flatMap(({ m, asks }) => asks.map((a) => `${m.character} ${a.uid}`))), now = keys.join('\n')
  // one that's gone and asked again is a new one
  useEffect(() => { const there = new Set(now.split('\n')); if ([...closed].some((k) => !there.has(k))) { closed = new Set([...closed].filter((k) => there.has(k))); tellAll() } }, [now])
  if (open) return null
  return <>{all.filter(({ list }) => list.some(({ m, asks }) => asks.some((a) => !hidden.has(`${m.character} ${a.uid}`)))).map(({ c, list }) => (
    <NoticeCard key={c.id} kind="time" head="Time requests" count={list.length} onOpen={() => openMenu(c.id, groupIdOf(c, list[0].m))}
      onClose={() => { closed = new Set([...closed, ...list.flatMap(({ m, asks }) => asks.map((a) => `${m.character} ${a.uid}`))]); tellAll() }}>
      {list.slice(0, 3).map(({ m, asks, total }) => <span key={m.character}><b>{m.name}</b>: {spanText(total, dayIn(c))} <span className="muted">({asks.map((a) => a.name).join(', ')})</span></span>)}
      {list.length > 3 && <span className="muted">{list.length - 3} more</span>}
    </NoticeCard>))}</>
}

/** Opens the menu from a sheet, and says how many are asking where this character is. */
export function TimeAsksButton({ campaign: c, character }: { campaign: Campaign; character?: string }) {
  const group = groupIdOf(c, c.members.find((m) => m.character === character)), n = useAsks(c, group).length
  if (!c.time || !character) return null
  return <button className="gifts-button" onClick={() => openMenu(c.id, group)}><Icon name="time" /> Time requests{n > 0 && <b className="notice-count">{n}</b>}</button>
}

export function TimeAsksMenu() {
  const m = useMenu(), c = useSeen(useCampaigns().campaigns.find((x) => x.id === m?.campaign))
  return m && c?.time ? <Menu key={`${m.campaign} ${m.group}`} campaign={c} start={m.group} /> : null
}
function Menu({ campaign: c, start }: { campaign: Campaign; start: string | null }) {
  const [picked, setPicked] = useState(start), group = groupOf(c, picked)?.id ?? null, groups = c.time!.groups ?? []
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open], .ask-back')) closeMenu() }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  return (
    <SidePanel title={<><Icon name="time" /> Time requests</>} onClose={closeMenu}>
      {groups.length > 0 && <div className="seg group-tabs" role="group" aria-label="Whose clock">{[{ id: null, name: 'Main party' }, ...groups].map((g) => <button key={g.id ?? ''} className={group === g.id ? 'on' : ''} aria-pressed={group === g.id} onClick={() => setPicked(g.id)}>{g.name}</button>)}</div>}
      <TimeAskList key={group} campaign={c} group={group} />
    </SidePanel>
  )
}

/** Everyone's requests in one group, or the main party (null). */
export function TimeAskList({ campaign: c, group }: { campaign: Campaign; group: string | null }) {
  const own = useOwn(), list = useAsks(c, group), { pass, busy, error } = usePass(c), len = dayIn(c), may = mayTime(c, group, 'time_pass')
  const why = fightIn(c, group) ? 'After the fight' : restIn(c, group) ? 'A rest is being taken' : undefined
  // a day or more is downtime, so at most what's left short of one goes by at once
  const most = mostOf(3600, len) * 3600
  const button = (s: number, main?: boolean, all?: boolean) => { const by = Math.min(s, most), what = spanText(by, len); return may && <button className={main ? 'on' : ''} disabled={busy || !!why} title={why} onClick={() => void pass(group, by, what)}>Pass {what}{all && ' for everyone'}</button> }
  const mine = c.members.flatMap((m) => { const char = m.mine && groupIdOf(c, m) === group ? own(m.character) : undefined; return char?.partyTime ? [{ m, char }] : [] })
  return (
    <div className="time-asks">
      {list.map((x) => <Asker key={x.m.character} {...x} char={x.m.mine ? own(x.m.character) : undefined} len={len} button={button} />)}
      {!list.length && <p className="muted">Nobody is asking for time.</p>}
      {list.length > 1 && may && <div className="ta-all">{button(Math.max(...list.map((x) => x.total)), true, true)}</div>}
      {!may && list.length > 0 && <p className="muted small">{group ? `Only ${groupOf(c, group)?.name} can move their own clock, and ${c.dm}.` : `Party time is moved by ${timekeepers(c)}.`}</p>}
      {error && <p className="err small" role="alert">{error}</p>}
      {mine.length > 0 && <AskForm mine={mine} len={len} />}
    </div>
  )
}

/** One character: each thing it needs time for in order, and all of it together. */
function Asker({ m, asks, total, char, len, button }: MemberAsks & { char?: Character; len: number; button: (s: number, main?: boolean) => React.ReactNode }) {
  const drop = (id: string) => change(char!.id, (c) => { const a = taskOf(c, id); return !a ? c : a.task ? dropTask(c, id, registryFor(c.id)) : a.identify ? stopIdentifying(c, id) : endAttunement(c, id) })
  return (
    <section className="gift-group">
      <header><h4>{m.name} <small className="muted">{spanText(total, len)}</small></h4>{button(total, true)}</header>
      <ul>{asks.map((a, i) => <li key={a.uid} className="gift-row"><div className="gift-line">
        <span className="gift-what">{a.name}{asks.length > 1 && <small className="muted"> · {spanText(a.left, len)}</small>}</span>
        <span className="row">
          {i < asks.length - 1 && button(asks.slice(0, i + 1).reduce((n, x) => n + x.left, 0))}
          {char && i > 0 && <button onClick={() => change(char.id, (c) => attuneFirst(c, a.uid))}>First</button>}
          {char && <button onClick={() => drop(a.uid)}>Cancel</button>}</span></div></li>)}</ul>
    </section>
  )
}

const UNITS: [number, string][] = [[6, 'rounds'], [60, 'minutes'], [3600, 'hours']]
/** Ask for time for anything else. */
function AskForm({ mine, len }: { mine: { m: Member; char: Character }[]; len: number }) {
  const [what, setWhat] = useState(''), [n, setN] = useState(10), [unit, setUnit] = useState(60), [who, setWho] = useState(mine[0].m.character), by = mine.find((x) => x.m.character === who) ?? mine[0]
  const fit = (k: number, u: number) => Math.min(mostOf(u, len), Math.max(1, Math.floor(k || 1)))
  return (
    <form className="ta-form" onSubmit={(e) => { e.preventDefault(); if (!what.trim()) return; change(by.char.id, (c) => askOther(c, `task-${uid()}`, what.trim(), n * unit)); setWhat('') }}>
      <h4>Ask for time</h4>
      {mine.length > 1 && <select aria-label="Which character" value={by.m.character} onChange={(e) => setWho(e.target.value)}>{mine.map(({ m }) => <option key={m.character} value={m.character}>{m.name}</option>)}</select>}
      <input required aria-label="What for" placeholder="What for" maxLength={60} value={what} onChange={(e) => setWhat(e.target.value)} />
      <div className="tl-custom">
        <input type="number" aria-label="How many" min={1} max={mostOf(unit, len)} value={n} onChange={(e) => setN(fit(+e.target.value, unit))} />
        <select aria-label="Unit" value={unit} onChange={(e) => { setUnit(+e.target.value); setN(fit(n, +e.target.value)) }}>{UNITS.map(([s, l]) => <option key={s} value={s}>{l}</option>)}</select>
        <button>Ask</button>
      </div>
    </form>
  )
}
