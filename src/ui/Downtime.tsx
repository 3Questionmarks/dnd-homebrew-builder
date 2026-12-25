import { useEffect, useState } from 'react'
import { absDay, dateText, fromAbs, SECONDS_PER_DAY, type Calendar } from '../engine/calendar'
import { nowOf } from '../engine/clock'
import { coinsFor, formatCp, walletCp } from '../engine/coins'
import { dayCost, dropLog, endDays, goDays, lastPage, lastsFor, logOf, noteDay, planDays, rationsOf } from '../engine/downtime'
import { autoPickFood } from '../engine/foods'
import { foodNeed } from '../engine/needs'
import { downtimeHours, projectsOf } from '../engine/projects'
import { settingsOf } from '../engine/settings'
import type { Character, DowntimeLog, DowntimePlan, Registry } from '../engine/types'
import { useCampaigns, type Campaign } from '../online/campaigns'
import { moveGold } from '../online/party'
import { inReach, isMine, isOurs, may, placeName, stashOf } from '../online/stash'
import { dismissNews, useRestNews } from '../online/time'
import { ask } from './Ask'
import { DateInputs, type GameDate } from './DateInputs'
import { Card } from './Rest'
import { asHtml, plainText, RichEditor } from './RichEditor'
import type { PartyFood } from './RestPanel'
import { fitWork, WorkPicker } from './Projects'
import { useTask } from './useTask'

// Downtime: how long, what a character does for rest and food, and a page of notes for each day. Taken with the others
// it goes along like a rest (Rest.tsx); on their own, players go through it here.

type Update = (fn: (c: Character) => Character) => void
export const daysText = (n: number) => `${n} day${n === 1 ? '' : 's'}`
const MAX = 3650

/** So many days or weeks, or until a date. `first`: the calendar's day the adventure began on, `day`: how many have gone since. */
export function DaysPicker({ when, days, setDays }: { when?: { cal: Calendar; first: number; day: number }; days: number; setDays: (n: number) => void }) {
  const [unit, setUnit] = useState<1 | 7 | 'date'>(1), [date, setDate] = useState<GameDate>()
  const at = (n: number): GameDate => { const d = fromAbs(when!.cal, when!.first + when!.day + n); return { year: d.year, month: d.month, day: d.day } }
  const until = (d: GameDate) => { setDate(d); setDays(absDay(when!.cal, d.year, d.month, d.day) - when!.first - when!.day) }
  const pick = (u: typeof unit) => { setUnit(u); if (u === 'date') setDate(at(Math.max(1, days))); else setDays(Math.max(1, Math.round(days / u)) * u) }
  return (
    <div className="dt-length">
      <div className="seg">{([[1, 'Days'], [7, 'Weeks'], ...(when ? [['date', 'Until a date']] : [])] as [typeof unit, string][]).map(([u, l]) => <button type="button" key={u} className={unit === u ? 'on' : ''} aria-pressed={unit === u} onClick={() => pick(u)}>{l}</button>)}</div>
      {unit === 'date' ? <DateInputs cal={when!.cal} date={date!} set={until} />
        : <input type="number" aria-label={unit === 1 ? 'How many days' : 'How many weeks'} min={1} max={Math.floor(MAX / unit)} value={days / unit} onChange={(e) => setDays(Math.min(Math.floor(MAX / unit), Math.max(1, Math.floor(+e.target.value || 1))) * unit)} />}
      {days < 1 ? <p className="warn-text small">That isn't after today.</p> : days > MAX ? <p className="warn-text small">Downtime can be {MAX.toLocaleString()} days at most.</p>
        : when && <p className="muted small">{unit === 'date' ? `${daysText(days)}.` : `Until ${dateText(when.cal, fromAbs(when.cal, when.first + when.day + days))}.`}</p>}
    </div>
  )
}
export const daysOk = (n: number) => n >= 1 && n <= MAX

/** The date of one of a character's days, counted from the adventure's first. */
export function whenOf(char: Character, reg: Registry) {
  const st = settingsOf(char, reg)
  return { cal: st.calendar, first: absDay(st.calendar, st.startDate.year, st.startDate.month, st.startDate.day), day: Math.floor(nowOf(char) / SECONDS_PER_DAY) }
}
function dayText(char: Character, reg: Registry, log: DowntimeLog, day: number) {
  const w = whenOf(char, reg)
  return dateText(w.cal, fromAbs(w.cal, w.first + Math.floor(log.from / SECONDS_PER_DAY) + day - 1))
}

