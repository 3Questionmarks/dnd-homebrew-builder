import type { Computed, ComputedAttack } from '../engine/compute'
import { untyped, type RollMode } from '../engine/dice'
import { round, type Part } from '../engine/explain'
import { d20Test, K, short } from './rolls'

// The tooltip on a worked-out number: what it is, each thing that adds to it, and what it comes to.
// Goes on an element as {...calcTip(…)}; floatTips.ts draws it.

export interface CalcTip { head: string; total: string; rows: CalcRow[]; /** what only a roll adds */ rolled?: CalcRow[]; note?: string; /** the whole roll, for its average, SD and range; `how`: what it's rolled with */ roll?: { expr: string; how?: string } }
export interface CalcRow { n: string; label: string; sub?: string; cls?: string }

const plus = (n: number, fmt: (n: number) => string = (x) => x.toLocaleString()) => `${n < 0 ? '−' : '+'}${fmt(Math.abs(round(n)))}`
const plain = (n: number, fmt: (n: number) => string = (x) => x.toLocaleString()) => `${n < 0 ? '−' : ''}${fmt(Math.abs(round(n)))}`
const attr = (t: CalcTip) => ({ 'data-calc': JSON.stringify(t) })

interface How { /** what the number is itself a bonus: its first amount has a sign too */ bonus?: boolean; fmt?: (n: number) => string; note?: string }
const rowsOf = (parts: Part[], { bonus, fmt }: How): CalcRow[] => parts.map((p, i) => (p.dice
  ? { n: `${i ? '+' : ''}${p.dice}`, label: p.label, sub: p.sub ?? p.type, cls: p.type && `dmg-${p.type.toLowerCase()}` }
  : { n: i || bonus ? plus(p.amount, fmt) : plain(p.amount, fmt), label: p.label, sub: p.sub, cls: p.amount < 0 ? 'neg' : undefined }))

export function partsTip(head: string, total: number, parts: Part[], how: How = {}) {
  return attr({ head, total: (how.bonus ? plus : plain)(total, how.fmt), rows: rowsOf(parts, how), note: how.note })
}

/** A stat's tooltip. */
export const statTip = (comp: Computed, stat: string, head: string, how?: How) => partsTip(head, comp.stat(stat), comp.explain(stat), how)

/** What effects add to a roll with these keys: Bless's 1d4, Exhaustion's penalty. */
const rolledRows = (comp: Computed, keys: string[]): CalcRow[] => comp.rollMods(keys).bonus.map((b) => {
  const n = /^[-+]/.test(b.expr) ? b.expr.replace(/^-/, '−') : `+${b.expr}`
  return { n, label: short(b.source).split(': ').at(-1)!, cls: n.startsWith('−') ? 'neg' : 'bonus' }
})

/** How a roll is made, besides what effects do to it: the Advantage toggle, and Advantage or Disadvantage of its own. */
interface Rolled { mode?: RollMode; adv?: string[]; dis?: string[] }

/** The tooltip of a number you roll with, given its parts. */
export function rollTip(comp: Computed, head: string, total: number, parts: Part[], keys: string[], { mode = 'normal', adv, dis }: Rolled = {}) {
  const t = d20Test(comp, mode, total, keys, adv, dis)
  return attr({ head, total: plus(total), rows: rowsOf(parts, { bonus: true }), rolled: rolledRows(comp, keys),
    roll: { expr: t.expr, how: t.mode === 'normal' ? undefined : `With ${t.mode === 'advantage' ? 'Advantage' : 'Disadvantage'}` } })
}

export const hitTip = (comp: Computed, a: ComputedAttack, how?: Rolled) => rollTip(comp, `${a.name} to hit`, a.toHit ?? 0, a.hitParts, K.attack(a.ranged, a.ability), { dis: a.dis, adv: a.adv, ...how })

/** Dice with nothing to break down: what they come to. */
export const diceTip = (head: string, expr: string) => attr({ head, total: untyped(expr), rows: [], roll: { expr: untyped(expr) } })

/** `two`: held in both hands; `crit`: what the next roll is as a critical hit, null when no formula says it. */
export function damageTip(a: ComputedAttack, two = false, crit?: string | null) {
  const parts = two && a.altDamageParts ? a.altDamageParts : a.damageParts
  if (!parts.length) return {}
  const rows = rowsOf(parts, {}), total = untyped(two && a.altDamage ? a.altDamage : a.damage)
  return attr({ head: `${a.name} damage`, total, rows, roll: crit === null ? undefined : { expr: crit ?? total, how: crit ? `Critical hit: ${untyped(crit)}` : undefined } })
}
