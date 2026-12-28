import { useState } from 'react'
import { MOVE, type Readied } from '../engine/readied'
import { effectDef } from '../engine/effects'
import type { Character } from '../engine/types'
import { useActs } from './acts'
import type { TabProps } from './common'
import { bookOf, type Entry } from './hotbar/book'
import { Icon } from './Icon'
import { inBody } from './InBody'
import { ItemText } from './ItemText'
import { useGrip } from './useGrip'

const NOTHING = { roller: { mode: 'normal', push: () => {}, roll: () => {}, rollNow: () => {}, last: () => undefined } as never, onRoll: () => {}, say: () => {} }

/** Everything that takes an action, as if none were used: what's readied is paid for with the Ready action, and a Reaction later. */
export function useReadyable(props: TabProps, wanted = true): Entry[] {
  const { char, comp, reg } = props, { gripOf } = useGrip(props), acts = useActs({ ...props, ...NOTHING }), fresh: Character = { ...char, turnUsed: {} }
  return !wanted ? [] : bookOf({ char: fresh, comp, reg }, acts, gripOf).filter((e) => e.kind === 'action' && !(e.act?.effect && effectDef(reg, e.act.effect)?.readies))
}

/** The Ready action: what will set it off, and what's done then. */
export function ReadyAsk({ name, onReady, onClose, ...props }: TabProps & { name: string; onReady: (r: Readied) => void; onClose: () => void }) {
  const [when, setWhen] = useState(''), [picked, setPicked] = useState(''), list = useReadyable(props), groups = [...new Set(list.map((e) => e.group))]
  const what = picked === MOVE ? { id: MOVE, name: 'Move' } : list.find((e) => e.id === picked)
  // "When" is there already
  const cue = when.trim().replace(/^when\s+/i, '').slice(0, 200)
  const ready = () => { if (!what) return; onReady({ id: what.id, name: what.name, ...('item' in what && what.item ? { item: what.item } : {}), ...(cue ? { when: cue } : {}) }); onClose() }
  const chip = (id: string, label: string, icon: Entry['icon'], stop = '') => <button type="button" key={id} className={`role-chip ready-chip ${picked === id ? 'on' : ''}`} aria-pressed={picked === id} disabled={!!stop} title={stop ? `Can't: ${stop}` : undefined} onClick={() => setPicked(id)}><Icon name={icon} /> <ItemText text={label} /></button>
  return inBody(
    <div className="trig-back" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <form className="trig-card cast-card" role="dialog" aria-label={name} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); ready() }}>
        <h3>{name}</h3>
        <label className="ready-when"><b>When</b><input autoFocus value={when} maxLength={200} placeholder="the zombie steps next to me" onChange={(e) => setWhen(e.target.value)} /></label>
        <div className="ready-list">
          <div><b className="small">Movement</b><div className="cast-kinds">{chip(MOVE, 'Move up to your Speed', 'speed')}</div></div>
          {groups.map((g) => <div key={g}><b className="small">{g}</b><div className="cast-kinds">{list.filter((e) => e.group === g).map((e) => chip(e.id, e.name, e.icon, e.why || (e.lit && !e.act?.end ? "it's already on" : '')))}</div></div>)}
        </div>
        <div className="row"><button className="on" disabled={!what}>{what ? <>Ready: <ItemText text={what.name} /></> : 'Ready'}</button><button type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </div>)
}
