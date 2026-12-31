// Reactions the sheet offers when something happens to the character: damage, healing, Temporary Hit Points, being hit.
import { useEffect, useRef, useState } from 'react'
import { settingsOf } from '../engine/settings'
import { tempSourcesOf } from '../engine/temphp'
import { onTrigger, REACTION_ONS, reactionsFor, type TriggerEvent } from '../engine/triggers'
import { useActs, type ActDoing, type OwnAction } from './acts'
import type { TabProps } from './common'
import { inBody } from './InBody'

const temps = (hp: TabProps['char']['hp']) => tempSourcesOf(hp).reduce((n, s) => n + s.amount, 0)

export function ReactionPrompts(props: TabProps & ActDoing) {
  const { char, comp, reg, update } = props, acts = useActs(props)
  const [queue, setQueue] = useState<{ e: TriggerEvent; list: OwnAction[] }[]>([])
  const live = useRef({ char, comp })
  useEffect(() => { live.current = { char, comp } })
  const offer = (e: TriggerEvent) => {
    const { char: c, comp: k } = live.current
    if (!settingsOf(c, reg).featurePrompts) return
    const list = reactionsFor(k, e).filter((a) => !(c.promptsOff ?? []).includes(a.feature.feature.name))
    if (list.length) setQueue((q) => [...q, { e, list }])
  }
  useEffect(() => onTrigger((id, e) => { if (id === live.current.char.id) offer(e) }), []) // eslint-disable-line react-hooks/exhaustive-deps
  // healing and Temporary Hit Points, from wherever they came
  const before = useRef<{ id: string; cur: number; temp: number } | null>(null)
  useEffect(() => {
    const now = { id: char.id, cur: char.hp.current ?? comp.stat('hp'), temp: temps(char.hp) }, was = before.current
    before.current = now
    if (!was || was.id !== now.id) return
    if (now.cur > was.cur && was.cur > 0) offer({ on: 'healed' })
    if (now.temp > was.temp) offer({ on: 'temp-gained' })
    if (now.temp < was.temp) offer({ on: 'temp-lost' })
  }, [char.hp]) // eslint-disable-line react-hooks/exhaustive-deps
  const top = queue[0], next = () => setQueue((q) => q.slice(1))
  const off = (n: string) => (char.promptsOff ?? []).includes(n)
  return <>
    {top && inBody(
      <div className="trig-back" onClick={(e) => e.stopPropagation()}>
        <div className="trig-card" role="dialog" aria-label="Reaction">
          <h3>{REACTION_ONS.find(([k]) => k === top.e.on)?.[1]}</h3>
          {top.list.map((a) => {
            const n = a.feature.feature.name, act = acts.own(a, 'reaction')
            return <div key={a.feature.key} className="trig-opt">
              <button className="primary" disabled={act.none || !!act.why} title={act.tip} onClick={() => { act.use(); next() }}>Use {n}</button>
              {(act.why || act.none) && <small className="muted">{act.why || 'No uses left'}</small>}
              <label className="muted small"><input type="checkbox" checked={off(n)}
                onChange={(e) => update((c) => ({ ...c, promptsOff: e.target.checked ? [...(c.promptsOff ?? []), n] : (c.promptsOff ?? []).filter((x) => x !== n) }))} /> Don't ask again for {n}</label>
            </div>
          })}
          <button onClick={next}>Not now</button>
        </div>
      </div>)}
    {acts.dialog}
  </>
}
