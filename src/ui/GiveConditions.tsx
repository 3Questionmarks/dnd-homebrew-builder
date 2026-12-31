// Conditions an attack's hit or failed save gives, put on the creatures it hit: in a campaign, they accept them on their own sheets.
import { useState } from 'react'
import type { Roller } from '../App'
import type { ComputedAttack, Computed } from '../engine/compute'
import type { Character, Registry, TargetUse } from '../engine/types'
import { useCampaignOf } from './Identify'
import { reachable, UseOn } from './UseOn'

export function GiveConditions({ a, char, comp, reg, roller }: { a: ComputedAttack; char: Character; comp: Computed; reg: Registry; roller: Roller }) {
  const campaign = useCampaignOf(reg), [open, setOpen] = useState(false)
  const uses: TargetUse[] = (a.conditions ?? []).map((condition) => ({ condition, label: reg.glossary[condition]?.name ?? condition, targets: 99 }))
  if (!uses.length || !reachable(campaign, reg, uses)) return null
  const names = uses.map((u) => u.label).join(' or ')
  return <>
    <button type="button" onClick={() => setOpen(true)}>{a.save ? 'Failed the save? ' : 'Hit? '}Give {names}</button>
    {open && <UseOn {...{ campaign, reg, char, comp, roller }} name={a.name} uses={uses} onUse={() => undefined} onClose={() => setOpen(false)} />}
  </>
}