/** Resting each night, where food comes from, and what's worked on. `left`: days still to go. */
function PlanForm({ char, update, reg, plan, set, left, fed, foods, campaign }: { char: Character; update?: Update; reg: Registry; plan: DowntimePlan; set: (p: DowntimePlan) => void; left: number; fed?: boolean; /** the party's, when it may be eaten */ foods?: PartyFood[]; campaign?: Campaign }) {
  const need = settingsOf(char, reg).options.foodRule === true ? foodNeed(char, reg) : 0, rations = rationsOf(reg), cost = need ? dayCost(char, reg) : 0
  const lasts = lastsFor(char, plan, reg, left), day = foods && partyDay(foods, need)
  const kinds: [DowntimePlan['food'], string][] = [['supplies', 'Your supplies'], ...(rations ? [['buy', 'Buy rations'] as [DowntimePlan['food'], string]] : []), ...(foods?.length ? [['party', "The party's food"] as [DowntimePlan['food'], string]] : []), ['provided', 'Provided'], ['none', 'None']]
  return (
    <>
      <div className="cast-line"><span>Nights</span><div className="seg">
        <button type="button" className={plan.rest ? 'on' : ''} aria-pressed={plan.rest} title="A Long Rest's recovery each night. It doesn't use up one of your limited Long Rests" onClick={() => set({ ...plan, rest: true })}>Rest each night</button>
        <button type="button" className={plan.rest ? '' : 'on'} aria-pressed={!plan.rest} onClick={() => set({ ...plan, rest: false })}>No rest</button></div></div>
      {need > 0 && (fed ? <p>Food is provided.</p> : <>
        <div className="cast-line"><span>Food</span><div className="cast-kinds">{kinds.map(([id, l]) => <button type="button" key={id} className={`role-chip ${plan.food === id ? 'on' : ''}`} aria-pressed={plan.food === id} onClick={() => set({ ...plan, food: id })}>{l}</button>)}</div></div>
        {plan.food === 'buy' && <p className="small">{formatCp(cost)} a day from your own coins, {formatCp(cost * left)} for {daysText(left)}. You have {formatCp(walletCp(char.currency))}.</p>}
        {plan.food === 'party' && <p className="small">{day!.lasts ? `${foods!.filter((f) => day!.pick[f.key]).map((f) => `${day!.pick[f.key]} × ${f.name}`).join(', ')} a day${day!.lasts < left ? `, enough for ${daysText(day!.lasts)}` : ''}` : "The party hasn't got a day's food for you."}</p>}
        {lasts !== undefined && <p className="warn-text small">{lasts ? `Your ${plan.food === 'buy' ? 'money' : 'food'} lasts ${lasts} of the ${daysText(left)}.` : `You haven't got ${plan.food === 'buy' ? "the money for a day's rations" : "a day's food"}.`}</p>}
        {plan.food === 'buy' && lasts !== undefined && campaign && <PartyGold campaign={campaign} char={char} short={cost * left - walletCp(char.currency)} />}
      </>)}
      {(update || projectsOf(char).length > 0) && <div className="cast-line work-line"><span>Projects</span><WorkPicker {...{ char, reg, update }} work={plan.work ?? []} set={(work) => set({ ...plan, work })} max={downtimeHours(char, reg, plan.rest)} days={left} /></div>}
    </>
  )
}
/** A day's food out of the party's, and how many days there's enough of it. */
function partyDay(foods: PartyFood[], need: number) {
  const pick = autoPickFood(foods.map((f) => ({ uid: f.key, food: f.food, qty: f.qty })), need), used = foods.filter((f) => pick[f.key]), value = used.reduce((n, f) => n + f.food * pick[f.key], 0)
  return { pick, value, lasts: value >= need && used.length ? Math.min(...used.map((f) => Math.floor(f.qty / pick[f.key]))) : 0 }
}
/** What's missing to buy food with, out of the party's gold. */
function PartyGold({ campaign: c, char, short }: { campaign: Campaign; char: Character; short: number }) {
  const t = useTask(), me = useCampaigns().ids[char.id]
  const from = stashOf(c).purses.filter((p) => inReach(c, p) && (may(c, 'gold_take') || isMine(c, p.carrier) || isOurs(c, p.carrier))).map((p) => ({ p, coins: coinsFor(p.coins, short) })).filter((x) => x.coins)
  if (short <= 0 || !me || !from.length) return null
  return <>{from.map(({ p, coins }) => <button type="button" key={p.carrier ?? p.base ?? ''} disabled={t.busy} onClick={() => void t.run(() => moveGold(c.id, { carrier: p.carrier, base: p.base }, [{ character: me, coins: coins! }]))}>Take {formatCp(walletCp(coins!))} from the party gold{p.carrier || p.base ? ` (${placeName(c, p)})` : ''}</button>)}
    {t.error && <p className="err small" role="alert">{t.error}</p>}</>
}

