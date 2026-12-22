import { useEffect, useState } from 'react'
import { clockOf, nowOf } from '../engine/clock'
import { dateText, monthLength, SECONDS_PER_DAY, timeText } from '../engine/calendar'
import { endNotices } from '../engine/timed'
import type { Character, Quest, Registry } from '../engine/types'
import { CalendarView, calOf, untilText, type CalMark } from './CalendarView'
import { RichEditor } from './RichEditor'

type Up = (f: (c: Character) => Character) => void
const qid = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
const STATUS: Record<Quest['status'], string> = { active: 'Active', done: 'Completed', failed: 'Failed', abandoned: 'Abandoned' }
const nextObjective = (q: Quest) => q.objectives.find((o) => !o.done && o.text.trim())

/** Deadlines as calendar marks. */
export function questMarks(char: Character): CalMark[] {
  const now = nowOf(char)
  return (char.quests ?? []).filter((q) => q.deadline != null).map((q) => ({
    day: Math.floor(q.deadline! / SECONDS_PER_DAY), label: `${q.name || 'Quest'}: deadline ${timeText(q.deadline! % SECONDS_PER_DAY)}`,
    kind: q.status !== 'active' ? 'done' : q.deadline! <= now ? 'overdue' : 'deadline',
  }))
}

export function deadlineText(char: Character, reg: Registry, sec: number) {
  const { cal, dateOf } = calOf(char, reg)
  return `${dateText(cal, dateOf(Math.floor(sec / SECONDS_PER_DAY)))}, ${timeText(sec % SECONDS_PER_DAY)}`
}

/** Pick a deadline: quick steps from now, a typed amount, or a day on the calendar with a time. */
function DeadlinePicker({ char, reg, value, onChange }: { char: Character; reg: Registry; value?: number; onChange: (v?: number) => void }) {
  const [cal, setCal] = useState(false)
  const [n, setN] = useState(2), [unit, setUnit] = useState(SECONDS_PER_DAY)
  const now = nowOf(char)
  const { cal: c, dateOf } = calOf(char, reg)
  const d = dateOf(clockOf(char).day)
  const week = (c.weekdays.length || 7) * SECONDS_PER_DAY
  const month = (d.month >= 0 ? monthLength(c, d.year, d.month) : 30) * SECONDS_PER_DAY
  const steps: [string, number][] = [['+1 day', SECONDS_PER_DAY], ['+3 days', 3 * SECONDS_PER_DAY], ['+1 week', week], ['+1 month', month]]
  const tod = value != null ? value % SECONDS_PER_DAY : clockOf(char).sec
  return (
    <div className="q-deadline">
      <div className="row wrap" style={{ alignItems: 'center' }}>
        <b className={value != null && value <= now ? 'bad-text' : ''}>{value != null ? deadlineText(char, reg, value) : 'No deadline'}</b>
        {value != null && <span className="muted small">{untilText(value - now)}</span>}
        {value != null && <button className="linkish small" onClick={() => onChange(undefined)}>Clear</button>}
      </div>
      <div className="row wrap mt" style={{ alignItems: 'center' }}>
        {steps.map(([l, s]) => <button key={l} onClick={() => onChange(now + s)}>{l}</button>)}
        <span className="q-custom">+<input type="number" min={1} value={n} onChange={(e) => setN(Math.max(1, +e.target.value || 1))} />
          <select value={unit} onChange={(e) => setUnit(+e.target.value)}>
            <option value={3600}>hours</option><option value={SECONDS_PER_DAY}>days</option><option value={week}>weeks</option><option value={month}>months</option>
          </select><button onClick={() => onChange(now + n * unit)}>Set</button></span>
        <button className={cal ? 'on' : ''} onClick={() => setCal(!cal)}>📅 Pick a day</button>
        {value != null && <label className="q-time">at <input type="time" value={timeText(tod)} onChange={(e) => {
          const [h, mi] = e.target.value.split(':').map(Number); if (!Number.isFinite(h)) return
          onChange(Math.floor(value / SECONDS_PER_DAY) * SECONDS_PER_DAY + (h * 60 + (mi || 0)) * 60)
        }} /></label>}
      </div>
      {cal && <CalendarView char={char} reg={reg} marks={questMarks(char)} selected={value != null ? Math.floor(value / SECONDS_PER_DAY) : undefined}
        onPick={(gd) => onChange(gd * SECONDS_PER_DAY + tod)} />}
    </div>
  )
}

