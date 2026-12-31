// The damage an attack deals, when it can deal one of several: picked when it's rolled.
import type { ComputedAttack } from '../engine/compute'
import { splitTyped } from '../engine/dice'
import { DmgFormula } from './DmgText'

/** Which of its damages an attack deals, when it can deal one of several. */
export function DamagePick({ a, at, set }: { a?: ComputedAttack; at: number; set: (i: number) => void }) {
  if (!a?.damageChoices) return null
  return <div className="atk-opt"><span className="atk-opt-name">Damage</span>
    <div className="seg">{a.damageChoices.map((c, i) => <button key={i} className={at === i ? 'on' : ''} aria-pressed={at === i} onClick={() => set(i)}><DmgFormula expr={splitTyped(c.damage) || !c.damageType ? c.damage : `${c.damage} ${c.damageType}`} /></button>)}</div></div>
}
