import type React from 'react'
import { useEffect, useRef, useState } from 'react'
import { clockOf, nowOf } from '../engine/clock'
import { dateText, monthLength, SECONDS_PER_DAY, timeText } from '../engine/calendar'
import { endNotices } from '../engine/timed'
import { projectsOf, setProject } from '../engine/projects'
import { ProjectCard } from './Projects'
import type { Character, Quest, Registry } from '../engine/types'
import { CalendarView, calOf, untilText, type CalMark } from './CalendarView'
import { Icon } from './Icon'
import { AccessCtx } from './access'
import { RichEditor } from './RichEditor'
import { QuestLine } from './QuestLine'
import { ledOf, linksOf, loopLinks, reqOf } from '../engine/questLinks'
import { BASE_TAGS, PARTY_TAGS, tagsAs, type QuestKind } from '../engine/questKinds'

type Up = (f: (c: Character) => Character) => void
const qid = () => `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
const STATUS: Record<Quest['status'], string> = { active: 'Active', done: 'Completed', failed: 'Failed', abandoned: 'Abandoned' }
const nextObjective = (q: Quest) => q.objectives.find((o) => !o.done && o.text.trim())
const objCount = (q: Quest) => { const os = q.objectives.filter((o) => o.text.trim()); return os.length ? `${os.filter((o) => o.done).length}/${os.length} objectives` : '' }
const tagsOf = (c: Character) => [...BASE_TAGS, ...(c.questTags ?? []).filter((t) => !BASE_TAGS.some((b) => b.name === t.name))]
const childrenOf = (qs: Quest[], id: string) => qs.filter((x) => reqOf(x).includes(id))
/** this quest and everything under it (a quest can't go inside itself) */
const familyOf = (qs: Quest[], id: string): Set<string> => { const out = new Set([id]); let more = true; while (more) { more = false; for (const x of qs) if (!out.has(x.id) && linksOf(x).some((l) => out.has(l.id))) { out.add(x.id); more = true } } return out }
function TagChips({ char, tags }: { char: Character; tags?: string[] }) {
  if (!tags?.length) return null
  const all = tagsOf(char)
  return <span className="q-tags">{tags.map((t) => <span key={t} className="q-tag" style={{ '--tag': all.find((x) => x.name === t)?.color ?? '#9aa0ab' } as React.CSSProperties}>{t}</span>)}</span>
}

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

/** What this player may do with the party's quests. */
export interface QuestRights { add: boolean; edit: (id: string) => boolean; complete: (id: string) => boolean }

/** Notes → Quests: the list and the quest you're editing. */
export function QuestsTab({ char, update, reg, openId, setOpenId, shared, kind }: {
  char: Character; update: Up; reg: Registry; openId?: string; setOpenId: (id?: string) => void
  /** the party's quests, on a stand-in character: with what the player may do, and `time` = party time is on, so they can have deadlines */
  shared?: QuestRights & { time: boolean; /** the DM can start one hidden */ hides?: boolean; /** changes are on their way online */ saving?: boolean; /** what a new one starts with */ start?: Partial<Quest>
    /** in a player's own list, which are only theirs and not kept with the campaign */ own?: (id: string) => boolean
    /** who can see it, when that isn't everyone */ only?: (q: Quest) => string | undefined; /** more to say about the open one */ about?: (q: Quest) => React.ReactNode; /** what it pays */ rewards?: (q: Quest) => React.ReactNode }
  /** the party's quests are only main or side, and a player's own only personal. Unset: any of them */
  kind?: QuestKind
}) {
  const edit = !shared || (!!openId && shared.edit(openId)), complete = !shared || (!!openId && shared.complete(openId)), adds = shared?.add ?? true, timed = shared?.time ?? true
  const quests = char.quests ?? []
  const [show, setShow] = useState<Quest['status']>('active')
  const [sure, setSure] = useState(false)
  const now = nowOf(char)
  const setQ = (id: string, p: Partial<Quest>) => update((c) => ({ ...c, quests: (c.quests ?? []).map((q) => (q.id === id ? { ...q, ...p } : q)) }))
  const add = (hidden?: boolean) => { const q: Quest = { id: qid(), name: '', objectives: [], status: 'active', ...(kind && { tags: tagsAs({} as Quest, kind) }), ...(hidden && { hidden }), ...shared?.start }; update((c) => ({ ...c, quests: [q, ...(c.quests ?? [])] })); setShow('active'); setOpenId(q.id) }
  const q = quests.find((x) => x.id === openId)
  const end = (x: Quest, status: Quest['status']) => {
    if (status === 'done' && !forceDone && childrenOf(quests, x.id).some((y) => y.status !== 'done')) { setForceDone(true); return }
    setForceDone(false)
    setQ(x.id, { status, pinned: false, endedAt: timed ? nowOf(char) : undefined })
    if (!shared || shared.own?.(x.id)) endNotices.say.add(`Quest ${STATUS[status].toLowerCase()}: ${x.name || 'Untitled quest'}`)
  }
  const [tagFilter, setTagFilter] = useState<string[]>([])
  const inUse = new Set(quests.flatMap((x) => x.tags ?? []))
  const canTag = (t: string) => !kind || (kind === 'party' ? t !== 'Personal' : !BASE_TAGS.some((b) => b.name === t))
  const [newTag, setNewTag] = useState({ name: '', color: '#3f9d63' })
  const [forceDone, setForceDone] = useState(false)
  const [line, setLine] = useState<{ focus?: string } | null>(null)
  /** quests that came (in the end) out of this one: picking one of them as "led from" would make a loop */
  const setLinks = (id: string, links: { id: string; required?: boolean }[]) => setQ(id, { links, parent: undefined, ledFrom: undefined })
  const nameOf = (id: string) => quests.find((x) => x.id === id)?.name || 'Untitled quest'
  const list = quests.filter((x) => x.status === show && (!tagFilter.length || (x.tags ?? []).some((t) => tagFilter.includes(t))))
  const inList = new Set(list.map((x) => x.id))
  const progress = (x: Quest) => { const ch = childrenOf(quests, x.id); return ch.length ? `${ch.filter((y) => y.status === 'done').length} of ${ch.length} done` : '' }
  const tree = (x: Quest, depth: number): React.ReactNode[] => shown.has(x.id) ? [] : (shown.add(x.id), [
    <button key={x.id} className={`q-item ${x.id === openId ? 'on' : ''}`} style={{ marginLeft: `${depth * 1.1}rem` }} onClick={() => { setOpenId(x.id); setSure(false); setForceDone(false) }}>
      <b>{depth ? '↳ ' : ''}{x.pinned ? '📌 ' : ''}{x.name || 'Untitled quest'}</b>
      <span className="q-item-meta">{shared?.only?.(x) && <small className="q-only">{shared.only(x)}</small>}<TagChips char={char} tags={x.tags} />{objCount(x) && <small className="muted">{objCount(x)}</small>}{progress(x) && <small className="muted">{objCount(x) ? "· " : ""}part quests {progress(x)}</small>}</span>
      {x.status === 'active' && nextObjective(x) && <small className="q-next">▸ {nextObjective(x)!.text}</small>}
      {x.destination && <small className="muted">→ {x.destination}</small>}
      {timed && x.deadline != null && x.status === 'active' && <small className={x.deadline <= now ? 'bad-text' : 'muted'}>{untilText(x.deadline - now)}</small>}
    </button>,
    // a quest that's part of several shows under the first of them in the list
    ...childrenOf(quests, x.id).filter((y) => inList.has(y.id) && !loops.has(`${y.id}>${x.id}`) && reqOf(y).find((p) => inList.has(p) && !loops.has(`${y.id}>${p}`)) === x.id).flatMap((y) => tree(y, depth + 1)),
  ])
  const loops = loopLinks(quests)
  // the nesting ignores links that close a loop, and each quest shows once
  const shown = new Set<string>()
  const roots = list.filter((x) => !reqOf(x).some((p) => inList.has(p) && !loops.has(`${x.id}>${p}`)))
  const count = (s: Quest['status']) => quests.filter((x) => x.status === s).length
  return (
    <div className="quests">
      <div className="q-list">
        <div className="row" style={{ alignItems: 'center' }}>
          <span className="seg">{(['active', 'done', 'failed', 'abandoned'] as const).map((s) => <button key={s} className={show === s ? 'on' : ''} onClick={() => setShow(s)}>{STATUS[s]} ({count(s)})</button>)}</span>
          <button onClick={() => setLine({})} title="All your quests and how they link">🗺 Questlines</button>
          {shared?.saving !== undefined && <span className={`muted small q-saving ${shared.saving ? '' : 'off'}`} role="status">{shared.saving && 'Saving…'}</span>}
          {shared?.hides && <button onClick={() => add(true)}>+ Hidden quest</button>}
          {adds && <button className="primary" onClick={() => add()}>+ Quest</button>}
        </div>
        {list.length === 0 && <p className="muted small">No {STATUS[show].toLowerCase()} quests.</p>}
        <div className="q-filter">{tagsOf(char).filter((t) => canTag(t.name) || (inUse.has(t.name) && !(kind === 'personal' && t.name === 'Personal'))).map((t) => <button key={t.name} className={`q-tag-btn ${tagFilter.includes(t.name) ? 'on' : ''}`} style={{ '--tag': t.color } as React.CSSProperties}
          onClick={() => setTagFilter(tagFilter.includes(t.name) ? tagFilter.filter((x) => x !== t.name) : [...tagFilter, t.name])}>{t.name}</button>)}
          {tagFilter.length > 0 && <button className="linkish small" onClick={() => setTagFilter([])}>All tags</button>}</div>
        {roots.flatMap((x) => tree(x, 0))}
        {list.filter((x) => !shown.has(x.id)).flatMap((x) => tree(x, 0))}
      </div>
      {q ? (
        <Rights shared={shared && !shared.own?.(q.id) ? { edit, complete } : undefined}><div className="q-edit">
          <div className="row" style={{ alignItems: 'center' }}>
            <input className="q-name" placeholder="Quest name" value={q.name} onChange={(e) => setQ(q.id, { name: e.target.value })} />
            <button className={q.pinned ? 'on' : ''} onClick={() => setQ(q.id, { pinned: !q.pinned })} title="Show it down the left side">📌 {q.pinned ? 'Pinned' : 'Pin'}</button>
          </div>
          {q.status !== 'active' && <div className={`q-ended ${q.status}`}>
            <b>{STATUS[q.status]}</b>{q.endedAt != null && <span className="muted small"> · {deadlineText(char, reg, q.endedAt)}</span>}
            {q.status !== 'done' && <label>Why<input value={q.endReason ?? ''} placeholder={q.status === 'failed' ? 'What went wrong (optional)' : 'Why you gave it up (optional)'} onChange={(e) => setQ(q.id, { endReason: e.target.value })} /></label>}
          </div>}
          {shared?.about?.(q)}
          {q.status === 'done' && !q.rewards?.given && shared?.rewards?.(q)}
          <div className="q-fields">
            <label>Given by<input value={q.giver ?? ''} onChange={(e) => setQ(q.id, { giver: e.target.value })} /></label>
            <label>Where they are<input value={q.giverLocation ?? ''} onChange={(e) => setQ(q.id, { giverLocation: e.target.value })} /></label>
            <label>Destination<input value={q.destination ?? ''} onChange={(e) => setQ(q.id, { destination: e.target.value })} placeholder="Where the objective is" /></label>
            <label>Reward<input value={q.reward ?? ''} onChange={(e) => setQ(q.id, { reward: e.target.value })} /></label>
          </div>
          <div className="q-fields">
            <div><span className="field-label">Tags</span>
              <div className="q-filter">{tagsOf(char).filter((t) => canTag(t.name) || (q.tags?.includes(t.name) && t.name !== 'Personal')).map((t) => { const on = (q.tags ?? []).includes(t.name); return <button key={t.name} className={`q-tag-btn ${on ? 'on' : ''}`} style={{ '--tag': t.color } as React.CSSProperties}
                onClick={() => setQ(q.id, { tags: kind === 'party' && PARTY_TAGS.includes(t.name) ? tagsAs(q, 'party', t.name) : on ? (q.tags ?? []).filter((x) => x !== t.name) : [...(q.tags ?? []), t.name] })}>{t.name}</button> })}
                <span className="q-newtag"><input placeholder="New tag" value={newTag.name} onChange={(e) => setNewTag({ ...newTag, name: e.target.value })} />
                  <input type="color" value={newTag.color} onChange={(e) => setNewTag({ ...newTag, color: e.target.value })} />
                  <button disabled={!newTag.name.trim() || !canTag(newTag.name.trim())} onClick={() => { const name = newTag.name.trim(); update((c) => ({ ...c, questTags: [...(c.questTags ?? []).filter((t) => t.name !== name), { name, color: newTag.color }], quests: (c.quests ?? []).map((x) => (x.id === q.id && !(x.tags ?? []).includes(name) ? { ...x, tags: [...(x.tags ?? []), name] } : x)) })); setNewTag({ ...newTag, name: '' }) }}>Add</button></span>
              </div></div>
          </div>
          <div className="q-led">
            <span className="field-label">Linked to</span>
            <div className="q-links">
              {linksOf(q).filter((l) => !shared || quests.some((x) => x.id === l.id)).map((l) => <span key={l.id} className="q-link">
                <button className="linkish" onClick={() => setOpenId(l.id)}>{nameOf(l.id)}</button>
                <label className="q-req" title="Ticked: this quest must be completed before that one can be (it's part of it). Unticked: this quest led on from that one.">
                  <input type="checkbox" checked={!!l.required} onChange={(e) => setLinks(q.id, linksOf(q).map((x) => (x.id === l.id ? { id: x.id, required: e.target.checked || undefined } : x)))} />needed to complete it</label>
                {familyOf(quests, q.id).has(l.id) && <span className="bad-text small" title="Following the links from here comes back round to this quest. Remove one of the links in the loop.">⚠ makes a loop</span>}
                <button className="linkish" aria-label="Remove link" onClick={() => setLinks(q.id, linksOf(q).filter((x) => x.id !== l.id))}>✕</button></span>)}
              <select value="" onChange={(e) => { if (e.target.value) setLinks(q.id, [...linksOf(q), { id: e.target.value }]) }}>
                <option value="">+ Link to a quest…</option>
                {(() => { const bad = familyOf(quests, q.id); return quests.filter((x) => !bad.has(x.id) && !linksOf(q).some((l) => l.id === x.id)).map((x) => <option key={x.id} value={x.id}>{x.name || 'Untitled quest'} ({STATUS[x.status].toLowerCase()})</option>) })()}
              </select>
            </div>
            {quests.some((x) => ledOf(x).includes(q.id)) && <><span className="field-label">Led to</span>
              <div className="q-filter">{quests.filter((x) => ledOf(x).includes(q.id)).map((x) => <button key={x.id} className="linkish q-link" onClick={() => setOpenId(x.id)}>{x.name || 'Untitled quest'}</button>)}</div></>}
            <button className="small" style={{ alignSelf: 'flex-start' }} onClick={() => setLine({ focus: q.id })}>🗺 Show its questline</button>
          </div>
          {childrenOf(quests, q.id).length > 0 && <div className="q-children"><span className="field-label">Part quests · {progress(q)}</span>
            {childrenOf(quests, q.id).map((y) => <button key={y.id} className="linkish" onClick={() => setOpenId(y.id)}>{y.status === 'done' ? '✓' : y.status === 'active' ? '○' : '✕'} {y.name || 'Untitled quest'}</button>)}</div>}
          <span className="field-label">Deadline</span>
          {!timed ? <p className="muted small">Party quests can have deadlines while party time is on.</p>
            : edit ? <DeadlinePicker char={char} reg={reg} value={q.deadline} onChange={(deadline) => setQ(q.id, { deadline, overdueNoted: false })} />
            : <p>{q.deadline != null ? `${deadlineText(char, reg, q.deadline)} (${untilText(q.deadline - now)})` : 'None'}</p>}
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
          {(q.status !== 'done' || q.rewards?.given) && shared?.rewards?.(q)}
          {forceDone && <p className="warn small">Its part quests aren't all completed yet: {childrenOf(quests, q.id).filter((y) => y.status !== 'done').map((y) => y.name || 'Untitled quest').join(', ')}.</p>}
          {(edit || complete) && <div className="row mt">
            {complete && (q.status === 'active' ? <>
              <button className="primary" onClick={() => end(q, 'done')}>{forceDone ? 'Complete anyway' : '✓ Completed'}</button>
              <button onClick={() => end(q, 'failed')}>✕ Failed</button>
              <button onClick={() => end(q, 'abandoned')}>Abandon</button>
            </> : <button onClick={() => setQ(q.id, { status: 'active', endedAt: undefined })}>Make it active again</button>)}
            <span style={{ flex: 1 }} />
            {edit && <button className="danger" onClick={() => { if (!sure) { setSure(true); return } update((c) => ({ ...c, quests: (c.quests ?? []).filter((x) => x.id !== q.id).map((x) => (linksOf(x).some((l) => l.id === q.id) ? { ...x, parent: undefined, ledFrom: undefined, links: linksOf(x).filter((l) => l.id !== q.id) } : x)) })); setOpenId(undefined); setSure(false) }}>{sure ? 'Delete it for good?' : 'Delete'}</button>}
          </div>}
        </div></Rights>
      ) : <div className="q-edit muted small">{adds ? 'Pick a quest, or add one.' : 'Pick a quest.'}</div>}
      {line && <QuestLine quests={quests} focus={line.focus} tagColor={(t) => tagsOf(char).find((x) => x.name === t)?.color ?? '#9aa0ab'} onOpen={(id) => { setOpenId(id); setShow(quests.find((x) => x.id === id)?.status ?? 'active') }} onClose={() => setLine(null)} setLinks={setLinks} canLink={(id, to) => !familyOf(quests, id).has(to)} />}
    </div>
  )
}

/** A party quest, with what the player can't change switched off. */
function Rights({ shared, children }: { shared?: { edit: boolean; complete: boolean }; children: React.ReactNode }) {
  if (!shared) return children
  return <AccessCtx.Provider value={{ readOnly: !shared.edit, hidden: [] }}><div className={`q-shared ${shared.edit ? '' : 'q-looking'} ${shared.complete ? 'q-ticks' : 'q-fixed'}`}>{children}</div></AccessCtx.Provider>
}

/** Top left: how many quests, with the pinned ones underneath, or all the current ones when open. */
export function QuestOverlay({ char, update, reg, onOpen, onProject, party }: {
  char: Character; update: Up; reg: Registry; onOpen: (id?: string, party?: boolean) => void; onProject: (id: string) => void
  /** the party's quests, on a stand-in character */
  party?: { char: Character; update: Up; time: boolean }
}) {
  const now = nowOf(char)
  const active = (char.quests ?? []).filter((q) => q.status === 'active')
  const partyActive = (party?.char.quests ?? []).filter((q) => q.status === 'active')
  const current = [...partyActive.map((q) => ({ q, of: party!, shared: true })), ...active.map((q) => ({ q, of: { char, update, time: true }, shared: false }))]
  const pinned = current.filter(({ q }) => q.pinned)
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
  const projects = projectsOf(char).filter((p) => p.pinned && !p.finished), pins = pinned.length + projects.length
  const [hidePins, setHidePins] = useState(false), [opened, setOpened] = useState(false), open = opened && current.length > 0
  const cards = open ? [...pinned, ...current.filter(({ q }) => !q.pinned)] : hidePins ? [] : pinned
  const pin = (id: string, up: Up, pinned: boolean) => up((c) => ({ ...c, quests: (c.quests ?? []).map((x) => (x.id === id ? { ...x, pinned } : x)) }))
  // the jukebox sits to the right of the badge, and opens beside the cards
  const badge = useRef<HTMLButtonElement>(null), cardsShown = open || (pins > 0 && !hidePins)
  useEffect(() => {
    const el = badge.current!, root = document.documentElement.style
    const set = () => { root.setProperty('--quests', `${el.parentElement!.offsetLeft + el.offsetWidth}px`); if (cardsShown) root.setProperty('--pins', `${el.parentElement!.offsetWidth - el.offsetWidth}px`); else root.removeProperty('--pins') }
    const size = new ResizeObserver(set)
    size.observe(el); set()
    return () => { size.disconnect(); root.removeProperty('--quests'); root.removeProperty('--pins') }
  }, [cardsShown])
  return (
    <div className="q-overlay">
      <button ref={badge} className="q-badge" onClick={() => (current.length ? setOpened(!open) : onOpen())} aria-expanded={current.length ? open : undefined} title={current.length ? undefined : 'Open the Quests tab'}>
        <Icon name="quests" /> Quests <b>{current.length}</b>{current.length > 0 && <span className="muted"> {open ? '▴' : '▾'}</span>}</button>
      {pins > 0 && !open && <button className="q-hide" onClick={() => setHidePins(!hidePins)} aria-expanded={!hidePins} aria-label="Pinned" title={hidePins ? 'Show what you pinned' : 'Hide what you pinned'}>📌<span className="muted"> {hidePins ? '▾' : '▴'}</span></button>}
      {cards.map(({ q, of, shared }) => {
        const nx = nextObjective(q), partys = shared && !q.for
        return (
          <div key={`${shared}${q.id}`} className="q-card" role="button" tabIndex={0} onClick={() => onOpen(q.id, partys)} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(q.id, partys) }}>
            <button className="q-unpin linkish" onClick={(e) => { e.stopPropagation(); pin(q.id, of.update, !q.pinned) }} title={q.pinned ? 'Unpin' : 'Pin'} aria-label={q.pinned ? 'Unpin' : 'Pin'}>{q.pinned ? '✕' : '📌'}</button>
            <b>{q.name || 'Untitled quest'}</b>{partys && <small className="muted">Party quest</small>}
            <span className="q-item-meta"><TagChips char={of.char} tags={q.tags} />{objCount(q) && <small className="muted">{objCount(q)}</small>}</span>
            {q.destination && <span className="small">→ {q.destination}</span>}
            {of.time && q.deadline != null && <span className={`small ${q.deadline <= now ? 'bad-text' : 'muted'}`}>⏳ {untilText(q.deadline - now)}</span>}
            {(of.char.quests ?? []).filter((y) => reqOf(y).includes(q.id) && y.status === 'active').slice(0, 3).map((y) => <span key={y.id} className="small q-next">▸ {y.name || 'Untitled quest'}</span>)}
            {nx && <span className="small q-next">▸ {nx.text}</span>}
          </div>
        )
      })}
      {(open || !hidePins) && projects.map((p) => (
        <div key={p.id} className="q-card" role="button" tabIndex={0} onClick={() => onProject(p.id)} onKeyDown={(e) => { if (e.key === 'Enter') onProject(p.id) }}>
          <button className="q-unpin linkish" onClick={(e) => { e.stopPropagation(); update((c) => setProject(c, p.id, (x) => ({ ...x, pinned: undefined }), reg)) }} title="Unpin" aria-label="Unpin">✕</button>
          <b>{p.name || 'Untitled project'}</b><ProjectCard {...{ char, reg }} project={p} />
        </div>
      ))}
    </div>
  )
}
