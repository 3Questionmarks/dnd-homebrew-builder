import type { Campaign } from '../online/campaigns'
import { viewAs } from '../online/party'
import { playersOf, viewOf } from '../online/view'
import { useTask } from './useTask'

/** For the DM, above their campaign: DM mode, or what one of the players would see. */
export function ViewSwitch({ campaign: c }: { campaign: Campaign }) {
  const t = useTask(), players = playersOf(c), at = players.find((p) => p.id === viewOf(c.id)?.player)?.id
  if (!players.length) return null
  const pick = (id: string | null) => void t.run(() => viewAs(c.id, id))
  return (
    <div className="view-as">
      <span className="muted">View as</span>
      <div className="seg" role="group" aria-label="View as">
        <button className={at ? '' : 'on'} aria-pressed={!at} disabled={t.busy} onClick={() => pick(null)}>DM</button>
        {players.map((p) => <button key={p.id} className={at === p.id ? 'on' : ''} aria-pressed={at === p.id} disabled={t.busy} title={p.own ? 'Your own character' : `Played by ${p.name}`} onClick={() => pick(p.id)}>{p.characters} <small>({p.own ? 'you' : p.name})</small></button>)}
      </div>
      {t.error && <p className="err small" role="alert">{t.error}</p>}
    </div>
  )
}

/** Says whose view it is, with the way back. */
export function ViewBanner({ campaign: c }: { campaign: Campaign }) {
  const v = c.view
  if (!v) return null
  const who = c.members.filter((m) => m.mine).map((m) => m.name).join(', ')
  return (
    <div className="view-banner" role="status">
      <button className="on" onClick={() => void viewAs(c.id, null)}>Back to DM mode</button>
      <span>{v.own ? <>Viewing <b>{c.name}</b> as <b>{who}</b>, your own character. What you do here is real.</> : <>Viewing <b>{c.name}</b> as <b>{v.name}</b> ({who}). You're only looking.</>}
        <small className="muted block">{v.own ? '' : `What ${v.name} hides from you stays hidden, and gifts or casts waiting for them aren't shown. `}This shows what a player's screen shows. The database still knows you're the DM.</small></span>
    </div>
  )
}
