import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { PartyGroup } from '../engine/partyTime'
import type { Campaign, Member } from '../online/campaigns'
import { answerAlong, askAlong, askRejoin, rejoinParty, splitOff } from '../online/party'
import { may } from '../online/stash'
import { clockText, spanText, useClockInput } from './PartyTime'
import { useTask } from './useTask'

const names = (ms: Member[]) => ms.map((m) => m.name).join(', ')
const inGroup = (c: Campaign, group: string | null) => c.members.filter((m) => (m.group ?? null) === group)
const isIn = (c: Campaign, group: string | null) => inGroup(c, group).some((m) => m.mine)
/** The DM answers for everyone, but not while viewing as one of their own characters. */
const setsTime = (c: Campaign) => c.is_dm || may(c, 'time_set')

/** What waits for this player: being asked along by someone who split off, and a group that wants to come back. */
export function GroupPrompts({ campaign: c }: { campaign: Campaign }) {
  const t = useTask(), [setting, setSetting] = useState<string>(), groups = c.time?.groups ?? []
  const asks = (c.time?.asks ?? []).flatMap((a) => { const m = c.members.find((x) => x.mine && x.character === a.to), g = groups.find((x) => x.id === a.group); return m && g ? [{ ...a, m, g }] : [] })
  const back = setsTime(c) ? groups.filter((g) => g.asking) : [], open = groups.find((g) => g.id === setting)
  if (!asks.length && !back.length) return null
  return (
    <div className="party-casts">
      {asks.map((a) => { const by = a.g.clock - (groups.find((g) => g.id === a.m.group)?.clock ?? c.time!.clock); return (
        <div key={a.id} className="cast-row cast-ask" role="alert"><span><b>{a.by}</b> asks {a.m.name} to split off with <b>{a.g.name}</b> ({names(inGroup(c, a.group))}).{by > 0 && ` Their clock is ${spanText(by)} further on, and that time goes by for you too.`}{by < 0 && ` Your clock is ${spanText(-by)} further on than theirs, so you can't yet.`}</span>
          <button className="on" disabled={t.busy || by < 0} onClick={() => void t.run(() => answerAlong(a.id, true))}>Go along</button>
          <button disabled={t.busy} onClick={() => void t.run(() => answerAlong(a.id, false))}>Stay</button></div>) })}
      {back.map((g) => <div key={g.id} className="cast-row cast-ask" role="alert"><span><b>{g.name}</b> ({names(inGroup(c, g.id))}) want to rejoin the main party. What time is it now?</span>
        <button className="on" onClick={() => setSetting(g.id)}>Set the time…</button>
        <button disabled={t.busy} onClick={() => void t.run(() => askRejoin(c.id, g.id, false))}>Not yet</button></div>)}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      {open && <RejoinDialog campaign={c} group={open} onClose={() => setSetting(undefined)} />}
    </div>
  )
}

/** Bring a group back to the main party: at once when the clocks agree, by setting the time for those who may, and otherwise by asking. */
function Rejoin({ campaign: c, group: g }: { campaign: Campaign; group: PartyGroup }) {
  const t = useTask(), [open, setOpen] = useState(false), mine = isIn(c, g.id), same = g.clock === c.time!.clock, sets = c.is_dm || (setsTime(c) && (mine || g.asking))
  if (!sets && !mine) return null
  return <>
    {sets || same ? <button disabled={t.busy} onClick={() => (same ? void t.run(() => askRejoin(c.id, g.id, true)) : setOpen(true))}>Rejoin the main party{same ? '' : '…'}</button>
      : <button disabled={t.busy} title={g.asking ? `Waiting for the Timekeeper or ${c.dm} to set the time` : undefined} onClick={() => void t.run(() => askRejoin(c.id, g.id, !g.asking))}>{g.asking ? 'Stop asking to rejoin' : 'Ask to rejoin the main party'}</button>}
    {t.error && <span className="err small" role="alert">{t.error}</span>}
    {open && <RejoinDialog campaign={c} group={g} onClose={() => setOpen(false)} />}
  </>
}
const maySplit = (c: Campaign, m: Member) => inGroup(c, m.group ?? null).length > 1 && (c.is_dm || !!m.group || may(c, 'split'))

/** On the sheet, beside the party: where this character (by its online id) is, splitting off, and coming back. */
export function SheetGroup({ campaign: c, character }: { campaign: Campaign; character: string | undefined }) {
  const [open, setOpen] = useState(false), m = c.members.find((x) => x.character === character), g = c.time?.groups?.find((x) => x.id === m?.group)
  if (!m || !c.time?.groups) return null
  return (
    <span className="sheet-group">
      {g && <span className="small">Split off: <b>{g.name}</b></span>}
      {g && <Rejoin campaign={c} group={g} />}
      {maySplit(c, m) && <button onClick={() => setOpen(true)}>Split off…</button>}
      {open && <SplitDialog campaign={c} character={character} onClose={() => setOpen(false)} />}
    </span>
  )
}

