// Looking effects up. An effect with `pick` is about one skill or tool, chosen when it goes on, and the choice is part
// of its id: "helped:skill.athletics". So the same effect can be on twice for two skills, each with its own time left
// and its own giver, and everything that keeps ids works as it does for any other.
import { lastingRounds } from './timed'
import { attuneEffect } from './attunement'
import { curseEffect } from './curses'
import { profName } from './describe'
import { itemSpellEffect } from './itemSpells'
import { powerEffect } from './powers'
import { casterEffect, spellEffect } from './spellEffects'
import { fillPick } from './traits'
import type { EffectDef, Registry } from './types'

/** "helped:skill.athletics" → "helped", "dashing#2" → "dashing" */
export const baseEffect = (id: string) => id.split(/[:#]/, 1)[0]
export const withPick = (id: string, pick?: string) => (pick ? `${id}:${pick}` : id)

/** The effect with this id, its {pick} filled in. */
const asTimed = new WeakMap<EffectDef, { rounds: number; def: EffectDef }>()
/** One that lasts days, months or years, with that in rounds by the calendar in use, outlasting rests. */
function timed(d: EffectDef): EffectDef {
  const rounds = lastingRounds(d.lasts)
  if (rounds === undefined) return d
  const was = asTimed.get(d)
  if (was?.rounds === rounds) return was.def
  const def = { ...d, duration: rounds, rest: d.rest ?? 'outlasts' as const }
  asTimed.set(d, { rounds, def })
  return def
}

export function effectDef(reg: Registry, id: string): EffectDef | undefined {
  const defs = reg.rules.effects ?? [], whole = defs.find((d) => d.id === id)
  if (whole) return timed(whole)
  if (!id.includes(':')) { const d = id.includes('#') ? defs.find((x) => x.stacks && x.id === baseEffect(id)) : undefined; return d && { ...timed(d), id } }
  if (id.startsWith('item:') || id.startsWith('used:')) return powerEffect(reg, id)
  if (id.startsWith('attune:') || id.startsWith('drain:')) return attuneEffect(reg, id)
  if (id.startsWith('curse:')) return curseEffect(reg, id)
  if (id.startsWith('rested:')) { const d = reg.spells[id.slice(7)]; return d && { id, name: `${d.name} used`, description: `You can't be affected by ${d.name} again until you finish a Long Rest.`, link: d.link, page: d.page, rest: 'ends' } }
  if (id.startsWith('spell:')) return spellEffect(reg, id)
  if (id.startsWith('caster:')) return casterEffect(reg, id)
  if (id.startsWith('on:')) return itemSpellEffect(reg, id)
  const base = baseEffect(id), pick = id.slice(base.length + 1), d = defs.find((x) => x.id === base)
  if (!d?.pick) return undefined
  const name = profName(pick, reg)
  return { ...fillPick(d, pick, name), id, name: `${d.name} (${name})`, pick: undefined }
}
/** Every time this effect is on, the last one last: ["dashing", "dashing#2"]. */
export const timesOn = (on: string[], id: string) => on.filter((x) => x === id || (!x.includes(':') && x.startsWith(`${id}#`)))
/** The id for one more of an effect that stacks. */
export function oneMore(on: string[], id: string): string {
  if (!on.includes(id)) return id
  let n = 2
  while (on.includes(`${id}#${n}`)) n++
  return `${id}#${n}`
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
