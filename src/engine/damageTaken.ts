import type { Computed } from './compute'

/**
 * Damage taken by type. The order is the rules' own: adjustments first (half from the save, features that halve
 * or reduce), then Resistance, then Vulnerability; Immunity takes that type away altogether.
 */
export interface DamagePart { amount: number; /** none: untyped, which no defence applies to */ type?: string; /** defences that don't count this time */ ignore?: Defence[]; /** it comes from magic: a spell, a magic weapon */ magical?: boolean }
export type Defence = 'resist' | 'immune' | 'vulnerable'
export interface DamageFrom { from: 'attack' | 'save' | 'other'; /** the save's ability */ save?: string; /** you succeeded */ saved?: boolean; /** a success takes half, rather than none */ half?: boolean }
export type LessDamage = Computed['lessDamage'][number]
/** A reduction in use; `amount` is what its `reduce` came to. */
export interface Reduction { by: LessDamage; amount?: number }

const DEFENCES: Defence[] = ['immune', 'resist', 'vulnerable']
/** The defences against damage of this type: ones to it, or to all damage, and to magical or non-magical damage where it's that. */
export const defencesOf = (comp: Pick<Computed, 'defenses'>, type?: string, magical = false): Defence[] => {
  if (!type) return []
  const keys = (k: Defence) => [type, 'all'].flatMap((t) => [`${k}.${t}`, `${k}.${t}.${magical ? 'magical' : 'nonmagical'}`])
  return DEFENCES.filter((k) => comp.defenses.some((d) => !d.suppressed && keys(k).includes(d.key)))
}
/** A defence's key in parts: its kind, its damage type ('all' for any), and whether only magical or non-magical damage. */
export const defenceParts = (key: string) => { const [kind, type, magic] = key.split('.'); return { kind, type, magic: magic as 'magical' | 'nonmagical' | undefined } }
const magicFits = (l: LessDamage, p: DamagePart) => !l.magic || (l.magic === 'magical') === !!p.magical

/** Whether a reduction could apply to this damage. */
export function reductionFits(l: LessDamage, src: DamageFrom, parts: DamagePart[]) {
  if (l.from && l.from !== src.from) return false
  if (l.save && !(src.from === 'save' && src.save && l.save.includes(src.save))) return false
  if (l.evasion && !(src.from === 'save' && src.half)) return false
  return (!l.types && !l.magic) || parts.some((p) => (!l.types || (!!p.type && l.types.includes(p.type))) && magicFits(l, p))
}

/** Half of the total, rounded down once: with several odd amounts, the first ones keep the spare points. */
function halve(ns: number[], on: boolean[]) {
  const sum = (l: number[]) => l.reduce((a, n, i) => a + (on[i] ? n : 0), 0)
  const out = ns.map((n, i) => (on[i] ? Math.floor(n / 2) : n))
  let spare = Math.floor(sum(ns) / 2) - sum(out)
  return out.map((n, i) => (spare > 0 && on[i] && ns[i] % 2 ? (spare--, n + 1) : n))
}

/** What each part comes to, and the total. */
export function damageTaken(parts: DamagePart[], src: DamageFrom, reductions: Reduction[], defences: (type?: string, magical?: boolean) => Defence[], other = 0): { parts: number[]; total: number } {
  const used = reductions.filter((r) => reductionFits(r.by, src, parts))
  const all = parts.map(() => true)
  const hits = (r: Reduction) => parts.map((p) => (!r.by.types || (!!p.type && r.by.types.includes(p.type))) && magicFits(r.by, p))
  const defs = parts.map((p) => defences(p.type, p.magical).filter((d) => !p.ignore?.includes(d)))
  let ns = parts.map((p) => Math.max(0, Math.floor(p.amount) || 0))

  if (src.from === 'save') {
    const evasion = used.some((r) => r.by.evasion)
    if (src.saved && (!src.half || evasion)) ns = ns.map(() => 0)
    else if (src.saved || evasion) ns = halve(ns, all)
  }
  for (const r of used) if (r.by.halve) ns = halve(ns, hits(r))
  // a flat reduction comes off whatever would hurt most first
  const weight = (i: number) => (defs[i].includes('immune') ? 0 : (defs[i].includes('resist') ? 1 : 2) * (defs[i].includes('vulnerable') ? 2 : 1))
  const order = parts.map((_, i) => i).sort((a, b) => weight(b) - weight(a) || a - b)
  const takeOff = (n: number, on: boolean[]) => { for (const i of order) if (on[i]) { const x = Math.min(ns[i], n); ns[i] -= x; n -= x } }
  // the ones limited to a type first, so the rest isn't spent on what they'd have covered
  const flat = used.filter((r) => (r.amount ?? 0) > 0)
  for (const r of [...flat.filter((x) => x.by.types), ...flat.filter((x) => !x.by.types)]) takeOff(r.amount!, hits(r))
  takeOff(Math.max(0, other), all)

  // Resistance and Vulnerability are per type, so parts of the same type round together
  for (const type of new Set(parts.map((p) => p.type))) {
    for (const d of ['resist', 'vulnerable', 'immune'] as const) {
      const on = parts.map((p, i) => p.type === type && defs[i].includes(d))
      if (!on.includes(true)) continue
      ns = d === 'resist' ? halve(ns, on) : ns.map((n, i) => (on[i] ? (d === 'immune' ? 0 : n * 2) : n))
    }
  }
  return { parts: ns, total: ns.reduce((a, n) => a + n, 0) }
}
