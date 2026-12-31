import { AttackReactions } from '../AttackReactions'
import { GiveConditions } from '../GiveConditions'
import { DamagePick } from '../DamagePick'
import { withDamage } from '../damageChoice'
import { useState } from 'react'
import type { Roller } from '../../App'
import type { ComputedAttack } from '../../engine/compute'
import { critRuleOf, rollHit } from '../../engine/dice'
import { settingsOf } from '../../engine/settings'
import type { TabProps } from '../common'
import { EquipmentPanel } from '../Equipment'
import { SpentAmmo } from '../SpentAmmo'
import { useGear } from '../useGear'
import { useGrip } from '../useGrip'

/** What the sheet has round its attacks: drawing a side arm, the grip, the equipment and ammunition to pick up. `a`: the attack, or none for any. */
export function Hands({ a, two, onItem, onSlots, ...props }: TabProps & { a?: ComputedAttack; two?: boolean; onItem: (uid: string) => void; onSlots: () => void }) {
  const { comp } = props, { hold, note } = useGear(props), { gripOf, setTwoH } = useGrip(props), [open, setOpen] = useState(false)
  const grip = a?.itemUid && two !== undefined ? gripOf(a.itemUid) : undefined
  return <>
    {(comp.gear || (grip && grip.two !== two)) && <div className="row wrap">
      {a?.sideArm && a.itemUid && <button className="small" onClick={() => void hold(a.itemUid!)}>Draw</button>}
      {grip && !a!.sideArm && grip.two !== two && (!two || grip.can) && <button className="small" onClick={() => setTwoH(a!.itemUid!, two!)}>{two ? 'Hold in two hands' : 'Hold in one hand'}</button>}
      {comp.gear && <button className="small" onClick={() => setOpen(true)}>Equipment</button>}
      {note && <small className="muted" role="status">{note}</small>}
    </div>}
    {(!a || a.ammo) && <SpentAmmo {...props} />}
    {open && <EquipmentPanel {...props} onItem={(u) => { setOpen(false); onItem(u) }} onSlots={() => { setOpen(false); onSlots() }} onClose={() => setOpen(false)} />}
  </>
}

/** Something with damage and no attack roll of its own, such as Sneak Attack. */
export function DamageOnly({ a: a0, char, update, comp, reg, roller, close }: Pick<TabProps, 'char' | 'update' | 'reg' | 'comp'> & { a: ComputedAttack; roller: Roller; close: () => void }) {
  const [crit, setCrit] = useState(false), rule = critRuleOf(settingsOf(char, reg).options), [pick, setPick] = useState(0), a = withDamage(a0, pick)
  const go = () => {
    const label = `${a.name} damage`
    roller.push(rollHit(comp.damageDice(a.damage, a.damageKeys ?? [], a.damageType?.split(' + ')[0]), label, crit && rule))
    close()
  }
  return <>
    <div className="hot-line"><span>Critical hit</span><button className={`switch ${crit ? 'on' : ''}`} aria-pressed={crit} aria-label="Critical hit" onClick={() => setCrit(!crit)}><span /></button></div>
    <DamagePick a={a0} at={pick} set={setPick} />
    {a.conditions?.length || a.after ? <div className="row"><GiveConditions {...{ a, char, comp, reg, roller }} /></div> : null}
    <AttackReactions className="row" {...{ a, char, comp, reg, roller }} update={update} />
    <div className="row"><button className="hot-go" autoFocus onClick={go}>Roll damage</button><button onClick={close}>Cancel</button></div>
  </>
}