const planFrom = (char: Character, plan?: Partial<DowntimePlan>): DowntimePlan => ({ rest: true, food: 'supplies', ...char.downtime, ...plan })
const cleaned = (char: Character, reg: Registry, p: DowntimePlan, extra: Partial<DowntimePlan> = {}): DowntimePlan => { const work = fitWork(char, reg, p.work, downtimeHours(char, reg, p.rest)); return { rest: p.rest, food: p.food, ...(work ? { work } : {}), ...extra } }

/** What a player picks for downtime taken with the others. `done`: days that have gone by already. */
export function DowntimeChoices({ char, update, reg, campaign, total, done, fed, foods, plan: was, ready, onClose }: { char: Character; update: Update; reg: Registry; campaign?: Campaign; total: number; done: number; fed?: boolean; foods?: PartyFood[]; plan?: DowntimePlan | null
  ready: (p: DowntimePlan, food: { item: string; uid: string; n: number }[]) => Promise<unknown>; onClose: () => void }) {
  const [plan, setPlan] = useState(() => planFrom(char, was ?? undefined)), t = useTask(), left = total - done
  const go = async () => {
    const p = fed ? { ...plan, food: 'provided' as const } : plan, day = p.food === 'party' ? partyDay(foods ?? [], foodNeed(char, reg)) : undefined, lasts = lastsFor(char, p, reg, left)
    const food = day?.lasts ? foods!.filter((f) => day.pick[f.key]).map((f) => ({ item: f.item, uid: f.uid, n: day.pick[f.key] })) : []
    if (await t.run(() => ready(cleaned(char, reg, p, { ...(day ? { value: day.value } : {}), ...(lasts !== undefined ? { lasts: done + lasts } : {}) }), food))) onClose()
  }
  return (
    <Card title={`Downtime: ${done ? `${daysText(left)} left` : daysText(total)}`} onClose={onClose} onSubmit={() => void go()}>
      <PlanForm {...{ char, update, reg, plan, left, fed, foods, campaign }} set={setPlan} />
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      <div className="row"><button className="on" disabled={t.busy}>Ready</button><button type="button" onClick={onClose}>Cancel</button></div>
    </Card>
  )
}

/** Downtime on the player's own clock. */
export function SoloDowntime({ char, update, reg, onClose }: { char: Character; update: Update; reg: Registry; onClose: () => void }) {
  const [days, setDays] = useState(7), [plan, setPlan] = useState(() => planFrom(char)), ok = daysOk(days)
  const start = () => { if (!ok) return; const id = crypto.randomUUID(); update((c) => planDays(c, id, days, cleaned(c, reg, plan), reg)); onClose() }
  return (
    <Card title="Downtime" onClose={onClose} onSubmit={start}>
      <DaysPicker when={whenOf(char, reg)} days={days} setDays={setDays} />
      {ok && <PlanForm {...{ char, update, reg, plan }} set={setPlan} left={days} />}
      <div className="row"><button className="on" disabled={!ok}>Start</button><button type="button" onClick={onClose}>Cancel</button></div>
    </Card>
  )
}

/** Buttons that move downtime on. `go` with null = to its end. */
export function DayButtons({ left, busy, go }: { left: number; busy?: boolean; go: (days: number | null) => void }) {
  const [n, setN] = useState(3), some = Math.min(n, left)
  return <>
    <button className="on" disabled={busy} onClick={() => go(1)}>Next day</button>
    {left > 2 && <span className="dt-skip"><input type="number" aria-label="Days to skip" min={2} max={left} value={some} onChange={(e) => setN(Math.min(left, Math.max(1, Math.floor(+e.target.value || 1))))} /><button disabled={busy} onClick={() => go(some)}>Skip {daysText(some)}</button></span>}
    {left > 1 && <button disabled={busy} onClick={() => go(null)}>Finish</button>}
  </>
}

