import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Campaign, PartyEvent } from '../online/campaigns'
import { dismissToast, NEWS, newsOf, setPrefs, useParty } from '../online/party'

const COLOR: Record<string, string> = { hp: '#e0524c', items: '#4cb86a', cond: '#e3c43c', dm: '#c69cff', party: '#5aaee8', time: '#e58f3d', quest: '#d97fc0', roll: '#9aa3b5' }
const time = (at: string) => { const d = new Date(at), today = d.toDateString() === new Date().toDateString(); return d.toLocaleString([], today ? { timeStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' }) }
/** Who an entry is about: the character, and the DM too when it was their doing. */
const subject = (e: PartyEvent) => (e.name ? ((['dm', 'leave', 'role'].includes(e.kind) || e.text.startsWith('Was given')) && !(e.mine && e.about_me) ? `${e.name} (by ${e.who})` : e.name) : e.who)

const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? '') as T } catch { return d } }

/** What everyone in the campaign has done, filtered by person and kind. */
export function PartyHistory({ campaign, compact }: { campaign: Campaign; compact?: boolean }) {
  const [off, setOff] = useState<string[]>(() => read('dndb.party.filters', ['roll'])), [person, setPerson] = useState(''), [open, setOpen] = useState<number>()
  const toggle = (id: string) => { const n = off.includes(id) ? off.filter((x) => x !== id) : [...off, id]; setOff(n); localStorage.setItem('dndb.party.filters', JSON.stringify(n)) }
  const people = [...new Set(campaign.events.map((e) => e.name ?? e.who))].sort()
  const shown = campaign.events.filter((e) => !off.includes(newsOf(e.kind)) && (!person || (e.name ?? e.who) === person))
  return (
    <div className="party-history">
      <div className="hw-filters">
        {NEWS.map((n) => <button key={n.id} className={`hw-filter ${off.includes(n.id) ? '' : 'on'}`} aria-pressed={!off.includes(n.id)} style={{ '--hc': COLOR[n.id] } as React.CSSProperties} onClick={() => toggle(n.id)}>{n.name}</button>)}
        <select aria-label="Person" value={person} onChange={(e) => setPerson(e.target.value)}><option value="">Everyone</option>{people.map((p) => <option key={p}>{p}</option>)}</select>
      </div>
      {shown.length === 0 ? <p className="muted small">{campaign.events.length ? 'Nothing matches the filters.' : 'Nothing yet.'}</p> : (
        <ul className={`ph-list ${compact ? 'compact' : ''}`}>
          {shown.map((e) => (
            <li key={e.id} style={{ '--hc': COLOR[newsOf(e.kind)] } as React.CSSProperties} className={e.id > campaign.seen && !e.mine ? 'new' : ''} onClick={e.data?.detail ? () => setOpen(open === e.id ? undefined : e.id) : undefined}>
              <b>{subject(e)}</b><span className="ph-text">{e.text}{e.private && <small className="muted"> · only you and {e.about_me ? 'the DM' : 'the player'}</small>}</span>
              {e.data?.result !== undefined && <b>{e.data.result}</b>}<span className="ch-time">{time(e.at)}</span>
              {open === e.id && <span className="ph-detail muted small">{e.data!.detail}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Which kinds of news pop up. */
export function PopupChoice() {
  const { prefs } = useParty()
  return (
    <div className="popup-choice">
      <strong>Pop up when others do something</strong>
      <p className="muted small">Only while the app is open. What you miss is marked in the history when you come back.</p>
      <div className="hw-filters">{NEWS.map((n) => { const on = !prefs.quiet.includes(n.id); return (
        <button key={n.id} className={`hw-filter ${on ? 'on' : ''}`} aria-pressed={on} style={{ '--hc': COLOR[n.id] } as React.CSSProperties} onClick={() => setPrefs({ quiet: on ? [...prefs.quiet, n.id] : prefs.quiet.filter((x) => x !== n.id) })}>{n.name}</button>) })}</div>
    </div>
  )
}

/** News from the party, bottom left, on every page. */
export function PartyToasts() {
  const { toasts } = useParty()
  if (!toasts.length) return null
  return createPortal(
    <div className="party-toasts" aria-live="polite">
      {toasts.map((e) => <button key={e.id} style={{ '--hc': COLOR[newsOf(e.kind)] } as React.CSSProperties} onClick={() => dismissToast(e.id)}><b>{subject(e)}</b> {e.text}{e.data?.result !== undefined && <b> {e.data.result}</b>}</button>)}
    </div>, document.body)
}
