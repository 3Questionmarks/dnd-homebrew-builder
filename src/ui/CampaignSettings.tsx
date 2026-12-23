import { absDay, dateText, fromAbs, timeText } from '../engine/calendar'
import { clockAt } from '../engine/partyTime'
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
  const now = time && clockAt(time.clock), first = time && absDay(cal, time.start.year, time.start.month, time.start.day)
  return (
    <section className="card"><h2>Campaign settings</h2>
      <p className="muted small">How this campaign runs. Only you can change these. How the game's mechanics work is under Rules.</p>
      <div className="setting-row"><div><strong>Party time</strong>
        <div className="muted small">{time ? `One clock for the whole party. It's now ${timeText(now!.sec)}, ${dateText(cal, fromAbs(cal, first! + now!.day))}.` : 'Off, so each character keeps its own clock.'}</div></div>
        {time && <button className="danger" disabled={t.busy} onClick={() => void switchOff()}>Switch off</button>}</div>
      {time ? <div className="setting-row"><div><strong>The adventure's first day</strong><div className="muted small">Changing it changes every date, but not how many days have gone by.</div></div>
        <DateInputs cal={cal} date={time.start} set={(d) => void t.run(() => savePartyTime(c.id, true, time.clock, d))} /></div> : <StartTime campaign={c} />}
      {c.settings && <RestWait campaign={c} />}
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </section>
  )
}

function RestWait({ campaign: c }: { campaign: Campaign }) {
  const t = useTask(), now = c.settings?.restWait ?? 60, [v, setV] = useState(String(now)), n = Math.floor(+v), ok = n >= 5 && n <= 3600
  return (
    <form className="setting-row" onSubmit={(e) => { e.preventDefault(); if (ok) void t.run(() => saveCampaignSettings(c.id, { restWait: n })) }}><div><strong>Time to answer a rest request</strong>
      <div className="muted small">In seconds, from 5 to 3600. Anyone who hasn't answered by then counts as away, and chooses what they recover when they're back.</div>
      {t.error && <p className="err small" role="alert">{t.error}</p>}</div>
      <div className="row tight"><input type="number" aria-label="Seconds" min={5} max={3600} value={v} onChange={(e) => setV(e.target.value)} />{n !== now && <button className="on" disabled={t.busy || !ok}>Save</button>}</div></form>
  )
}
