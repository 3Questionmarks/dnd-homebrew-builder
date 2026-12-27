// Looking effects up. An effect with `pick` is about one skill or tool, chosen when it goes on, and the choice is part
// of its id: "helped:skill.athletics". So the same effect can be on twice for two skills, each with its own time left
// and its own giver, and everything that keeps ids works as it does for any other.
import { curseEffect } from './curses'
import { profName } from './describe'
import { powerEffect } from './powers'
import type { EffectDef, Registry } from './types'

/** "helped:skill.athletics" → "helped" */
export const baseEffect = (id: string) => id.split(':', 1)[0]
export const withPick = (id: string, pick?: string) => (pick ? `${id}:${pick}` : id)

/** The effect with this id, its {pick} filled in. */
export function effectDef(reg: Registry, id: string): EffectDef | undefined {
  const defs = reg.rules.effects ?? [], whole = defs.find((d) => d.id === id)
  if (whole || !id.includes(':')) return whole
  if (id.startsWith('item:') || id.startsWith('used:')) return powerEffect(reg, id)
  if (id.startsWith('curse:')) return curseEffect(reg, id)
  const base = baseEffect(id), pick = id.slice(base.length + 1), d = defs.find((x) => x.id === base)
  if (!d?.pick) return undefined
  const name = profName(pick, reg)
  const fill = <T>(v: T): T => (typeof v === 'string' ? v.replaceAll('{pick}', pick).replaceAll('{pickName}', name)
    : Array.isArray(v) ? v.map(fill)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [fill(k), fill(x)])) : v) as T
  return { ...fill(d), id, name: `${d.name} (${name})`, pick: undefined }
}
export const effectName = (reg: Registry, id: string) => effectDef(reg, id)?.name ?? id

/** Which of these effects end when a D20 Test with these keys is rolled (see K in ui/rolls.tsx). */
export const endedByRoll = (reg: Registry, ids: string[], keys: string[]) => ids.filter((id) => effectDef(reg, id)?.endsOnRoll?.some((k) => keys.includes(k)))

/** What an effect with `pick` can be about. */
export function pickChoices(reg: Registry): { key: string; name: string }[] {
  const tools = Object.values(reg.items).filter((i) => i.type === 'tool' && !i.switchedOff && !i.baseOptions?.length)
  return [
    ...reg.rules.skills.map((s) => ({ key: `skill.${s.id}`, name: s.name })),
    ...tools.map((t) => ({ key: `tool.${t.id}`, name: t.name })).sort((a, b) => a.name.localeCompare(b.name)),
  ]
}
