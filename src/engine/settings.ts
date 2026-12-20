import type { Character, CharacterSettings, Registry } from './types'

export function settingsOf(char: Character, reg: Registry): CharacterSettings {
  const s = char.settings ?? {}
  const options: Record<string, boolean | string> = {}
  for (const o of reg.rules.options ?? []) {
    options[o.id] = s.options?.[o.id] ?? o.default ?? (o.type === 'select' ? o.values?.[0]?.id ?? '' : false)
  }
  return {
    advancement: s.advancement ?? 'milestone',
    xp: s.xp ?? 0,
    startingLevel: s.startingLevel ?? 1,
    hpMode: s.hpMode ?? 'fixed',
    hpRolls: s.hpRolls ?? [],
    hpBonus: s.hpBonus ?? 0,
    hpAdjust: s.hpAdjust ?? [],
    hpOverride: s.hpOverride ?? null,
    abilityMethod: s.abilityMethod ?? 'manual',
    pointBuy: { budget: 27, min: 8, max: 15, ...s.pointBuy },
    options,
    disabledBooks: s.disabledBooks ?? [],
  }
}

/** Formula variables for rule options: option.<id> (bool -> 1/0, select -> index) and option.<id>.<value>. */
export function optionVar(name: string, st: CharacterSettings, reg: Registry): number | undefined {
  if (!name.startsWith('option.')) return undefined
  const [, id, value] = name.split('.')
  const def = reg.rules.options?.find((o) => o.id === id)
  if (!def) return 0
  const v = st.options[id]
  if (def.type === 'select') {
    if (value) return v === value ? 1 : 0
    return Math.max(0, def.values?.findIndex((x) => x.id === v) ?? 0)
  }
  return v ? 1 : 0
}

export function levelForXp(xp: number, reg: Registry) {
  const t = reg.rules.xpTable ?? []
  let lv = 1
  t.forEach((need, i) => { if (xp >= need) lv = i + 1 })
  return Math.min(lv, reg.rules.maxLevel)
}

export function allBooks(reg: Registry) {
  const books = new Map<string, number>()
  for (const coll of [reg.classes, reg.subclasses, reg.species, reg.backgrounds, reg.feats, reg.items]) {
    for (const e of Object.values(coll)) books.set(e.book ?? 'Core Rules', (books.get(e.book ?? 'Core Rules') ?? 0) + 1)
  }
  return [...books.entries()].sort(([a], [b]) => a.localeCompare(b))
}

/** The registry as this character sees it: content from switched-off books is removed. */
export function viewFor(reg: Registry, st: CharacterSettings): Registry {
  if (st.disabledBooks.length === 0) return reg
  const off = new Set(st.disabledBooks)
  const keep = <T extends { book?: string }>(c: Record<string, T>) =>
    Object.fromEntries(Object.entries(c).filter(([, e]) => !off.has(e.book ?? 'Core Rules')))
  return {
    ...reg,
    classes: keep(reg.classes), subclasses: keep(reg.subclasses), species: keep(reg.species),
    backgrounds: keep(reg.backgrounds), feats: keep(reg.feats), items: keep(reg.items),
  }
}

const STD_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 }
/** Point-buy cost of a score: the standard table for 8-15; each point below 8 refunds 1, each above 15 costs 2 more. */
export function pointCost(score: number) {
  if (score in STD_COST) return STD_COST[score]
  return score < 8 ? score - 8 : 9 + (score - 15) * 2
}

export const HP_MODES: { id: CharacterSettings['hpMode']; name: string; description: string }[] = [
  { id: 'fixed', name: 'Fixed (average)', description: 'Take the average roll every level after 1st.' },
  { id: 'max', name: 'Fixed (max)', description: 'Take the maximum roll every level after 1st.' },
  { id: 'manual', name: 'Manual', description: 'Type in the hit points gained at each level.' },
  { id: 'rolled', name: 'Rolled', description: 'Roll your hit die each level and keep the result.' },
  { id: 'rolled_reroll1', name: 'Rolled (re-roll 1s)', description: 'Roll your hit die, re-rolling any 1 until you get something else.' },
  { id: 'rolled_avgfloor', name: 'Rolled (average floor)', description: 'Roll your hit die; if it comes up below the average, use the average.' },
]

/** HP gained at one level after 1st, before Con, for the character's HP mode. */
export function hpForLevel(st: CharacterSettings, hitDie: number, i: number) {
  const avg = Math.floor(hitDie / 2) + 1
  const v = st.hpRolls[i]
  switch (st.hpMode) {
    case 'fixed': return avg
    case 'max': return hitDie
    case 'rolled_avgfloor': return Math.max(v ?? avg, avg)
    default: return v ?? avg
  }
}
