import { useState } from 'react'
import type { Roller } from '../App'
import type { DamagePart } from '../engine/damageTaken'
import { DamageMenu } from './DamageMenu'
import type { TabProps } from './common'
import { useDamage, type SheetHistory } from './useDamage'

/** Damage something you used does to you: `hurt` opens the damage menu with it. */
export function useHurt(props: TabProps & { roller: Roller; history: SheetHistory }) {
  const { char, comp, reg, roller, update } = props, [hurting, setHurting] = useState<DamagePart[] | null>(null), dmg = useDamage(props)
  const dialogs = <>
    {dmg.dialogs}
    {hurting && <DamageMenu {...{ char, comp, reg, roller }} start={hurting} from={{ from: 'other' }} onClose={() => setHurting(null)} onTake={(d, spend) => { setHurting(null); update(spend); dmg.damage(d) }} />}
  </>
  return { hurt: (d: DamagePart[]) => setHurting(d), dialogs }
}