/** Notes → Quests: the list and the quest you're editing. */
export function QuestsTab({ char, update, reg, openId, setOpenId }: { char: Character; update: Up; reg: Registry; openId?: string; setOpenId: (id?: string) => void }) {
  const quests = char.quests ?? []
  const [show, setShow] = useState<Quest['status']>('active')
  const [sure, setSure] = useState(false)
  const now = nowOf(char)
  const setQ = (id: string, p: Partial<Quest>) => update((c) => ({ ...c, quests: (c.quests ?? []).map((q) => (q.id === id ? { ...q, ...p } : q)) }))
  const add = () => { const q: Quest = { id: qid(), name: '', objectives: [], status: 'active' }; update((c) => ({ ...c, quests: [q, ...(c.quests ?? [])] })); setShow('active'); setOpenId(q.id) }
  const q = quests.find((x) => x.id === openId)
  const end = (x: Quest, status: Quest['status']) => {
    setQ(x.id, { status, pinned: false, endedAt: nowOf(char) })
    endNotices.say.add(`Quest ${STATUS[status].toLowerCase()}: ${x.name || 'Untitled quest'}`)
  }
  const list = quests.filter((x) => x.status === show)
  const count = (s: Quest['status']) => quests.filter((x) => x.status === s).length
  return (
    <div className="quests">
      <div className="q-list">
        <div className="row" style={{ alignItems: 'center' }}>
          <span className="seg">{(['active', 'done', 'failed', 'abandoned'] as const).map((s) => <button key={s} className={show === s ? 'on' : ''} onClick={() => setShow(s)}>{STATUS[s]} ({count(s)})</button>)}</span>
          <button className="primary" onClick={add}>+ Quest</button>
        </div>
        {list.length === 0 && <p className="muted small">No {STATUS[show].toLowerCase()} quests.</p>}
        {list.map((x) => (
          <button key={x.id} className={`q-item ${x.id === openId ? 'on' : ''}`} onClick={() => { setOpenId(x.id); setSure(false) }}>
            <b>{x.pinned ? '📌 ' : ''}{x.name || 'Untitled quest'}</b>
            {x.destination && <small className="muted">→ {x.destination}</small>}
            {x.deadline != null && x.status === 'active' && <small className={x.deadline <= now ? 'bad-text' : 'muted'}>{untilText(x.deadline - now)}</small>}
          </button>
        ))}
      </div>
      {q ? (
        <div className="q-edit">
          <div className="row" style={{ alignItems: 'center' }}>
            <input className="q-name" placeholder="Quest name" value={q.name} onChange={(e) => setQ(q.id, { name: e.target.value })} />
            <button className={q.pinned ? 'on' : ''} onClick={() => setQ(q.id, { pinned: !q.pinned })} title="Show it down the left side">📌 {q.pinned ? 'Pinned' : 'Pin'}</button>
          </div>
          {q.status !== 'active' && <div className={`q-ended ${q.status}`}>
            <b>{STATUS[q.status]}</b>{q.endedAt != null && <span className="muted small"> · {deadlineText(char, reg, q.endedAt)}</span>}
            {q.status !== 'done' && <label>Why<input value={q.endReason ?? ''} placeholder={q.status === 'failed' ? 'What went wrong (optional)' : 'Why you gave it up (optional)'} onChange={(e) => setQ(q.id, { endReason: e.target.value })} /></label>}
          </div>}
          <div className="q-fields">
            <label>Given by<input value={q.giver ?? ''} onChange={(e) => setQ(q.id, { giver: e.target.value })} /></label>
            <label>Where they are<input value={q.giverLocation ?? ''} onChange={(e) => setQ(q.id, { giverLocation: e.target.value })} /></label>
            <label>Destination<input value={q.destination ?? ''} onChange={(e) => setQ(q.id, { destination: e.target.value })} placeholder="Where the objective is" /></label>
            <label>Reward<input value={q.reward ?? ''} onChange={(e) => setQ(q.id, { reward: e.target.value })} /></label>
          </div>
          <span className="field-label">Deadline</span>
          <DeadlinePicker char={char} reg={reg} value={q.deadline} onChange={(deadline) => setQ(q.id, { deadline, overdueNoted: false })} />
          <span className="field-label mt">Objectives</span>
          <div className="q-objs">
            {q.objectives.map((o, i) => (
              <div key={o.id} className={`q-obj ${o.done ? 'done' : ''}`}>
                <button type="button" className={`act-box ${o.done ? 'on' : ''}`} aria-pressed={!!o.done} onClick={() => setQ(q.id, { objectives: q.objectives.map((y) => (y.id === o.id ? { ...y, done: !y.done } : y)) })} />
                <input value={o.text} placeholder={`Objective ${i + 1}`} onChange={(e) => setQ(q.id, { objectives: q.objectives.map((y) => (y.id === o.id ? { ...y, text: e.target.value } : y)) })} />
                <button className="linkish" onClick={() => setQ(q.id, { objectives: q.objectives.filter((y) => y.id !== o.id) })} aria-label="Remove">✕</button>
              </div>
            ))}
            <button onClick={() => setQ(q.id, { objectives: [...q.objectives, { id: qid(), text: '' }] })}>+ Objective</button>
          </div>
          <span className="field-label mt">Details</span>
          <div className="rich-field"><RichEditor id={q.id} value={q.description ?? ''} minRows={5} placeholder="What you know about it" onChange={(v) => setQ(q.id, { description: v })} /></div>
          <div className="row mt">
            {q.status === 'active' ? <>
              <button className="primary" onClick={() => end(q, 'done')}>✓ Completed</button>
              <button onClick={() => end(q, 'failed')}>✕ Failed</button>
              <button onClick={() => end(q, 'abandoned')}>Abandon</button>
            </> : <button onClick={() => setQ(q.id, { status: 'active', endedAt: undefined })}>Make it active again</button>}
            <span style={{ flex: 1 }} />
            <button className="danger" onClick={() => { if (!sure) { setSure(true); return } update((c) => ({ ...c, quests: (c.quests ?? []).filter((x) => x.id !== q.id) })); setOpenId(undefined); setSure(false) }}>{sure ? 'Delete it for good?' : 'Delete'}</button>
          </div>
        </div>
      ) : <div className="q-edit muted small">Pick a quest, or add one.</div>}
    </div>
  )
}

