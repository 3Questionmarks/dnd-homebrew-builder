import type { InventoryEntry, ItemDef, Project, ProjectMaterial } from './types'

// Something still being made is an item too: it holds its project (`entry.project`), so it can be carried, stored and
// handed over, and whoever has it goes on with the work. Its name and weight are worked out from the project.

export const UNFINISHED = 'unfinished'
type Look = (e: InventoryEntry) => ItemDef | undefined

/** The part of the work that can be done without a material: none, unless it's a special one that says so. */
export const without = (m: ProjectMaterial) => (m.special ? Math.min(100, Math.max(0, m.without ?? 0)) / 100 : 0)
/** How many of a material the work so far takes. They go in whole: one that's been started on is used. */
export function takenBy(p: Project, m: ProjectMaterial): number {
  const done = p.hours ? Math.min(1, p.done / p.hours) : 1, w = without(m), used = done >= 1 ? 1 : done <= w ? 0 : (done - w) / (1 - w)
  return Math.ceil(m.qty * used - 1e-6)
}
/** How many of a material are in the work. */
export const usedUp = (p: Project, m: ProjectMaterial) => (m.link ? m.have ?? 0 : Math.min(m.have ?? 0, takenBy(p, m)))

const weighs = (it?: ItemDef) => (it?.weight ?? 0) / (it?.bundle || 1)
/** What it is while it's being made. It weighs what has gone into it or, where no material has a weight, that much of the finished thing's. */
export function unfinishedItem(p: Project, look: Look): ItemDef {
  const makes = p.makes && look(p.makes), n = p.makes?.qty ?? 1, part = p.hours ? Math.min(1, p.done / p.hours) : 1
  const mats = (p.materials ?? []).map((m) => [m, m.item ? weighs(look(m.item)) : 0] as const)
  const weight = mats.some(([, w]) => w) ? mats.reduce((t, [m, w]) => t + usedUp(p, m) * w, 0) : weighs(makes) * n * part
  const hours = (x: number) => (Math.round(x * 100) / 100).toLocaleString(), used = mats.flatMap(([m]) => (m.name ? [`${usedUp(p, m)} of ${m.qty} ${m.name}`] : []))
  return {
    id: UNFINISHED, name: `${makes ? `${n > 1 ? `${n} × ` : ''}${makes.name}` : p.name || 'Project'} (in progress)`, type: 'gear', weight: Math.round(weight * 100) / 100, ...(makes?.rarity ? { rarity: makes.rarity } : {}),
    description: `${Math.floor(part * 100)}% done: ${hours(p.done)} of ${hours(p.hours)} hours.${used.length ? `\n\nMaterials used: ${used.join(', ')}.` : ''}`,
  }
}
/** Whether it's something that's made, and there's already something of it. */
export const isThing = (p: Project) => !p.finished && p.kind !== 'train' && p.kind !== 'study' && (!!p.makes || p.kind !== 'other')
