// Spells that roll on a table for what happens: Confusion, Teleport, Prismatic Spray.
import { roll, type RollResult } from './dice'
import type { SpellRow, SpellTable } from './types'

export interface TableRoll { roll: RollResult; row?: SpellRow; /** the other dice of that result, with what each came to in words */ more: { name: string; roll: RollResult; says: string }[]; unit?: string }

const upTo = (r: SpellRow, pick?: string) => (typeof r.to === 'number' ? r.to : r.to[pick ?? ''] ?? 0)
/** The result for this number. */
export const rowFor = (t: SpellTable, n: number, pick?: string) => t.rows?.find((r) => n <= upTo(r, pick))
export const tablesFor = (tables: SpellTable[] | undefined, pick?: string) => (tables ?? []).filter((t) => !t.only || t.only === pick)

/** Roll on it, and again where the result says so. */
export function rollTable(t: SpellTable, spell: string, pick?: string): TableRoll[] {
  const out: TableRoll[] = [], label = t.name ? `${spell}: ${t.name}` : spell, not = new Set<number>()
  // a table can only send you back to it so often
  for (let left = 1, tries = 0; left > 0 && tries < 50; tries++) {
    const r = roll(t.dice, label)
    if (not.has(r.total)) continue
    left--
    const row = rowFor(t, r.total, pick)
    if (row?.not) not.add(row.not)
    left += row?.rolls ?? 0
    out.push({ roll: r, row, unit: t.unit, more: (row?.dice ?? []).map((d) => { const x = roll(d.dice, `${label}: ${d.name}`); return { name: d.name, roll: x, says: d.names?.[x.total - 1] ?? [x.total, d.unit].filter((y) => y !== undefined).join(' ') } }) })
  }
  return out
}
