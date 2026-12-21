import type { Character } from './types'

/**
 * Temporary hit points under three rules (Rules step → Optional rules → Temporary hit points):
 *  - standard: one pool; gaining temp HP keeps whichever is higher (PHB).
 *  - sources:  homebrew; each source is its own pool and different sources stack. Gaining from a
 *              source you already have keeps the higher of the two.
 *  - stacking: like sources, but a source with a max set adds up to that max instead.
 * Damage comes off the sources in list order.
 */
export type TempMode = 'standard' | 'sources' | 'stacking'
export type TempSource = { name: string; amount: number; max?: number | null; color?: string }

/** Default colours for sources without one, in order. */
export const TEMP_COLORS = ['#5aaee8', '#b07be6', '#4fc2a8', '#e3a14a', '#e66fa0', '#9fb84a']
export const sourceColor = (list: TempSource[], i: number) => list[i]?.color ?? TEMP_COLORS[i % TEMP_COLORS.length]
/** The source damage would come off next. */
export const activeSource = (list: TempSource[]) => list.findIndex((s) => s.amount > 0)

/** Gain temp HP into an existing source by its position (quick add from the sheet). */
export function gainInto(hp: Hp, mode: TempMode, i: number, amount: number): Hp {
  const s = tempSourcesOf(hp)[i]
  return s ? gainTemp(hp, mode, amount, s.name) : hp
}
type Hp = Character['hp']

/** From the rule options: tempHp (standard | sources) + tempSelfStack. Old saves may hold 'stacking' directly. */
export const tempModeOf = (opts: Record<string, unknown>): TempMode =>
  opts.tempHp === 'stacking' ? 'stacking' : opts.tempHp === 'sources' ? (opts.tempSelfStack ? 'stacking' : 'sources') : 'standard'
export const tempSourcesOf = (hp: Hp): TempSource[] =>
  hp.tempSources ?? (hp.temp > 0 ? [{ name: 'Temporary hit points', amount: hp.temp }] : [])
const withSources = (hp: Hp, list: TempSource[]): Hp => {
  const kept = list.filter((s) => s.amount > 0 || s.max)
  return { ...hp, tempSources: kept, temp: kept.reduce((n, s) => n + Math.max(0, s.amount), 0) }
}

export function gainTemp(hp: Hp, mode: TempMode, amount: number, name = ''): Hp {
  if (amount <= 0) return hp
  if (mode === 'standard') return { ...hp, temp: Math.max(hp.temp, amount), tempSources: undefined }
  const label = name.trim() || 'Temporary hit points'
  const list = tempSourcesOf(hp).map((s) => ({ ...s }))
  const same = list.find((s) => s.name.toLowerCase() === label.toLowerCase())
  if (!same) list.push({ name: label, amount })
  else if (mode === 'stacking' && same.max) same.amount = Math.min(same.max, same.amount + amount)
  else same.amount = Math.max(same.amount, amount)
  return withSources(hp, list)
}

export const setSources = (hp: Hp, list: TempSource[]) => withSources(hp, list)

/** Take damage off temp HP first; returns the new hp and the damage left over for real hit points. */
export function damageTemp(hp: Hp, mode: TempMode, damage: number): { hp: Hp; left: number } {
  if (mode === 'standard' || !hp.tempSources) {
    const used = Math.min(hp.temp, damage)
    return { hp: { ...hp, temp: hp.temp - used, tempSources: hp.tempSources && hp.temp - used === 0 ? [] : hp.tempSources }, left: damage - used }
  }
  let left = damage
  const list = hp.tempSources.map((s) => {
    const used = Math.min(s.amount, left); left -= used
    return { ...s, amount: s.amount - used }
  })
  return { hp: withSources(hp, list), left }
}
