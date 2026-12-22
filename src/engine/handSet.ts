import { itemOf } from './compute'
import type { Character, Registry } from './types'

/** What a player has typed in over what the rules work out, for the DM: numbers set by hand, custom features and edited items. */
export function handSet(c: Character, reg: Registry): string[] {
  const out: string[] = []
  const ab = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id
  const num = (n: number) => (n > 0 ? `+${n}` : `${n}`)
  for (const [k, v] of Object.entries(c.statAdjust?.override ?? {})) if (v != null) out.push(`${k} set to ${v}`)
  for (const [k, l] of Object.entries(c.statAdjust?.others ?? {})) for (const x of l ?? []) if (x.amount) out.push(`${k} ${num(x.amount)}${x.note ? ` (${x.note})` : ''}`)
  for (const [k, v] of Object.entries(c.abilityAdjust?.override ?? {})) if (v != null) out.push(`${ab(k)} set to ${v}`)
  for (const [k, v] of Object.entries(c.abilityAdjust?.other ?? {})) if (v) out.push(`${ab(k)} ${num(v)}`)
  for (const [k, l] of Object.entries(c.abilityAdjust?.others ?? {})) for (const x of l ?? []) if (x.amount) out.push(`${ab(k)} ${num(x.amount)}${x.note ? ` (${x.note})` : ''}`)
  for (const [k, v] of Object.entries(c.abilityAdjust?.maxOverride ?? {})) if (v != null) out.push(`${ab(k)} maximum set to ${v}`)
  if (c.settings?.hpOverride != null) out.push(`Hit point maximum set to ${c.settings.hpOverride}`)
  if (c.settings?.hpBonus) out.push(`Hit points ${num(c.settings.hpBonus)}`)
  for (const [k, v] of Object.entries(c.profOverride ?? {})) out.push(`${k}: ${{ none: 'not proficient', half: 'half proficiency', prof: 'proficient', expertise: 'expertise' }[v]}`)
  for (const p of c.customProfs ?? []) out.push(`Added proficiency: ${p.name}`)
  for (const d of c.defenses?.add ?? []) out.push(`Added defense: ${d}`)
  for (const [k, v] of Object.entries(c.resourceMax ?? {})) out.push(`${k}: ${v} uses`)
  for (const [k, v] of Object.entries(c.economyBase ?? {})) if (v != null) out.push(`${v} × ${k} per turn`)
  for (const [k, v] of Object.entries(c.attackOverrides ?? {})) if (Object.keys(v).length) out.push(`Attack changed: ${k}`)
  for (const f of c.customFeatures ?? []) out.push(`Custom feature: ${f.name}`)
  for (const e of c.inventory) {
    if (e.custom) out.push(`Custom item: ${e.custom.name}`)
    else if (e.edits && Object.keys(e.edits).length) out.push(`Item changed: ${itemOf(reg, e)?.name ?? e.itemId}`)
  }
  return out
}