/** A page for each day. It stays on the one being written when time moves on. */
export function DowntimeNotes({ char, id, update, reg, onClose }: { char: Character; id: string; update: Update; reg: Registry; onClose: () => void }) {
  const log = logOf(char, id), last = log ? lastPage(log) : 1, [day, setDay] = useState(last)
  if (!log) return null
  const at = Math.min(day, last), written = Object.entries(log.notes ?? {}).filter(([, v]) => plainText(v).trim()).map(([d]) => +d)
  return (
    <Card title="Downtime notes" wide onClose={onClose} onSubmit={onClose}>
      <div className="dt-day"><button type="button" aria-label="The day before" disabled={at <= 1} onClick={() => setDay(at - 1)}>◀</button>
        <select aria-label="Day" value={at} onChange={(e) => setDay(+e.target.value)}>{Array.from({ length: last }, (_, i) => i + 1).map((d) => <option key={d} value={d}>Day {d} of {log.total}{written.includes(d) ? ' ✎' : ''}</option>)}</select>
        <button type="button" aria-label="The day after" disabled={at >= last} onClick={() => setDay(at + 1)}>▶</button>
        <span className="muted">{dayText(char, reg, log, at)}</span>
        {at < last && <button type="button" onClick={() => setDay(last)}>Go to day {last}</button>}</div>
      <div className="rich-field"><RichEditor key={`${id} ${at}`} id={`${id} ${at}`} value={log.notes?.[at] ?? ''} minRows={8} placeholder="What did you do that day?" onChange={(html) => update((c) => noteDay(c, id, at, html))} /></div>
      <div className="row"><button className="on">Close</button></div>
    </Card>
  )
}

