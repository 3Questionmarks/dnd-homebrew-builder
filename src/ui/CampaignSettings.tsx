import { absDay, dateText, dayLength, fromAbs, timeText } from '../engine/calendar'
import { clockAt } from '../engine/clock'
import type { Campaign } from '../online/campaigns'
import { saveCampaignSettings, savePartyTime } from '../online/party'
import { useState } from 'react'
import { ask } from './Ask'
import { DateInputs } from './DateInputs'
import { campaignRules, StartTime } from './PartyTime'
import { useTask } from './useTask'

/** For the DM: how the campaign runs. How the game's mechanics work is under Rules. */
export function CampaignSettings({ campaign: c }: { campaign: Campaign }) {
  const time = c.time, cal = campaignRules(c).st.calendar, t = useTask()
  const switchOff = async () => {
    if (await ask({ title: 'Switch party time off?', yes: 'Switch it off', danger: true, body: <p>Each character keeps its own clock from there. Anyone who hasn't caught up misses the time they haven't been through, and groups that have split off are back together.</p> })) void t.run(() => savePartyTime(c.id, false, 0, null))
  }
  const now = time && clockAt(time.clock, dayLength(cal)), first = time && absDay(cal, time.start.year, time.start.month, time.start.day)
  return (
    <section className="card"><h2>Campaign settings</h2>
      <div className="setting-row"><div><strong>Party time</strong>
        <div className="muted small">{time ? `It's now ${timeText(now!.sec)}, ${dateText(cal, fromAbs(cal, first! + now!.day))}.` : 'Off, so each character keeps its own clock.'}</div></div>
        {time && <button className="danger" disabled={t.busy} onClick={() => void switchOff()}>Switch off</button>}</div>
      {time ? <div className="setting-row"><div><strong>The adventure's first day</strong></div>
        <DateInputs cal={cal} date={time.start} set={(d) => void t.run(() => savePartyTime(c.id, true, time.clock, d))} /></div> : <StartTime campaign={c} />}
      {c.settings && <RestWait campaign={c} />}
      {typeof c.notes === 'number' && <div className="setting-row"><strong>Main and side quests</strong><select aria-label="Main and side quests" disabled={t.busy} value={c.settings?.questShare ?? 'party'} onChange={(e) => void t.run(() => saveCampaignSettings(c.id, { questShare: e.target.value as 'party' | 'own' }))}>
        <option value="party">Party quests only</option><option value="own">Players can have their own</option></select></div>}
      {c.fights && <Combat campaign={c} />}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </section>
  )
}

function Combat({ campaign: c }: { campaign: Campaign }) {
  const t = useTask(), s = c.settings ?? {}
  const pick = <T extends string | boolean>(name: string, now: T, options: [T, string][], set: (v: T) => NonNullable<Campaign['settings']>) => (
    <div className="setting-row"><strong>{name}</strong><select aria-label={name} disabled={t.busy} value={String(now)} onChange={(e) => { const o = options.find(([v]) => String(v) === e.target.value); if (o) void t.run(() => saveCampaignSettings(c.id, set(o[0]))) }}>
      {options.map(([v, text]) => <option key={String(v)} value={String(v)}>{text}</option>)}</select></div>)
  const who: [boolean, string][] = [[true, 'The players themselves'], [false, 'Only the DM']]
  return <>
    <h3>Combat</h3>
    {pick<'dm' | 'auto'>('Next round', s.fightRound ?? 'dm', [['dm', 'When the DM presses it'], ['auto', "By itself, once everyone's turn has ended"]], (fightRound) => ({ fightRound }))}
    {pick<'each' | 'same' | 'between'>("Players' turns", s.fightTurns ?? 'each', [['each', 'One at a time'], ['same', 'Together with the same initiative'], ['between', 'Together when no enemy is between them']], (fightTurns) => ({ fightTurns }))}
    {pick<boolean>('Who passes the turn on in fights players start', s.fightPlayers ?? true, who, (fightPlayers) => ({ fightPlayers }))}
    {pick<boolean>('Who passes the turn on in fights the DM starts', s.fightDm ?? false, who, (fightDm) => ({ fightDm }))}
    {t.error && <p className="err small" role="alert">{t.error}</p>}
  </>
}

function RestWait({ campaign: c }: { campaign: Campaign }) {
  const t = useTask(), now = c.settings?.restWait ?? 60, [v, setV] = useState(String(now)), n = Math.floor(+v), ok = n >= 5 && n <= 3600
  return (
    <form className="setting-row" onSubmit={(e) => { e.preventDefault(); if (ok) void t.run(() => saveCampaignSettings(c.id, { restWait: n })) }}><div><strong>Time to answer a rest request</strong>
      <div className="muted small">In seconds, from 5 to 3600.</div>
      {t.error && <p className="err small" role="alert">{t.error}</p>}</div>
      <div className="row tight"><input type="number" aria-label="Seconds" min={5} max={3600} value={v} onChange={(e) => setV(e.target.value)} />{n !== now && <button className="on" disabled={t.busy || !ok}>Save</button>}</div></form>
  )
}
