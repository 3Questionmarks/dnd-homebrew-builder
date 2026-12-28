import { useState } from 'react'
import { dicePools } from '../engine/classes'
import { isDead, skipGivenRest, takeGivenRest } from '../engine/restore'
import { settingsOf } from '../engine/settings'
import type { TabProps } from './common'
import { inBody } from './InBody'

/** The Short Rest a spell gave (Prayer of Healing): how many Hit Point Dice to spend in it. */
export function GivenRest({ char, reg, update, say }: Pick<TabProps, 'char' | 'reg' | 'update'> & { say: (text: string) => void }) {
  const from = char.settings?.restGiven, left = dicePools(char, reg).reduce((n, p) => n + p.max - p.spent, 0), [dice, setDice] = useState(0), n = Math.min(left, dice)
  if (!from || isDead(char, reg)) return null
  const take = () => { const r = takeGivenRest(char, reg, n); update(() => r.char); say(`Short Rest (${from}): ${r.said.join(', ')}`); setDice(0) }
  return inBody(<div className="trig-back"><div className="trig-card" role="dialog" aria-label={`Short Rest from ${from}`}>
    <h3>Short Rest</h3><p>From {from}{settingsOf(char, reg).options.shortRestLimit === true && '. It doesn’t use up one of your Short Rests'}</p>
    {left > 0 && <label className="row">Hit Point Dice to spend<input type="number" className="qty-in" min={0} max={left} value={n} onChange={(e) => setDice(Math.max(0, Math.floor(+e.target.value) || 0))} /><small className="muted">of {left}</small></label>}
    <div className="row"><button type="button" className="primary" onClick={take}>Take Short Rest</button><button type="button" onClick={() => update(skipGivenRest)}>Skip</button></div>
  </div></div>)
}
