// Conditions or an effect a spell gives those it's cast on, offered once it's rolled: in a campaign, they accept them on their own sheets.
import { useState } from 'react'
import type { Roller } from '../../App'
import type { Computed } from '../../engine/compute'
import { effectDef } from '../../engine/effects'
import type { Character, Registry, SpellAfflict, SpellDef, TargetUse } from '../../engine/types'
import { useCampaignOf } from '../Identify'
import { reachable, UseOn } from '../UseOn'

const ask = (a: SpellAfflict, def: SpellDef, reg: Registry) => {
  const save = a.save ?? def.save, ability = save && (reg.rules.abilities.find((x) => x.id === save)?.name ?? save)
  return a.when === 'hit' ? 'Hit?' : a.when === 'fail' || (!a.when && save) ? `Failed the ${ability ?? ''} save?`.replace('  ', ' ') : ''
}
/** Who it can go on, as TargetUse has it: how many, for how long, and whether it ends with your Concentration. */
function usesOf(a: SpellAfflict, def: SpellDef, reg: Registry, targets: number): TargetUse[] {
  const rounds = a.untilTurn ? 1 : a.rounds ?? def.rounds, conc = a.concentration ?? (!a.rounds && !a.untilTurn && !!def.concentration)
  const base = { targets, ...(rounds ? { rounds } : {}), ...(conc ? { concentration: true } : {}), ...(def.target?.self || def.target?.kind === 'self' ? { self: true } : {}) }
  return [...(a.conditions ?? []).map((condition) => ({ ...base, condition, label: reg.glossary[`condition:${condition}`]?.name ?? reg.glossary[condition]?.name ?? condition })),
    ...(a.effect ? [{ ...base, effect: a.effect, label: effectDef(reg, a.effect)?.name ?? a.effect }] : [])]
}

export function SpellGive({ def, targets, char, comp, reg, roller }: { def: SpellDef; targets: number; char: Character; comp: Computed; reg: Registry; roller: Roller }) {
  const campaign = useCampaignOf(reg), [open, setOpen] = useState<TargetUse[] | null>(null)
  return <>
    {(def.afflicts ?? []).map((a, i) => {
      const uses = usesOf(a, def, reg, targets)
      const again = a.repeat && ` (a save at the ${a.repeat} of each of their turns ends it)`
      return uses.length > 0 && reachable(campaign, reg, uses) && <button key={i} type="button" onClick={() => setOpen(uses)} title={again || undefined}>{ask(a, def, reg)} Give {uses.map((u) => u.label).join(' and ')}</button>
    })}
    {open && <UseOn {...{ campaign, reg, char, comp, roller }} name={def.name} uses={open} onUse={() => undefined} onClose={() => setOpen(null)} />}
  </>
}
