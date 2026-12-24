import { othersIn, rollKey, rollToOf, type RollAs, type RollTo as To } from '../online/rollTo'
import type { Campaign } from '../online/campaigns'
import { setPrefs, useParty } from '../online/party'

export interface SendTo { campaign: Campaign; as: RollAs }

/** Who gets the rolls, said in a few words: "Vex, Bix and the DM". */
export function sentTo({ campaign: c, as }: SendTo, to: To): string {
  if (to === 'all') return 'Everyone'
  if (to === 'none' || (to === 'dm' && c.is_dm)) return 'Only you'
  const names = to === 'dm' ? [] : othersIn(c).filter((o) => to.includes(o.id)).map((o) => o.name)
  if (!names.length) return as.character && !c.is_dm ? 'Only the DM' : 'Only you'
  return c.is_dm ? names.join(', ') : `${names.join(', ')} and the DM`
}
export function useRollTo(at: SendTo | null | undefined): To {
  const { prefs } = useParty()
  return at ? rollToOf(prefs.rollTo, at.as) : 'all'
}

/** In the roll panel: everyone, only the DM, or the players picked. */
export function RollTo({ at }: { at: SendTo }) {
  const { prefs } = useParty(), to = useRollTo(at), { campaign: c, as } = at
  const set = (t: To) => setPrefs({ rollTo: { ...prefs.rollTo, [rollKey(as)]: t } })
  const alone: To = as.character ? 'dm' : 'none', others = c.roll_to ? othersIn(c) : [], picked = Array.isArray(to) ? to.filter((id) => others.some((o) => o.id === id)) : []
  // without the database's update a player's rolls go to everyone
  if (!c.roll_to && as.character) return null
  const pick = (id: string) => { const n = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]; set(n.length ? n : alone) }
  const some = picked.length > 0
  return (
    <div className="quick roll-to" role="group" aria-label="Send rolls to">
      <span>Send to</span>
      <button type="button" className={to === 'all' ? 'on' : ''} aria-pressed={to === 'all'} onClick={() => set('all')}>Everyone</button>
      <button type="button" className={to !== 'all' && !some ? 'on' : ''} aria-pressed={to !== 'all' && !some} onClick={() => set(alone)}>{c.is_dm ? 'Only you' : 'Only the DM'}</button>
      {others.map((o) => <button key={o.id} type="button" className={picked.includes(o.id) ? 'on' : ''} aria-pressed={picked.includes(o.id)} onClick={() => pick(o.id)}>{o.name}</button>)}
    </div>
  )
}
