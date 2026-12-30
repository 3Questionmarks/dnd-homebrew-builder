import { applyAdjust, slug, type Computed } from '../engine/compute'
import { addsUp, type Part } from '../engine/explain'
import { profName, toolOf } from '../engine/describe'
import { offered } from '../engine/sources'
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
  const extra = [key, 'check', ...(ability ? [`check.${ability}`] : [])].flatMap((k) => comp.contributions(k)), bonus = applyAdjust(char, key, (ability ? comp.stat(ability) : 0) + profPart + extra.reduce((n, x) => n + x.amount, 0))
  const set = char.statAdjust?.override?.[key]
  const parts: Part[] = set != null ? [{ amount: bonus, label: 'Set by hand', keep: true }] : addsUp([
    ...(ability ? [{ amount: comp.stat(ability), label: reg.rules.abilities.find((a) => a.id === ability)?.name ?? ability, keep: true }] : []),
    { amount: profPart, label: lv === 'half' ? 'Half proficiency' : 'Proficiency', sub: lv === 'expertise' ? 'Expertise, doubled' : undefined },
    ...extra.map((x) => ({ amount: x.amount, label: x.label })),
    ...(char.statAdjust?.others?.[key] ?? []).map((m) => ({ amount: m.amount || 0, label: m.note || 'Your own modifier' })),
  ], bonus)
  const skills = char.toolSkills?.[id] ?? (item as { skills?: string[] } | undefined)?.skills ?? []
  const advSkills = lv === 'none' || lv === 'half' ? [] : skills.filter((s) => ['prof', 'expertise'].includes(comp.profLevel(`skill.${s}`)))
  return {
    id, key, name, utilize: t?.utilize, ability, defaultAbility, abilityOverridden, level: lv, proficient: lv === 'prof' || lv === 'expertise',
    profPart, bonus, parts, skills, advantage: advSkills.length > 0, advSkills, profOverridden: char.profOverride?.[key] !== undefined,
    setOverride: set != null,
  }
}

/** Known entries of a kind, to pick from (tools include variants such as each Gaming Set). */
export function knownProfs(kind: string, reg: Registry): { key: string; name: string; group?: string }[] {
  const items = offered(reg.items)
  if (kind === 'armor') return [['light', 'Light armor'], ['medium', 'Medium armor'], ['heavy', 'Heavy armor'], ['shield', 'Shields']].map(([id, n]) => ({ key: `armor.${id}`, name: n }))
  if (kind === 'weapon') return [
    { key: 'weapon.simple', name: 'Simple weapons', group: 'Categories' }, { key: 'weapon.martial', name: 'Martial weapons', group: 'Categories' },
    ...items.filter((i) => i.type === 'weapon' && !i.rarity && !i.variants).sort((a, b) => a.name.localeCompare(b.name))
      .map((i) => ({ key: `weapon.${i.id}`, name: i.name, group: i.category === 'martial' ? 'Martial' : 'Simple' })),
  ]
  if (kind === 'tool') return items.filter((i) => i.type === 'tool').flatMap((i) => i.variants?.length
    ? i.variants.map((v) => ({ key: `tool.${v.id}`, name: v.name ?? v.id, group: i.name }))
    : [{ key: `tool.${i.id}`, name: i.name, group: i.toolKind === 'artisan' ? "Artisan's tools" : 'Other tools' }]).sort((a, b) => (a.group ?? '').localeCompare(b.group ?? '') || a.name.localeCompare(b.name))
  if (kind === 'language') return (reg.rules.languages ?? []).map((l) => ({ key: `language.${l.id ?? slug(l.name)}`, name: l.name, group: (l as { category?: string }).category === 'rare' ? 'Rare languages' : 'Standard languages' }))
  return []
}
