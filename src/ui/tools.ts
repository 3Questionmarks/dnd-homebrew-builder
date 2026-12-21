import { applyAdjust, type Computed } from '../engine/compute'
import { profName, toolOf } from '../engine/describe'
import type { Character, Registry } from '../engine/types'

/**
 * Everything the sheet shows for a tool: the ability it uses (content default, or the sheet's override),
 * its proficiency level, bonus, and the skills that go with it. Proficiency in the tool and one of those
 * skills gives Advantage (PHB 2024 "Tool Proficiency").
 */
export function toolInfo(id: string, char: Character, reg: Registry, comp: Computed) {
  const key = `tool.${id}`
  const cp = char.customProfs?.find((x) => x.key === key)
  const t = toolOf(id, reg)
  const item = reg.items[id] ?? Object.values(reg.items).flatMap((i) => i.variants ?? []).find((v) => v.id === id)
  const name = t?.name ?? cp?.name ?? profName(key, reg)
  const defaultAbility = t?.ability ?? cp?.ability
  const pick = char.toolAbility?.[id]
  const ability = pick ?? defaultAbility
  const abilityOverridden = !!pick && pick !== defaultAbility
  const lv = comp.profLevel(key)
  const prof = comp.stat('prof')
  const profPart = lv === 'expertise' ? 2 * prof : lv === 'prof' ? prof : lv === 'half' ? Math.floor(prof / 2) : 0
  const bonus = applyAdjust(char, key, (ability ? comp.stat(ability) : 0) + profPart)
  const skills = char.toolSkills?.[id] ?? (item as { skills?: string[] } | undefined)?.skills ?? []
  const advSkills = lv === 'none' || lv === 'half' ? [] : skills.filter((s) => ['prof', 'expertise'].includes(comp.profLevel(`skill.${s}`)))
  return {
    id, key, name, utilize: t?.utilize, ability, defaultAbility, abilityOverridden, level: lv, proficient: lv === 'prof' || lv === 'expertise',
    profPart, bonus, skills, advantage: advSkills.length > 0, advSkills, profOverridden: char.profOverride?.[key] !== undefined,
    setOverride: char.statAdjust?.override?.[key] != null,
  }
}
