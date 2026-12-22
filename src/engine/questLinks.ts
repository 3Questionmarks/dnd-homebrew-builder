import type { Quest } from './types'

/** A quest's links, reading older saves ("part of" = a required link, "led from" = a plain one; both → required). */
export function linksOf(q: Quest): { id: string; required?: boolean }[] {
  if (q.links) return q.links.filter((l) => l.id !== q.id) // never itself
  const out: { id: string; required?: boolean }[] = []
  if (q.parent) out.push({ id: q.parent, required: true })
  for (const f of q.ledFrom ?? []) if (!out.some((l) => l.id === f)) out.push({ id: f })
  return out.filter((l) => l.id !== q.id)
}
/** the quests this one must be completed for */
export const reqOf = (q: Quest) => linksOf(q).filter((l) => l.required).map((l) => l.id)
/** the quests this one led on from */
export const ledOf = (q: Quest) => linksOf(q).filter((l) => !l.required).map((l) => l.id)

/**
 * Links that close a loop (A → B → … → A), as "owner>to" keys. Older saves, or links made before loops were
 * refused everywhere, can hold one: the list and the map leave these out of their layout and mark them so they can be removed.
 */
export function loopLinks(qs: Quest[]): Set<string> {
  const byId = new Map(qs.map((q) => [q.id, q]))
  const state = new Map<string, 1 | 2>() // 1 = on the current path, 2 = done
  const out = new Set<string>()
  const visit = (start: string) => {
    // iterative DFS, so a long chain can't overflow the stack
    const stack: { id: string; i: number }[] = [{ id: start, i: 0 }]
    state.set(start, 1)
    while (stack.length) {
      const top = stack[stack.length - 1]
      const ls = linksOf(byId.get(top.id)!).filter((l) => byId.has(l.id))
      if (top.i >= ls.length) { state.set(top.id, 2); stack.pop(); continue }
      const to = ls[top.i++].id
      const st = state.get(to)
      if (st === 1) out.add(`${top.id}>${to}`)
      else if (!st) { state.set(to, 1); stack.push({ id: to, i: 0 }) }
    }
  }
  for (const q of qs) if (!state.has(q.id)) visit(q.id)
  return out
}
