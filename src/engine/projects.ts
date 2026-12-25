import { costCp } from './coins'
import { compute, itemOf } from './compute'
import { ownRestHours, type RestKind } from './needs'
import { settingsOf } from './settings'
import { endNotices, restLength } from './timed'
import type { Character, ItemDef, Project, ProjectMaterial, Registry, Work } from './types'

// Projects: things crafted, enchanted or otherwise worked on over days of downtime, or in the hours of a rest a
// character doesn't sleep. Their time is in hours of one person's work at the usual speed; how fast it goes depends on
// the conditions and on everyone who's working on it.

const opt = (c: Character, reg: Registry, k: string, d: number) => { const v = settingsOf(c, reg).options[k]; return typeof v === 'number' && v >= 0 ? v : d }
const round = (n: number) => Math.round(n * 1000) / 1000
/** Hours, to two places at most. */
export const hoursOf = (n: number) => (Math.round(n * 100) / 100).toLocaleString()
export const dayHours = (c: Character, reg: Registry) => Math.max(1, Math.min(24, opt(c, reg, 'workDayHours', 8)))

/** The speed the sheet gives the character: 1, unless something of theirs changes it. */
export const ownSpeed = (c: Character, reg: Registry) => Math.max(0, compute(c, reg).stat('workSpeed'))
export const conditionPct = (c: Character, reg: Registry, p: Project) => (p.conditions === 'optimal' ? opt(c, reg, 'workOptimalPct', 150) : p.conditions === 'poor' ? opt(c, reg, 'workPoorPct', 50) : 100)
/** How many hours of the project one hour of work does. Everyone's speed adds up. */
export const speedOf = (c: Character, reg: Registry, p: Project) =>
  ((p.speed ?? ownSpeed(c, reg)) + (p.helpers ?? []).reduce((n, h) => n + (h.away ? 0 : h.speed), 0)) * conditionPct(c, reg, p) / 100
export const workLeft = (p: Project) => Math.max(0, p.hours - p.done)
export const isDone = (p: Project) => p.done >= p.hours - 1e-6
/** Hours of work until it's done. Infinite when nobody gets anywhere with it. */
export const timeLeft = (c: Character, reg: Registry, p: Project) => { const left = workLeft(p); return left ? left / speedOf(c, reg, p) : 0 }

export const setProject = (c: Character, id: string, fn: (p: Project) => Project): Character => ({ ...c, projects: c.projects?.map((p) => (p.id === id ? fn(p) : p)) })
/** The ones there's still work on. */
export const openProjects = (c: Character) => (c.projects ?? []).filter((p) => !p.finished && !isDone(p))

/** Put hours of work into projects. The time itself goes by elsewhere. */
export function workOn(c: Character, work: Work[] | undefined, reg: Registry): Character {
  let next = c
  for (const w of work ?? []) {
    const p = openProjects(next).find((x) => x.id === w.id)
    if (!p || w.hours <= 0) continue
    // a sliver left by rounding counts as done
    const to = round(p.done + w.hours * speedOf(next, reg, p)), done = p.hours - to < 0.01 ? p.hours : to
    next = setProject(next, p.id, (x) => ({ ...x, done }))
    if (done === p.hours) endNotices.say.add(`The work on ${p.name || 'your project'} is done`)
  }
  return next
}
export const workHours = (work: Work[] | undefined) => (work ?? []).reduce((n, w) => n + w.hours, 0)
/** The part of some work, done one after the other from hour `at`, that falls between two hours. */
export function workWithin(work: Work[], at: number, from: number, to: number): Work[] {
  return work.map((w) => { const start = at; at += w.hours; return { id: w.id, hours: Math.max(0, Math.min(at, to) - Math.max(start, from)) } }).filter((w) => w.hours > 0)
}

/** Hours that can go into projects in a rest this long: those the character doesn't need to sleep, and what the rules allow inside a Long Rest. */
export function restWorkHours(c: Character, reg: Registry, kind: RestKind, length: number): { inside: number; spare: number } {
  const own = ownRestHours(c, reg, kind, length)
  return { inside: kind === 'short' ? 0 : Math.min(own, opt(c, reg, 'workInRest', 0)), spare: length - own }
}
/** The most hours of work in a day of downtime. `rest`: they rest each night. */
export function downtimeHours(c: Character, reg: Registry, rest: boolean): number {
  const day = dayHours(c, reg), night = restLength('long', settingsOf(c, reg).options)
  // where a Long Rest takes days, it isn't what a night is for
  if (night > 16) return day
  const w = restWorkHours(c, reg, 'long', night)
  return Math.min(24, day + (rest ? w.inside + w.spare : night))
}

