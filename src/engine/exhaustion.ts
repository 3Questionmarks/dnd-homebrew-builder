// Exhaustion by the Rules option: the level you die at, how many levels a Long Rest removes, and (for Custom)
// what each level does, as a table with one row per level.
type Opts = Record<string, unknown>
const num = (o: Opts, k: string, d: number) => (typeof o[k] === 'number' && (o[k] as number) > 0 ? (o[k] as number) : d)

/** One level's totals: −d20 on D20 Tests, Speed lowered by speedFt feet then by speed %, Hit Point maximum lowered by hp %, Disadvantage on these rolls. */
export interface ExhRow { d20: number; speedFt?: number; speed: number; hp: number; dis: string[] }

export const exhMax = (o: Opts) => num(o, 'exhLevels', o.exhaustionRule === 'homebrew' ? 11 : 6)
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

// ---------- Custom: a list of levels, each with what it adds (every earlier level still applies) ----------
export type ExhModKind = 'd20' | 'speedFt' | 'speedPct' | 'hpPct' | 'dis' | 'noMove' | 'death'
export interface ExhMod { kind: ExhModKind; value?: number; target?: string }
export interface ExhLevel { mods: ExhMod[] }

export const EXH_MOD_NAMES: Record<ExhModKind, string> = {
  d20: 'D20 Test penalty', speedFt: 'Speed −ft', speedPct: 'Speed −%', hpPct: 'Max HP −%', dis: 'Disadvantage', noMove: 'Speed 0', death: 'Death',
}

/** Totals at each level (adding up everything from level 1). */
export function rowsFromLevels(levels: ExhLevel[]): ExhRow[] {
  const out: ExhRow[] = []
  let cur: ExhRow = { d20: 0, speedFt: 0, speed: 0, hp: 0, dis: [] }
  for (const l of levels) {
    if (l.mods.some((m) => m.kind === 'death')) break
    cur = { ...cur, dis: [...cur.dis] }
    for (const m of l.mods) {
      const v = m.value ?? 0
      if (m.kind === 'd20') cur.d20 += v
      else if (m.kind === 'speedFt') cur.speedFt = (cur.speedFt ?? 0) + v
      else if (m.kind === 'speedPct') cur.speed = Math.min(100, cur.speed + v)
      else if (m.kind === 'hpPct') cur.hp = Math.min(100, cur.hp + v)
      else if (m.kind === 'noMove') cur.speed = 100
      else if (m.kind === 'dis' && m.target && !cur.dis.includes(m.target)) cur.dis.push(m.target)
    }
    out.push(cur)
  }
  return out
}

/** The level you die at: the first level with Death, or the one after the last level. */
export const deathLevel = (levels: ExhLevel[]) => { const i = levels.findIndex((l) => l.mods.some((m) => m.kind === 'death')); return i >= 0 ? i + 1 : levels.length + 1 }

/** Totals per level → what each level adds (for presets and tables saved the old way), with Death after the last. */
export function levelsFromRows(rows: ExhRow[]): ExhLevel[] {
  const prev: ExhRow = { d20: 0, speedFt: 0, speed: 0, hp: 0, dis: [] }
  const out: ExhLevel[] = rows.map((r, i) => {
    const p = i ? rows[i - 1] : prev
    const mods: ExhMod[] = []
    if (r.d20 !== p.d20) mods.push({ kind: 'd20', value: r.d20 - p.d20 })
    if ((r.speedFt ?? 0) !== (p.speedFt ?? 0)) mods.push({ kind: 'speedFt', value: (r.speedFt ?? 0) - (p.speedFt ?? 0) })
    if (r.speed !== p.speed) mods.push(r.speed >= 100 ? { kind: 'noMove' } : { kind: 'speedPct', value: r.speed - p.speed })
    if (r.hp !== p.hp) mods.push({ kind: 'hpPct', value: r.hp - p.hp })
    for (const d of r.dis) if (!p.dis.includes(d)) mods.push({ kind: 'dis', target: d })
    return { mods }
  })
  return [...out, { mods: [{ kind: 'death' }] }]
}

export const presetLevels = (rule: 'r2024' | 'r2014' | 'homebrew', o: Opts) => levelsFromRows(presetRows(rule, o))

/** Custom's levels: as saved, or from a table saved the old way, or from the old per-level settings (or 2024 if none). */
export function customLevels(raw: Opts, levels?: ExhLevel[], table?: ExhRow[]): ExhLevel[] {
  if (levels?.length) return levels
  if (table?.length) return levelsFromRows(customRows(raw, table))
  const old = ['exhD20', 'exhSpeed', 'exhDisFrom', 'exhHalfSpeedFrom', 'exhHalfHpFrom', 'exhNoMoveFrom', 'exhLevels'].some((k) => typeof raw[k] === 'number')
  return old ? levelsFromRows(presetRows('scalars', raw)) : presetLevels('r2024', raw)
}

export type ExhRule = 'r2024' | 'r2014' | 'homebrew' | 'custom'
/** The levels for a rule: your edits to it, or the rule as written (Custom: as saved before, or 2024). */
export function levelsFor(rule: ExhRule, raw: Opts, edits?: Partial<Record<ExhRule, ExhLevel[]>>, oldLevels?: ExhLevel[], oldTable?: ExhRow[]): ExhLevel[] {
  if (edits?.[rule]?.length) return edits[rule]!
  return rule === 'custom' ? customLevels(raw, oldLevels, oldTable) : presetLevels(rule, raw)
}
