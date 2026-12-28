// Who a spell goes on: you, others in the party, and others who have no sheet here.

/** `party`: characters by their online id. `others`: how many without a sheet. */
export interface Targets { me: boolean; party: string[]; others: number }
export const countOf = (t: Targets) => (t.me ? 1 : 0) + t.party.length + t.others

/** Pick or drop one. Where the spell reaches one creature another pick takes its place, otherwise no more than it reaches. */
export function pickTarget(t: Targets, who: 'me' | 'others' | { party: string }, limit: number): Targets {
  const none: Targets = { me: false, party: [], others: 0 }, on = who === 'me' ? t.me : who === 'others' ? t.others > 0 : t.party.includes(who.party)
  if (on) return who === 'me' ? { ...t, me: false } : who === 'others' ? { ...t, others: 0 } : { ...t, party: t.party.filter((x) => x !== who.party) }
  if (limit > 1 && countOf(t) >= limit) return t
  const from = limit > 1 ? t : none
  return who === 'me' ? { ...from, me: true } : who === 'others' ? { ...from, others: 1 } : { ...from, party: [...from.party, who.party] }
}
/** How many of those without a sheet, from 1 to what's left of its reach. */
export const setOthers = (t: Targets, n: number, limit: number): Targets => ({ ...t, others: Math.max(1, Math.min(Math.floor(n) || 1, limit - countOf({ ...t, others: 0 }))) })
/** A spell that heals everyone in its area picks nobody when it's cast. */
export const healsArea = (d: { area?: string; targets?: number; heal?: string; also?: { heal?: string }[] }) => !!d.area && !d.targets && !!(d.heal || d.also?.some((p) => p.heal))