/** The notes as one list, by day. */
const written = (char: Character, reg: Registry, log: DowntimeLog) => Object.entries(log.notes ?? {}).filter(([, v]) => plainText(v).trim() || v.includes('data-img')).map(([d, html]) => ({ day: +d, date: dayText(char, reg, log, +d), html: asHtml(html) })).sort((a, b) => a.day - b.day)
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/** Once it's over: the notes to put somewhere, and what changed on the sheet. */
function DowntimeOver({ char, log, update, reg, onClose }: { char: Character; log: DowntimeLog; update: Update; reg: Registry; onClose: () => void }) {
  const news = useRestNews()[char.id], list = written(char, reg, log), [put, setPut] = useState<string[]>([]), t = useTask(), [edit, setEdit] = useState(false)
  const title = `Downtime: ${dayText(char, reg, log, 1)}${log.done > 1 ? ` to ${dayText(char, reg, log, log.done)}` : ''}`
  const html = list.map((x) => `<p><b>Day ${x.day}, ${esc(x.date)}</b></p>${/^<(p|div|ul|ol)/i.test(x.html) ? x.html : `<p>${x.html}</p>`}`).join('')
  const did = (what: string) => setPut((p) => [...p, what])
  const copy = () => t.run(() => navigator.clipboard.writeText([title, ...list.map((x) => `Day ${x.day}, ${x.date}\n${plainText(x.html).trim()}`)].join('\n\n'))).then((ok) => { if (ok) did('copy'); else t.setError("Your browser didn't let the page copy. Select the text instead.") })
  const close = async () => {
    if (list.length && !put.length && !await ask({ title: 'Throw these notes away?', yes: 'Throw away', danger: true, body: <p>You haven't copied them or put them in your notes or journal.</p> })) return
    if (news?.kind === 'downtime') dismissNews(char.id)
    update((c) => dropLog(c, log.id)); onClose()
  }
  if (edit) return <DowntimeNotes {...{ char, update, reg }} id={log.id} onClose={() => setEdit(false)} />
  return (
    <Card title={`Downtime over: ${daysText(log.done)}`} wide onClose={onClose} onSubmit={() => void close()}>
      {news?.kind === 'downtime' && news.lines.length > 0 && <ul className="join-notes">{news.lines.map((l) => <li key={l}>{l}</li>)}</ul>}
      {list.length ? <>
        <div className="dt-list">{list.map((x) => <div key={x.day}><b>Day {x.day}</b> <span className="muted">{x.date}</span><p>{plainText(x.html).trim() || 'A picture'}</p></div>)}</div>
        <div className="row wrap">
          <button type="button" onClick={() => void copy()}>{put.includes('copy') ? 'Copied ✓' : 'Copy'}</button>
          <button type="button" disabled={put.includes('notes')} onClick={() => { update((c) => ({ ...c, notes: `${asHtml(c.notes ?? '')}<p><b>${esc(title)}</b></p>${html}` })); did('notes') }}>{put.includes('notes') ? 'In your notes ✓' : 'Add to your notes'}</button>
          <button type="button" disabled={put.includes('journal')} onClick={() => { update((c) => ({ ...c, journal: [...(c.journal ?? []), { id: `p${Date.now().toString(36)}`, title, html }] })); did('journal') }}>{put.includes('journal') ? 'In your journal ✓' : 'Make a journal page'}</button>
        </div></> : null}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
      <div className="row"><button className="on">Done</button><button type="button" onClick={() => setEdit(true)}>{list.length ? 'Change the notes' : 'Write notes'}</button>{list.length > 0 && <button type="button" onClick={onClose}>Decide later</button>}</div>
    </Card>
  )
}

/** On the sheet: downtime the character spends on its own, and any that's over until its notes are dealt with. */
export function DowntimeBars({ char, update, reg, campaign }: { char: Character; update: Update; reg: Registry; campaign?: Campaign }) {
  const [notes, setNotes] = useState<string>(), [change, setChange] = useState<string>(), [over, setOver] = useState<string>(), [seen, setSeen] = useState<string[]>([])
  // downtime with a party the character has left won't be moved on by anyone
  const logs = (char.downtimes ?? []).map((l) => (l.party && !campaign ? { ...l, over: true } : l)), fresh = logs.find((l) => l.over && !seen.includes(l.id))
  useEffect(() => { if (fresh && !notes) { setSeen((s) => [...s, fresh.id]); setOver(fresh.id) } }, [fresh, notes])
  const ending = logs.find((l) => l.id === over && l.over), bars = logs.filter((l) => l.over || !l.party)
  const go = (l: DowntimeLog, n: number | null) => update((c) => { const at = logOf(c, l.id)!, left = at.total - at.done, lasts = lastsFor(c, at.plan!, reg, left); return goDays(c, l.id, Math.min(n ?? left, lasts || left), reg) })
  return <>
    {bars.length > 0 && <div className="party-casts">{bars.map((l) => {
      const lasts = l.over ? undefined : lastsFor(char, l.plan!, reg, l.total - l.done)
      return (
        <div key={l.id} className="cast-row cast-ask rest-bar" role="status">
          <div className="rest-bar-top"><b>Downtime</b> <span>{l.over ? `over after ${daysText(l.done)}` : `day ${l.done + 1} of ${l.total}`}</span> <span className="muted">{dayText(char, reg, l, l.over ? Math.max(1, l.done) : l.done + 1)}</span></div>
          {lasts === 0 && <span className="warn-text small">Your {l.plan!.food === 'buy' ? 'money' : 'food'} has run out.</span>}
          <div className="rest-acts">{l.over ? <button className="on" onClick={() => setOver(l.id)}>Open</button> : <>
            <DayButtons left={l.total - l.done} go={(n) => go(l, n)} />
            <button onClick={() => setNotes(l.id)}>Notes</button><button onClick={() => setChange(l.id)}>Change your plans</button>
            <button className="danger" onClick={() => update((c) => endDays(c, l.id))}>{l.done ? 'Stop here' : 'Call it off'}</button></>}</div>
        </div>)
    })}</div>}
    {notes && <DowntimeNotes {...{ char, update, reg }} id={notes} onClose={() => setNotes(undefined)} />}
    {change && logOf(char, change) && <DowntimeChoices {...{ char, update, reg }} total={logOf(char, change)!.total} done={logOf(char, change)!.done} plan={logOf(char, change)!.plan} ready={async (p) => update((c) => planDays(c, change, 0, p, reg))} onClose={() => setChange(undefined)} />}
    {ending && !notes && <DowntimeOver key={ending.id} {...{ char, update, reg }} log={ending} onClose={() => setOver(undefined)} />}
  </>
}