// ---------- what it costs ----------

export const missing = (m: ProjectMaterial) => Math.max(0, m.qty - (m.have ?? 0))
export const materialsCp = (p: Project) => (p.materials ?? []).reduce((n, m) => n + m.qty * (m.cost ?? 0), 0)
export const totalCp = (p: Project) => p.cost ?? materialsCp(p)
/** What's left to pay besides the materials. */
export const otherDue = (p: Project) => Math.max(0, totalCp(p) - materialsCp(p) - (p.paid ?? 0))
/** Everything still to pay: the materials that can be bought, and the rest. */
export const dueCp = (p: Project) => otherDue(p) + (p.materials ?? []).reduce((n, m) => n + missing(m) * (m.cost ?? 0), 0)
/** What's still needed, in words. */
export const needs = (p: Project) => (p.materials ?? []).filter((m) => missing(m) > 0).map((m) => `${missing(m) > 1 ? `${missing(m)} × ` : ''}${m.name || 'a material'}`)

/** What of this the character carries, by name. */
export const carried = (c: Character, reg: Registry, m: ProjectMaterial) => {
  const name = m.name.trim().toLowerCase()
  return name ? c.inventory.filter((e) => e.qty > 0 && !e.equipped && itemOf(reg, e)?.name.toLowerCase() === name && !c.inventory.some((x) => x.in === e.uid)) : []
}
/** Take what's missing of a material out of the inventory. */
export function useCarried(c: Character, id: string, material: string, reg: Registry): Character {
  const m = c.projects?.find((p) => p.id === id)?.materials?.find((x) => x.id === material)
  if (!m) return c
  let want = missing(m); const take: Record<string, number> = {}
  for (const e of carried(c, reg, m)) { const n = Math.min(want, e.qty); if (n > 0) { take[e.uid] = n; want -= n } }
  const got = missing(m) - want
  return got ? setProject({ ...c, inventory: c.inventory.map((e) => (take[e.uid] ? { ...e, qty: e.qty - take[e.uid] } : e)).filter((e) => e.qty > 0) }, id,
    (p) => ({ ...p, materials: p.materials!.map((x) => (x.id === material ? { ...x, have: (x.have ?? 0) + got } : x)) })) : c
}

// ---------- the 2024 rules ----------

const MAGIC_DAYS: Record<string, number> = { common: 5, uncommon: 10, rare: 50, 'very rare': 125, legendary: 250 }
const SCROLL_DAYS = [1, 1, 3, 5, 10, 25, 40, 50, 60, 120]
/** How long an item takes to make in D&D 2024 and what the materials cost, for `qty` of them. Undefined for what it has no rule for. */
export function bookCraft(it: ItemDef, qty = 1): { days: number; cp: number } | undefined {
  // a price is per bundle (20 arrows)
  const price = costCp(it.cost) ?? (it.value !== undefined ? costCp(`${it.value} gp`) : undefined), n = qty / (it.bundle || 1)
  const half = (x: number) => Math.floor((x * n) / 2), scroll = /^Spell Scroll \((?:Cantrip|Level (\d))\)/i.exec(it.name)
  if (scroll && price !== undefined) return { days: SCROLL_DAYS[+(scroll[1] ?? 0)] * qty, cp: half(price) }
  if (it.name === 'Potion of Healing') return { days: qty, cp: half(price ?? 5000) }
  if (it.rarity) {
    const days = MAGIC_DAYS[it.rarity]
    if (!days || price === undefined) return
    const used = it.tags?.includes('consumable') || ['potion', 'scroll', 'consumable'].includes(it.type)
    return { days: Math.ceil(used ? days / 2 : days) * qty, cp: half(price) }
  }
  return price ? { days: Math.max(1, Math.ceil((price * n) / 1000)), cp: half(price) } : undefined
}
