import { hoursIn } from '../engine/calendar'
import type { CharacterSettings, Registry } from '../engine/types'
import { makeUnits } from '../engine/units'
import { offSummary } from './Sources'

/** How a rule is set, in a few words. Undefined for one that's too much to say. */
export function ruleText(id: string, st: CharacterSettings, reg: Registry): string | undefined {
  const o = reg.rules.options?.find((x) => `option.${x.id}` === id), v = o && st.options[o.id]
  if (o) return o.type === 'select' ? o.values?.find((x) => x.id === v)?.name ?? '' : typeof v === 'boolean' ? (v ? 'On' : 'Off') : o.unit === 'lb' && typeof v === 'number' ? makeUnits(st.units).weight(v) : String(v ?? 'As in D&D 2024')
  const names: Record<string, string> = {
    advancement: [st.advancement === 'xp' ? 'Experience points' : 'Milestone', st.maxLevel !== null && st.maxLevel !== reg.rules.maxLevel && `up to level ${st.maxLevel}`, st.advancement === 'xp' && st.xpTable && 'its own XP for each level'].filter(Boolean).join(', '), hp: { fixed: 'Fixed', rolled: 'Rolled', manual: 'Manual' }[st.hpMode],
    scores: { manual: 'Manual', rolled: 'Rolled', standard: `Standard array (${st.standardArray.join(', ')})`, pointbuy: `Point buy (${st.pointBuy.budget} points)` }[st.abilityMethod],
    dice: { fair: 'Fair dice', basic: 'Basic dice', karmic: 'Karmic dice' }[st.rng.method], calendar: `${st.calendar.months.length} months${hoursIn(st.calendar) === 24 ? '' : `, ${hoursIn(st.calendar)}-hour days`}`,
    books: offSummary(st.sourcesOff, reg, false), homebrew: offSummary(st.homebrewOff, reg, true),
    equipSlots: reg.rules.options?.find((x) => x.id === 'equipSlots')?.values?.find((x) => x.id === st.options.equipSlots)?.name ?? '',
    exhaustion: reg.rules.options?.find((x) => x.id === 'exhaustionRule')?.values?.find((x) => x.id === st.options.exhaustionRule)?.name ?? '',
  }
  return names[id]
}
