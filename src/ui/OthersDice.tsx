import type { Campaign } from '../online/campaigns'
import { diceKey, setPrefs, useParty } from '../online/party'
import { othersIn } from '../online/rollTo'
import { useStandard } from '../engine/standard'
import { diceLook } from '../engine/diceLook'
import { Link } from './Link'

/** On the campaign's page: whose dice roll across this player's screen. */
export function OthersDice({ campaign: c }: { campaign: Campaign }) {
  const { prefs } = useParty(), look = diceLook(useStandard()?.dice)
  const who = [...(c.is_dm ? [] : [{ key: diceKey(c.id), name: c.dm, note: 'DM' }]), ...othersIn(c).map((o) => ({ key: diceKey(c.id, o.id), name: c.members.find((m) => m.folder === o.id)!.player, note: o.name }))]
  if (!who.length) return null
  return (
    <section className="card">
      <h2>Show their dice rolling</h2>
      {(!look.on || !look.others) && <p className="muted small">Switched off for everyone under <Link to={['settings']}>Settings → Display → Dice</Link>.</p>}
      {who.map(({ key, name, note }) => { const on = !prefs.noDice.includes(key); return (
        <div key={key} className="setting-row"><span><strong>{name}</strong> <span className="muted">{note}</span></span>
          <button className={`switch ${on ? 'on' : ''}`} aria-pressed={on} aria-label={`Show ${name}'s dice`} onClick={() => setPrefs({ noDice: on ? [...prefs.noDice, key] : prefs.noDice.filter((k) => k !== key) })}><span /></button></div>
      ) })}
    </section>
  )
}
