// Exhaustion by the Rules option: the level you die at, how many levels a Long Rest removes, and (for Custom)
// what each level does, as a table with one row per level.
type Opts = Record<string, unknown>
const num = (o: Opts, k: string, d: number) => (typeof o[k] === 'number' && (o[k] as number) > 0 ? (o[k] as number) : d)

/** One level's totals: −d20 on D20 Tests, Speed lowered by speedFt feet then by speed %, Hit Point maximum lowered by hp %, Disadvantage on these rolls. */
export interface ExhRow { d20: number; speedFt?: number; speed: number; hp: number; dis: string[] }

export const exhMax = (o: Opts) => (o.exhaustionRule === 'custom' ? num(o, 'exhLevels', 6) : o.exhaustionRule === 'homebrew' ? 11 : 6)
/** Exhaustion levels a rest removes (Rules: 0 for a Short Rest, 1 for a Long Rest, twice that for a Full Rest by default). */
export function exhRestLevels(o: Opts, kind: 'short' | 'long' | 'full'): number {
  const v = (k: string) => (typeof o[k] === 'number' && (o[k] as number) >= 0 ? (o[k] as number) : undefined)
  // a Long Rest value saved under the old Custom setting carries over
  const long = v('exhLongRest') ?? (o.exhaustionRule === 'custom' ? v('exhPerRest') : undefined) ?? 1
  return kind === 'short' ? v('exhShortRest') ?? 0 : kind === 'long' ? long : v('exhFullRest') ?? 2 * long
}
export const clampExh = (n: number, o: Opts) => Math.max(0, Math.min(exhMax(o), n))

/** The rows a rule gives (levels 1 to death − 1). 'scalars' is Custom from its per-level settings. */
export function presetRows(rule: 'r2024' | 'r2014' | 'homebrew' | 'scalars', o: Opts, levels?: number): ExhRow[] {
  const n = (levels ?? (rule === 'homebrew' ? 11 : rule === 'scalars' ? num(o, 'exhLevels', 6) : 6)) - 1
  return Array.from({ length: Math.max(0, n) }, (_, i) => {
    const l = i + 1
    if (rule === 'r2024') return { d20: 2 * l, speedFt: 5 * l, speed: 0, hp: 0, dis: [] }
    if (rule === 'r2014') return { d20: 0, speed: l >= 5 ? 100 : l >= 2 ? 50 : 0, hp: l >= 4 ? 50 : 0, dis: l >= 3 ? ['check', 'attack', 'save'] : l >= 1 ? ['check'] : [] }
    if (rule === 'homebrew') return { d20: l, speed: Math.min(100, 20 * Math.floor(l / 2)), hp: Math.min(100, 10 * Math.ceil(l / 2)), dis: [] }
    // Custom from its settings
    const sp = Number(o.exhSpeed) || 0, at = (k: string) => Number(o[k]) || 0
    const on = (k: string) => at(k) > 0 && l >= at(k)
    return {
      d20: (Number(o.exhD20) || 0) * l,
      speedFt: sp * l,
      speed: on('exhNoMoveFrom') ? 100 : on('exhHalfSpeedFrom') ? 50 : 0,
      hp: on('exhHalfHpFrom') ? 50 : 0,
      dis: on('exhDisFrom') ? ['d20'] : [],
    }
  })
}

/** Custom's table: the one saved in Rules, sized to the death level, or one made from the per-level settings. */
export function customRows(o: Opts, table?: ExhRow[]): ExhRow[] {
  const n = num(o, 'exhLevels', 6) - 1
  if (!table?.length) return presetRows('scalars', o)
  return Array.from({ length: n }, (_, i) => table[i] ?? table[table.length - 1])
}
