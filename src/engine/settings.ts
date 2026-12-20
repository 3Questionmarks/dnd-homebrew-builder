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
    hpMode: s.hpMode ?? 'fixed',
    hpRolls: s.hpRolls ?? [],
    hpBonus: s.hpBonus ?? 0,
    hpOverride: s.hpOverride ?? null,
    abilityMethod: s.abilityMethod ?? 'manual',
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

export const POINT_BUY_COST: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 }
export const POINT_BUY_BUDGET = 27