/** Top left: how many quests, the full list when open, and pinned quests underneath. */
export function QuestOverlay({ char, update, onOpen }: { char: Character; update: Up; reg: Registry; onOpen: (id?: string) => void }) {
  const [open, setOpen] = useState(false)
  const now = nowOf(char)
  const active = (char.quests ?? []).filter((q) => q.status === 'active')
  const pinned = active.filter((q) => q.pinned)
  // a deadline passing: say so once (the quest isn't failed for you)
  const due = active.filter((q) => q.deadline != null && q.deadline <= now && !q.overdueNoted).map((q) => q.id).join(',')
  useEffect(() => {
    if (!due) return
    update((c) => ({ ...c, quests: (c.quests ?? []).map((q) => {
      if (q.status !== 'active' || q.deadline == null || q.deadline > nowOf(c) || q.overdueNoted) return q
      endNotices.say.add(`Quest deadline passed: ${q.name || 'Untitled quest'}`)
      return { ...q, overdueNoted: true }
    }) }))
  }, [due]) // eslint-disable-line react-hooks/exhaustive-deps
  const [hidePins, setHidePins] = useState(false)
  return (
    <div className="q-overlay">
      <button className="q-badge" onClick={() => setOpen(!open)} aria-expanded={open} title="Your quests">📜 Quests <b>{active.length}</b> <span className="muted">{open ? '▴' : '▾'}</span></button>
      {open && <div className="q-pop">
        {active.length === 0 && <p className="muted small">No active quests.</p>}
        {active.map((q) => (
          <div key={q.id} className="q-pop-row">
            <button className="linkish" onClick={() => onOpen(q.id)}>{q.name || 'Untitled quest'}</button>
            {q.deadline != null && <small className={q.deadline <= now ? 'bad-text' : 'muted'}>{untilText(q.deadline - now)}</small>}
            <button className={`q-pin ${q.pinned ? 'on' : ''}`} title={q.pinned ? 'Unpin' : 'Pin'} onClick={() => update((c) => ({ ...c, quests: (c.quests ?? []).map((x) => (x.id === q.id ? { ...x, pinned: !x.pinned } : x)) }))}>📌</button>
          </div>
        ))}
        <button className="small mt" onClick={() => onOpen()}>Open the Quests tab</button>
      </div>}
      {pinned.length > 0 && <button className="q-hide" onClick={() => setHidePins(!hidePins)} title={hidePins ? 'Show your pinned quests' : 'Hide your pinned quests, to reach what they cover'}>{hidePins ? `📌 Show pinned (${pinned.length})` : '📌 Hide pinned'}</button>}
      {!hidePins && pinned.map((q) => {
        const nx = nextObjective(q)
        return (
          <button key={q.id} className="q-card" onClick={() => onOpen(q.id)}>
            <b>{q.name || 'Untitled quest'}</b>
            {q.destination && <span className="small">→ {q.destination}</span>}
            {q.deadline != null && <span className={`small ${q.deadline <= now ? 'bad-text' : 'muted'}`}>⏳ {untilText(q.deadline - now)}</span>}
            {nx && <span className="small q-next">▸ {nx.text}</span>}
          </button>
        )
      })}
    </div>
  )
}
