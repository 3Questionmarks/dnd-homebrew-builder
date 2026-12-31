// Conditions an attack's hit or failed save gives, put on the creatures it hit: in a campaign, they accept them on their own sheets.
import { useState } from 'react'
import type { Roller } from '../App'
import type { ComputedAttack, Computed } from '../engine/compute'
import { effectDef } from '../engine/effects'
import type { Character, Registry, TargetUse } from '../engine/types'
import { useCampaignOf } from './Identify'
import { reachable, UseOn } from './UseOn'

export function GiveConditions({ a, char, comp, reg, roller }: { a: ComputedAttack; char: Character; comp: Computed; reg: Registry; roller: Roller }) {
  const campaign = useCampaignOf(reg), [open, setOpen] = useState<TargetUse[] | null>(null)
  const of = (conditions?: string[], effect?: string): TargetUse[] => [...(conditions ?? []).map((condition) => ({ condition, label: reg.glossary[condition]?.name ?? condition, targets: 99 })),
    ...(effect ? [{ effect, label: effectDef(reg, effect)?.name ?? effect, targets: 99 }] : [])]
  const now = of(a.conditions), after = a.after ? of(a.after.conditions, a.after.effect) : []
  const ability = a.after && (reg.rules.abilities.find((x) => x.id === a.after!.ability)?.name ?? a.after.ability)
  const button = (uses: TargetUse[], ask: string) => uses.length > 0 && reachable(campaign, reg, uses) && <button type="button" onClick={() => setOpen(uses)}>{ask} Give {uses.map((u) => u.label).join(' or ')}</button>
  return <>
    {button(now, a.save ? 'Failed the save?' : a.toHit === null ? '' : 'Hit?')}
    {a.after && button(after, `Failed the DC ${a.after.dc} ${ability} save?`)}
    {open && <UseOn {...{ campaign, reg, char, comp, roller }} name={a.name} uses={open} onUse={() => undefined} onClose={() => setOpen(null)} />}
  </>
}
