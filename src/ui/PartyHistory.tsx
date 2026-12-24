import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { Campaign, PartyEvent } from '../online/campaigns'
import { GiftPrompts } from './Gifts'
import { RollNews } from './RollNews'
import { othersIn } from '../online/rollTo'
import { dismissToast, NEWS, newsOf, setPrefs, useParty } from '../online/party'

/** The colour of a kind of news (Settings → Party history colours). */
const color = (kind: string) => `var(--c-party-${kind})`
const time = (at: string) => { const d = new Date(at), today = d.toDateString() === new Date().toDateString(); return d.toLocaleString([], today ? { timeStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' }) }
/** Who an entry is about: the character, and the DM too when it was their doing. */
const subject = (e: PartyEvent) => (e.name ? ((['dm', 'leave', 'role'].includes(e.kind) || e.text.startsWith('Was given')) && !(e.mine && e.about_me) ? `${e.name} (by ${e.who})` : e.name) : e.who)

/** Who sees a private entry: "only you and the DM". */
function whoSees(c: Campaign, e: PartyEvent) {
  const names = othersIn(c).filter((o) => e.shown_to?.includes(o.id)).map((o) => o.name)
  if (!e.about_me && !e.mine && !c.is_dm) names.unshift(e.name ?? e.who)
  else if (!e.about_me && !e.mine) names.unshift('the player')
  if (!c.is_dm) names.push('the DM')
  return names.length ? `only you${names.length > 1 ? `, ${names.slice(0, -1).join(', ')}` : ''} and ${names[names.length - 1]}` : 'only you'
}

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
        {NEWS.map((n) => <button key={n.id} className={`hw-filter ${off.includes(n.id) ? '' : 'on'}`} aria-pressed={!off.includes(n.id)} style={{ '--hc': color(n.id) } as React.CSSProperties} onClick={() => toggle(n.id)}>{n.name}</button>)}
        <select aria-label="Person" value={person} onChange={(e) => setPerson(e.target.value)}><option value="">Everyone</option>{people.map((p) => <option key={p}>{p}</option>)}</select>
      </div>
      {shown.length === 0 ? <p className="muted small">{campaign.events.length ? 'Nothing matches the filters.' : 'Nothing yet.'}</p> : (
        <ul className={`ph-list ${compact ? 'compact' : ''}`}>
          {shown.map((e) => (
            <li key={e.id} style={{ '--hc': color(newsOf(e.kind)) } as React.CSSProperties} className={e.id > campaign.seen && !e.mine ? 'new' : ''} onClick={e.data?.detail ? () => setOpen(open === e.id ? undefined : e.id) : undefined}>
              <b>{subject(e)}</b><span className="ph-text">{e.text}{e.private && <small className="muted"> · {whoSees(campaign, e)}</small>}</span>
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
      <div className="hw-filters">{NEWS.map((n) => { const on = !prefs.quiet.includes(n.id); return (
        <button key={n.id} className={`hw-filter ${on ? 'on' : ''}`} aria-pressed={on} style={{ '--hc': color(n.id) } as React.CSSProperties} onClick={() => setPrefs({ quiet: on ? [...prefs.quiet, n.id] : prefs.quiet.filter((x) => x !== n.id) })}>{n.name}</button>) })}</div>
    </div>
  )
}

/** News from the party, bottom left, on every page. */
export function PartyToasts() {
  const { toasts } = useParty()
  return createPortal(
    <div className="party-toasts" aria-live="polite">
      <GiftPrompts />
      {toasts.map((e) => <button key={e.id} style={{ '--hc': color(newsOf(e.kind)) } as React.CSSProperties} onClick={() => dismissToast(e.id)}><b>{subject(e)}</b> {e.kind === 'roll' ? <RollNews event={e} /> : e.text}</button>)}
    </div>, document.body)
}