/** Who is where, on the campaign's Time page: splitting off, and coming back. */
export function PartyGroups({ campaign: c }: { campaign: Campaign }) {
  const [open, setOpen] = useState<{ split: true } | { along: string }>(), groups = c.time?.groups
  if (!groups) return null
  const canSplit = c.members.some((m) => (c.is_dm || m.mine) && maySplit(c, m))
  const along = open && 'along' in open ? groups.find((g) => g.id === open.along) : undefined
  return (
    <section className="card"><h2>Who is where</h2>
      <p className="muted small">Characters who do something apart from the others can split off. Their group has its own clock, which any of them can move, and roles don't matter there. While everyone who holds a role for something is away, all of the main party can do it.</p>
      <div className="group-row"><div><strong>Main party</strong> <span className="muted small">{clockText(c, c.time!.clock)}</span><div>{names(inGroup(c, null))}</div></div></div>
      {groups.map((g) => {
        const mine = isIn(c, g.id)
        return (
          <div key={g.id} className="group-row"><div><strong>{g.name}</strong> <span className="muted small">{clockText(c, g.clock)}</span><div>{names(inGroup(c, g.id))}</div>
            {g.asking && <div className="muted small">They've asked to rejoin. The Timekeeper or {c.is_dm ? 'you' : c.dm} set the time first.</div>}</div>
            <div className="group-acts">
              <Rejoin campaign={c} group={g} />
              {(c.is_dm || mine) && <button onClick={() => setOpen({ along: g.id })}>{c.is_dm ? 'Move someone here…' : 'Ask someone along…'}</button>}
            </div></div>
        )
      })}
      {canSplit && <p><button onClick={() => setOpen({ split: true })}>Split off…</button></p>}
      {open && 'split' in open && <SplitDialog campaign={c} onClose={() => setOpen(undefined)} />}
      {along && <AlongDialog campaign={c} group={along} onClose={() => setOpen(undefined)} />}
    </section>
  )
}

function Dialog({ title, onClose, onSubmit, children }: { title: string; onClose: () => void; onSubmit: () => void; children: React.ReactNode }) {
  return createPortal(
    <div className="trig-back" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className="trig-card cast-card" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); onSubmit() }}><h3>{title}</h3>{children}</form>
    </div>, document.body)
}
function Pick({ of, on, set }: { of: Member[]; on: string[]; set: (ids: string[]) => void }) {
  return <div className="cast-kinds">{of.map((m) => { const x = on.includes(m.character); return <button type="button" key={m.character} className={`role-chip ${x ? 'on' : ''}`} aria-pressed={x} onClick={() => set(x ? on.filter((y) => y !== m.character) : [...on, m.character])}>{m.name}</button> })}</div>
}

