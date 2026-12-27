import { useState } from 'react'
import type { Roller } from '../../App'
import type { ComputedAttack } from '../../engine/compute'
import { critExpr, critRoll, critRuleOf, roll } from '../../engine/dice'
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
export function DamageOnly({ a, char, reg, roller, close }: Pick<TabProps, 'char' | 'reg'> & { a: ComputedAttack; roller: Roller; close: () => void }) {
  const [crit, setCrit] = useState(false), rule = critRuleOf(settingsOf(char, reg).options)
  const go = () => {
    const label = `${a.name} damage`, ex = crit ? critExpr(a.damage, rule.rule) : a.damage
    roller.push(!crit ? roll(a.damage, label) : ex ? roll(ex, `${label} (Crit)`) : critRoll(a.damage, `${label} (Crit)`, rule.rule, rule.floor))
    close()
  }
  return <>
    <div className="hot-line"><span>Critical hit</span><button className={`switch ${crit ? 'on' : ''}`} aria-pressed={crit} aria-label="Critical hit" onClick={() => setCrit(!crit)}><span /></button></div>
    <div className="row"><button className="hot-go" autoFocus onClick={go}>Roll damage</button><button onClick={close}>Cancel</button></div>
  </>
}
