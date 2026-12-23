import { absDay, dateText, fromAbs, timeText } from '../engine/calendar'
import { clockAt } from '../engine/partyTime'
import type { Campaign } from '../online/campaigns'
import { savePartyTime } from '../online/party'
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
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </section>
  )
}
