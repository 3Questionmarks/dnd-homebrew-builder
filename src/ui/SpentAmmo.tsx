import { useState } from 'react'
import { bestOf, findable, leaveSpent, recover, spentAmmo, type Spent } from '../engine/ammo'
import { AMMO_TASK, ammoTask, askAmmo, dropTask, RECOVER_TIME } from '../engine/busy'
import { queueOf } from '../engine/attunement'
import { passTime } from '../engine/clock'
import { itemOf } from '../engine/compute'
import type { Registry } from '../engine/types'
import { uid } from '../state'
import { ask } from './Ask'
import { AttuneBar } from './Attune'
import type { TabProps } from './common'
import { Icon } from './Icon'

const nameOf = (reg: Registry, e: Spent) => itemOf(reg, e)?.name ?? 'Ammunition'

/** Which to take back, where not all of them are found. */
function Picks({ reg, list, start, onChange }: { reg: Registry; list: Spent[]; start: number[]; onChange: (take: number[]) => void }) {
  const [take, setTake] = useState(start), most = findable(list), n = take.reduce((k, x, i) => k + (list[i].keep ? 0 : x), 0)
  const put = (i: number, v: number) => { const next = take.map((x, j) => (j === i ? v : x)); setTake(next); onChange(next) }
  return <>
    <p>Half can be found: {n} of {most} picked.</p>
    {list.map((x, i) => !x.keep && <div key={i} className="spent-pick"><span>{nameOf(reg, x)} <small className="muted">of {x.qty}</small></span>
      <button type="button" disabled={take[i] < 1} aria-label={`One less ${nameOf(reg, x)}`} onClick={() => put(i, take[i] - 1)}>−</button><b>{take[i]}</b>
      <button type="button" disabled={take[i] >= x.qty || n >= most} aria-label={`One more ${nameOf(reg, x)}`} onClick={() => put(i, take[i] + 1)}>+</button></div>)}
  </>
}

/** Ammunition that's been fired, and getting it back after the fight. */
export function SpentAmmo({ char, reg, update }: TabProps) {
  const list = spentAmmo(char)
  if (!list.length) return null
  const best = bestOf(char, reg), n = best.reduce((a, b) => a + b, 0)
  // on party time the minute is asked for, and what's picked comes back once it has gone by
  const party = !!reg.campaign?.time, waiting = party ? ammoTask(char) : undefined
  const get = async (now?: boolean) => {
    let take = best
    if (findable(list) > 0 && list.filter((x) => !x.keep).length > 1
      && !await ask({ title: 'Recover ammunition', yes: 'Recover', body: <Picks reg={reg} list={list} start={best} onChange={(t) => { take = t }} /> })) return
    update((c) => (party && !now ? askAmmo(c, take) : party ? recover(c, take, uid) : passTime(recover(c, take, uid), RECOVER_TIME, reg)))
  }
  return <div className="eq-strip">
    <span className="eq-side"><Icon name="wShortbow" /> Spent: {list.map((x) => `${nameOf(reg, x)} ×${x.qty}`).join(', ')}</span>
    {waiting ? <span className="attune-going"><AttuneBar a={waiting} waits={queueOf(char)[0]?.uid !== AMMO_TASK} /></span>
      : <button className="small" disabled={char.turnBased || !n} title={char.turnBased ? 'After the fight' : undefined} onClick={() => void get()}>{party ? `Ask for 1 minute to recover ${n}` : `Recover ${n} (1 minute)`}</button>}
    {party && <button className="small" disabled={char.turnBased || !n} title={char.turnBased ? 'After the fight' : 'Party time doesn\'t move'} onClick={() => void get(true)}>Recover now</button>}
    {waiting && <button className="small" onClick={() => update((c) => dropTask(c, AMMO_TASK, reg))}>Cancel</button>}
    <button className="small" onClick={() => update(leaveSpent)}>Leave behind</button>
  </div>
}
