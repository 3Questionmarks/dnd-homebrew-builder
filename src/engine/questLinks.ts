import type { Quest } from './types'

/** A quest's links, reading older saves ("part of" = a required link, "led from" = a plain one; both → required). */
export function linksOf(q: Quest): { id: string; required?: boolean }[] {
  if (q.links) return q.links
  const out: { id: string; required?: boolean }[] = []
  if (q.parent) out.push({ id: q.parent, required: true })
  for (const f of q.ledFrom ?? []) if (!out.some((l) => l.id === f)) out.push({ id: f })
  return out
}
/** the quests this one must be completed for */
export const reqOf = (q: Quest) => linksOf(q).filter((l) => l.required).map((l) => l.id)
/** the quests this one led on from */
export const ledOf = (q: Quest) => linksOf(q).filter((l) => !l.required).map((l) => l.id)
