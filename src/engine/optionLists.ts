// The lists options are in (fighting styles, maneuvers…), and what can take an option, for the editor and the Rules page.
import type { Registry } from './types'

/** Every list there is: its id, name, and how many options it holds */
export function optionLists(reg: Registry): { id: string; name: string; n: number }[] {
  const m = new Map<string, { id: string; name: string; n: number }>()
  for (const o of Object.values(reg.options)) {
    const l = m.get(o.list) ?? { id: o.list, name: o.listName ?? o.list, n: 0 }
    l.n++; m.set(o.list, l)
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/** What can take an option, grouped: "class:fighter" and its name */
export function takers(reg: Registry): [string, [string, string][]][] {
  const of = (prefix: string, coll: Record<string, { name: string }>) => Object.entries(coll).map(([id, d]): [string, string] => [`${prefix}:${id}`, d.name]).sort((a, b) => a[1].localeCompare(b[1]))
  return [['Classes', of('class', reg.classes)], ['Subclasses', of('subclass', reg.subclasses)], ['Species', of('species', reg.species)], ['Backgrounds', of('bg', reg.backgrounds)], ['Feats', of('feat', reg.feats)]]
}

/** What one is called: "Fighter", "Battle Master" */
export const takerName = (reg: Registry, key: string) => takers(reg).flatMap(([, l]) => l).find(([k]) => k === key)?.[1] ?? key.slice(key.indexOf(':') + 1)
