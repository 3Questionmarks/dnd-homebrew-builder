import { useEffect, useState } from 'react'
import { RichEditor } from './RichEditor'
import type { Character, Registry } from '../engine/types'
import { settingsOf } from '../engine/settings'
import { absDay, dateText, fromAbs, timeText } from '../engine/calendar'
import { clockOf } from '../engine/clock'

export interface JournalPage { id: string; title: string; html: string }


/** The in-game date and time from the timeline, as text. */
function gameDate(char: Character, reg: Registry) {
  const st = settingsOf(char, reg), cal = st.calendar, k = clockOf(char)
  const date = fromAbs(cal, absDay(cal, st.startDate.year, st.startDate.month, st.startDate.day) + k.day)
  return `${dateText(cal, date)}, ${timeText(k.sec)} (Day ${k.day + 1})`
}

/** The journal in the Notes tab: pages with their own formatting, and the in-game date at a click. */
export function Journal({ char, update, reg }: { char: Character; update: (fn: (c: Character) => Character) => void; reg: Registry }) {
  const pages = char.journal ?? []
  const [cur, setCur] = useState<string | null>(pages[0]?.id ?? null)
  const page = pages.find((p) => p.id === cur) ?? pages[0]
  const [confirmDel, setConfirmDel] = useState(false)
  useEffect(() => setConfirmDel(false), [page?.id])


  const setPages = (fn: (p: JournalPage[]) => JournalPage[]) => update((c) => ({ ...c, journal: fn(c.journal ?? []) }))
  const add = () => {
    const id = `p${Date.now().toString(36)}`
    const date = gameDate(char, reg)
    setPages((ps) => [...ps, { id, title: `Page ${ps.length + 1}`, html: `<p><i>${date}</i></p><p><br></p>` }])
    setCur(id)
  }
  const move = (by: -1 | 1) => setPages((ps) => {
    const i = ps.findIndex((p) => p.id === page?.id), j = i + by
    if (i < 0 || j < 0 || j >= ps.length) return ps
    const n = [...ps];[n[i], n[j]] = [n[j], n[i]]; return n
  })

  return (
    <section className="journal">
      <h3 className="s2-sec s2-sec-row">Journal <button className="small" onClick={add}>+ Page</button></h3>
      {!page ? <p className="muted small">No pages yet. Add one to start your journal: it opens with today's in-game date.</p> : (
        <div className="jr-body">
          <ul className="jr-pages">
            {pages.map((p) => (
              <li key={p.id} className={p.id === page.id ? 'on' : ''} onClick={() => setCur(p.id)}>{p.title || 'Untitled'}</li>
            ))}
          </ul>
          <div className="jr-page">
            <div className="jr-title row tight">
              <input value={page.title} placeholder="Page title" onChange={(e) => setPages((ps) => ps.map((p) => (p.id === page.id ? { ...p, title: e.target.value } : p)))} />
              <button title="Move up" onClick={() => move(-1)}>▲</button>
              <button title="Move down" onClick={() => move(1)}>▼</button>
              {confirmDel
                ? <><button className="danger" onClick={() => { setPages((ps) => ps.filter((p) => p.id !== page.id)); setCur(null) }}>Delete this page</button><button onClick={() => setConfirmDel(false)}>Keep</button></>
                : <button className="danger" onClick={() => setConfirmDel(true)}>Delete</button>}
            </div>
            <RichEditor id={page.id} value={page.html} minRows={10} alwaysTools onChange={(html) => setPages((ps) => ps.map((p) => (p.id === page.id ? { ...p, html } : p)))}
              extra={(insert) => <button className="jr-date" title="Insert the in-game date and time from the timeline" onClick={() => insert(gameDate(char, reg))}>📅 Date</button>} />
          </div>
        </div>
      )}
    </section>
  )
}