function SplitDialog({ campaign: c, character, onClose }: { campaign: Campaign; /** whose sheet it's opened from */ character?: string; onClose: () => void }) {
  const t = useTask(), groups = c.time!.groups!, places = [null, ...groups.map((g) => g.id)].filter((g) => (c.is_dm ? inGroup(c, g).length > 1 : isIn(c, g) && (g ? inGroup(c, g).length > 1 : may(c, 'split'))))
  const me = c.members.find((m) => m.character === character)
  const [from, setFrom] = useState(me ? me.group ?? null : places[0] ?? null), here = inGroup(c, from), free = c.is_dm ? here : here.filter((m) => m.mine), others = here.filter((m) => !free.includes(m))
  const [picked, setPicked] = useState<string[]>(me ? [me.character] : c.is_dm ? [] : free.map((m) => m.character)), [ask, setAsk] = useState<string[]>([]), [name, setName] = useState('')
  const who = here.filter((m) => picked.includes(m.character)), all = here.length > 0 && who.length === here.length
  const called = name.trim() || (who.length === 1 ? `${who[0].name.slice(0, 32)}'s group` : names(who).length <= 40 ? names(who) : `${who[0]?.name.slice(0, 25)} and others`)
  const go = () => void t.run(() => splitOff(c.id, who.map((m) => m.character), called, ask)).then((ok) => { if (ok) onClose() })
  return (
    <Dialog title="Split off" onClose={onClose} onSubmit={go}>
      <p>The new group starts at the current time, and then has its own clock.</p>
      {!me && places.length > 1 && <label className="cast-line"><span>From</span><select value={from ?? ''} onChange={(e) => { const g = e.target.value || null; setFrom(g); setPicked(c.is_dm ? [] : inGroup(c, g).filter((m) => m.mine).map((m) => m.character)); setAsk([]) }}>{places.map((g) => <option key={g ?? ''} value={g ?? ''}>{groups.find((x) => x.id === g)?.name ?? 'Main party'}</option>)}</select></label>}
      {(c.is_dm || free.length > 1) && <div className="cast-line"><span>Who goes</span><Pick of={free} on={picked} set={setPicked} /></div>}
      {others.length > 0 && <div className="cast-line"><span>Ask along</span><Pick of={others} on={ask} set={setAsk} /></div>}
      {ask.length > 0 && <p className="muted small">They join you once they accept.</p>}
      <label className="cast-line"><span>Name</span><input maxLength={40} value={name} placeholder={called || 'Such as Scouts'} onChange={(e) => setName(e.target.value)} /></label>
      {all && <p className="warn-text small">Someone has to stay behind.</p>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      <div className="row"><button className="on" disabled={t.busy || !who.length || all}>{t.busy ? 'One moment…' : 'Split off'}</button><button type="button" onClick={onClose}>Cancel</button></div>
    </Dialog>
  )
}

function AlongDialog({ campaign: c, group: g, onClose }: { campaign: Campaign; group: PartyGroup; onClose: () => void }) {
  const t = useTask(), [picked, setPicked] = useState<string[]>([]), asked = (c.time!.asks ?? []).filter((a) => a.group === g.id).map((a) => a.to)
  const go = () => void t.run(() => askAlong(c.id, g.id, picked)).then((ok) => { if (ok) onClose() })
  return (
    <Dialog title={c.is_dm ? `Move someone to ${g.name}` : 'Ask someone along'} onClose={onClose} onSubmit={go}>
      <p>{c.is_dm ? 'They go' : 'If they accept, they go'} from their clock to this group's. If it's further on, that much time goes by for them. Nobody can go to an earlier time.</p>
      <Pick of={c.members.filter((m) => m.group !== g.id && !asked.includes(m.character))} on={picked} set={setPicked} />
      {asked.length > 0 && <p className="muted small">Already asked: {names(c.members.filter((m) => asked.includes(m.character)))}.</p>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      <div className="row"><button className="on" disabled={t.busy || !picked.length}>{t.busy ? 'One moment…' : c.is_dm ? 'Move them' : 'Ask them'}</button><button type="button" onClick={onClose}>Cancel</button></div>
    </Dialog>
  )
}

/** A group comes back: what time it is for everyone now, and what that does to each of them. */
function RejoinDialog({ campaign: c, group: g, onClose }: { campaign: Campaign; group: PartyGroup; onClose: () => void }) {
  const main = c.time!.clock, t = useTask(), { value, inputs, set } = useClockInput(c, Math.max(main, g.clock)), [count, setCount] = useState(true)
  const go = () => void t.run(() => rejoinParty(c.id, g.id, c.time!.step, value!, count)).then((ok) => { if (ok) onClose() })
  const does = (clock: number) => { const by = (value ?? clock) - clock
    return !by ? 'No change.' : by < 0 ? `Their clock goes back ${spanText(-by)}. Nothing is undone.` : count ? `${spanText(by)} go${/^1 \w+$/.test(spanText(by)) ? 'es' : ''} by. Effects count down, going without food or rest counts, and they can spend it resting if it's long enough.` : `Their clock goes forward ${spanText(by)}, and nothing counts down.` }
  return (
    <Dialog title={`${g.name} rejoin the main party`} onClose={onClose} onSubmit={() => { if (value !== null) go() }}>
      <p>Set what time it is now for everyone.</p>
      <div className="cast-kinds"><button type="button" className={`role-chip ${value === main ? 'on' : ''}`} onClick={() => set(main)}>Main party: {clockText(c, main)}</button>
        <button type="button" className={`role-chip ${value === g.clock ? 'on' : ''}`} onClick={() => set(g.clock)}>{g.name}: {clockText(c, g.clock)}</button></div>
      <div className="set-clock">{inputs}</div>
      <div className="seg"><button type="button" className={count ? 'on' : ''} aria-pressed={count} onClick={() => setCount(true)}>The time between goes by</button><button type="button" className={count ? '' : 'on'} aria-pressed={!count} onClick={() => setCount(false)}>Just set the clocks</button></div>
      {value === null ? <p className="warn-text small">That's before the adventure's first day.</p> : <ul className="join-notes">{[...inGroup(c, null).map((m) => ({ m, at: main })), ...inGroup(c, g.id).map((m) => ({ m, at: g.clock }))].map(({ m, at }) => <li key={m.character}><b>{m.name}:</b> {does(at)}</li>)}</ul>}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      <div className="row"><button className="on" disabled={t.busy || value === null}>{t.busy ? 'One moment…' : 'Set the time and rejoin'}</button><button type="button" onClick={onClose}>Cancel</button></div>
    </Dialog>
  )
}
