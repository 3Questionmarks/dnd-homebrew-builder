import { joinStack, splitStack } from './odd'
import { hoursIn } from './calendar'
import { nowOf } from './clock'
import { costCp } from './coins'
import { compute, itemOf } from './compute'
import { profName } from './describe'
import { ownHours, timeKey } from './craftTimes'
import { catOf } from './items'
import { ownRestHours, type RestKind } from './needs'
import { settingsOf } from './settings'
import { endNotices, restLength } from './timed'
import { counted, studyStop } from './study'
import { isThing, takenBy, UNFINISHED, usedUp, without } from './unfinished'
import type { Character, InventoryEntry, ItemDef, Project, ProjectMaterial, Registry, Work } from './types'

// Projects: things crafted, enchanted or otherwise worked on over days of downtime, or in the hours of a rest a
// character doesn't sleep. Their time is in hours of one person's work at the usual speed; how fast it goes depends on
// the conditions and on everyone who's working on it.

const opt = (c: Character, reg: Registry, k: string, d: number) => { const v = settingsOf(c, reg).options[k]; return typeof v === 'number' && v >= 0 ? v : d }
const round = (n: number) => Math.round(n * 1000) / 1000
/** Hours, to two places at most. */
export const hoursOf = (n: number) => (Math.round(n * 100) / 100).toLocaleString()
export const dayHours = (c: Character, reg: Registry) => Math.max(1, Math.min(hoursIn(settingsOf(c, reg).calendar), opt(c, reg, 'workDayHours', 8)))

/** The speed the sheet gives the character: 1, unless something of theirs changes it. */
export const ownSpeed = (c: Character, reg: Registry) => Math.max(0, compute(c, reg).stat('workSpeed'))
export const conditionPct = (c: Character, reg: Registry, p: Project) => (settingsOf(c, reg).options.workConditions === false || p.kind === 'study' ? 100 : p.conditions === 'optimal' ? opt(c, reg, 'workOptimalPct', 200) : p.conditions === 'poor' ? opt(c, reg, 'workPoorPct', 50) : 100)

/** The proficiencies a project takes, one out of each group. Training takes none, nor does anything where the rule is off. */
export const required = (c: Character, reg: Registry, p: Project) =>
  (p.kind === 'train' || p.kind === 'study' || settingsOf(c, reg).options.workNeeds === false ? [] : (p.requires ?? []).filter((g) => g.length))
const isTool = (key: string) => key.startsWith('tool.')
export const eitherOf = (g: string[], reg: Registry) => g.map((k) => profName(k, reg)).join(' or ')
/** Whether they carry this tool. */
export const hasTool = (c: Character, reg: Registry, key: string) => {
  const id = key.slice(5), name = profName(key, reg).toLowerCase()
  return c.inventory.some((e) => { const it = e.qty > 0 ? itemOf(reg, e) : undefined; return !!it && (it.id === id || it.variantId === id || it.name.toLowerCase() === name) })
}
/** What keeps the character from working on it: proficiencies they don't have, and tools that aren't there. */
export function lacking(c: Character, reg: Registry, p: Project): { profs: string[]; tools: string[] } {
  const out = { profs: [] as string[], tools: [] as string[] }, groups = required(c, reg, p), base = p.kind === 'train' && p.learns && expertiseIn(p.learns.key)
  // Expertise builds on the proficiency, whatever the rules say about crafting
  if (base && !['prof', 'expertise'].includes(compute(c, reg).profLevel(base))) out.profs.push(profName(base, reg))
  if (!groups.length) return out
  const comp = compute(c, reg)
  for (const g of groups) {
    const able = g.filter((k) => ['prof', 'expertise'].includes(comp.profLevel(k)))
    if (!able.length) out.profs.push(eitherOf(g, reg))
    // the place has them where conditions are optimal
    else if (settingsOf(c, reg).options.workTools !== false && !p.tools && p.conditions !== 'optimal' && !able.some((k) => !isTool(k) || hasTool(c, reg, k))) out.tools.push(eitherOf(able, reg))
  }
  return out
}
const able = (c: Character, reg: Registry, p: Project) => { if (p.kind === 'study') return !studyStop(c, reg, p); const l = lacking(c, reg, p); return !l.profs.length && !l.tools.length }

/** The character's own speed at it. What makes someone craft faster doesn't make them learn faster. */
export const mySpeed = (c: Character, reg: Registry, p: Project) => p.speed ?? (p.kind === 'train' || p.kind === 'study' ? 1 : ownSpeed(c, reg))
export const helperLimit = (c: Character, reg: Registry) => { const v = settingsOf(c, reg).options.helperLimit; return typeof v === 'number' && v >= 0 ? v : Infinity }
export const fades = (c: Character, reg: Registry) => !!settingsOf(c, reg).options.helperFade
/**
 * The helpers who get something done and what each adds: not in training, only those with the proficiencies it takes,
 * and as many as the rules allow. With diminishing returns, each adds a share of what they would one place earlier.
 */
export function helping(c: Character, reg: Registry, p: Project): { id: string; adds: number }[] {
  if (p.kind === 'train' || p.kind === 'study') return []
  const open = !required(c, reg, p).length, keep = fades(c, reg) && !p.fullHelp ? Math.min(100, opt(c, reg, 'helperFadePct', 80)) / 100 : 1
  return (p.helpers ?? []).filter((h) => !h.away && (h.skilled || open)).slice(0, helperLimit(c, reg)).map((h, i) => ({ id: h.id, adds: round(h.speed * keep ** i) }))
}
/** How many hours of the project one hour of work does. Everyone's speed adds up. Nothing while the character can't work on it. */
export const speedOf = (c: Character, reg: Registry, p: Project) =>
  (able(c, reg, p) ? (mySpeed(c, reg, p) + helping(c, reg, p).reduce((n, h) => n + h.adds, 0)) * conditionPct(c, reg, p) / (p.kind === 'train' ? Math.max(1, trainerPct(c, reg, p, 'Time')) : 100) : 0)
export const workLeft = (p: Project) => Math.max(0, p.hours - p.done)
export const isDone = (p: Project) => p.done >= p.hours - 1e-6
/** Hours of work until it's done. Infinite when nobody gets anywhere with it. */
export const timeLeft = (c: Character, reg: Registry, p: Project) => { const left = workLeft(p); return left ? left / speedOf(c, reg, p) : 0 }

/** The project on something being made. When that has changed hands (it's a new entry then), the last one's workshop, tools and speed stay with them, and so do their helpers. */
function projectOn(e: InventoryEntry): Project {
  const p = e.project!
  if (p.by === e.uid) return p
  const { speed: _s, pinned: _p, tools: _t, conditions: _c, place: _w, helpers, ...rest } = p
  return { ...rest, by: e.uid, ...(helpers ? { helpers: helpers.map((h) => ({ ...h, away: true })) } : {}) }
}
/** All of a character's projects: those on the things being made, and the rest. */
export function projectsOf(c: Character): Project[] {
  const held = c.inventory.flatMap((e) => (e.project ? [projectOn(e)] : [])), ids = new Set(held.map((p) => p.id))
  return [...held, ...(c.projects ?? []).filter((p) => !ids.has(p.id)).map((p) => counted(c, p))]
}
const listed = (c: Character, projects: Project[]): Character => ({ ...c, projects: projects.length ? projects : undefined })
export const removeProject = (c: Character, id: string): Character => ({ ...listed(c, (c.projects ?? []).filter((p) => p.id !== id)), inventory: c.inventory.filter((e) => e.project?.id !== id) })
/** Change a project. What the work takes comes out of the inventory, and the thing being made goes in it once there's something of it. */
export function setProject(c: Character, id: string, fn: (p: Project) => Project, reg: Registry): Character {
  const was = projectsOf(c).find((p) => p.id === id)
  if (!was) return c
  const now = fn(was)
  // hours of study filled in by hand count from now
  if (now.log && now.log === was.log && now.done !== was.done) now.log = [{ at: nowOf(c), hours: now.done }]
  const { project: p, inventory: inv } = takeUsed(now, c.inventory, reg)
  const rest = (c.projects ?? []).filter((x) => x.id !== id), on = inv.find((e) => e.project?.id === id), held = !!on, at = on?.uid ?? freshUid(inv, `i${id}`)
  if (isThing(p) && (held || p.done > 0)) return { ...listed(c, rest), inventory: held ? inv.map((e) => (e === on ? { ...e, project: { ...p, by: at } } : e)) : [...inv, { uid: at, itemId: UNFINISHED, qty: 1, project: { ...p, by: at } }] }
  const inventory = inv.filter((e) => e.project?.id !== id)
  return held ? { ...c, inventory, projects: [p, ...rest] } : { ...c, inventory, projects: c.projects!.map((x) => (x.id === id ? p : x)) }
}
/** Bring projects from before materials could be linked up to date: what was set aside goes back, and what's begun becomes an item. */
export function tidyProjects(c: Character, reg: Registry): Character {
  return (c.projects ?? []).filter((p) => !p.finished && ((isThing(p) && p.done > 0) || p.materials?.some((m) => m.from))).reduce((x, p) => setProject(x, p.id, (y) => y, reg), c)
}
/** The ones there's still work on. */
export const openProjects = (c: Character) => projectsOf(c).filter((p) => !p.finished && !isDone(p))

/** How far it can get with the materials there are and what's been paid, in hours done. */
export function reach(c: Character, reg: Registry, p: Project): number {
  const rule = settingsOf(c, reg).options.materialRule
  if (rule === 'off' || p.noMaterials) return p.hours
  p = withStock(c, reg, p)
  const other = Math.max(0, totalCp(p) - materialsCp(p))
  // `free`: what can be done with none of it. The rest goes by how much there is, or waits for all of it.
  const upTo = (there: number, free = 0) => (there >= 1 ? 1 : rule === 'all' ? free : free + (1 - free) * there)
  return p.hours * Math.min(1, ...(p.materials ?? []).map((m) => upTo(m.qty ? (m.have ?? 0) / m.qty : 1, without(m))), ...(other ? [upTo((p.paid ?? 0) / other)] : []))
}
/** Whether an hour of work now would get it any further. */
export const canWork = (c: Character, reg: Registry, p: Project) => able(c, reg, p) && reach(c, reg, p) - p.done > 0.01
/** What's holding it up besides the character: materials or money. */
export const starved = (c: Character, reg: Registry, p: Project) => !isDone(p) && reach(c, reg, p) - p.done <= 0.01

/** Put hours of work into projects. The time itself goes by elsewhere. */
export function workOn(c: Character, work: Work[] | undefined, reg: Registry): Character {
  if (!work?.length) return c
  let next = tidyProjects(c, reg)
  for (const w of work) {
    const p = openProjects(next).find((x) => x.id === w.id)
    const speed = p ? speedOf(next, reg, p) : 0
    if (!p || w.hours <= 0 || !speed) continue
    // a sliver left by rounding counts as done
    const max = Math.max(p.done, reach(next, reg, p)), to = Math.min(max, round(p.done + w.hours * speed)), done = p.hours - to < 0.01 ? p.hours : to
    if (done < p.hours && max - done < 0.01) endNotices.say.add(`${p.name || 'Your project'} can't go on without ${[...needs(withStock(next, reg, p)), ...(otherDue(p) ? ['more money'] : [])].join(', ')}`)
    if (done === p.done) continue
    const spent = round((p.spent ?? 0) + Math.min(w.hours, (done - p.done) / speed)), wrong = goneWrong(next, reg, p, p.spent ?? 0, spent)
    for (const x of wrong) endNotices.say.add(`Complication with ${p.name || 'your project'}: ${x.text}`)
    next = setProject(next, p.id, (x) => ({ ...x, done, spent, ...(x.kind === 'study' ? { log: [...(x.log ?? []), { at: nowOf(next), hours: round(done - p.done) }] } : {}), ...(wrong.length ? { complications: [...(x.complications ?? []), ...wrong] } : {}) }), reg)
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
export function restWorkHours(c: Character, reg: Registry, kind: RestKind, length: number): { inside: number; read: number; spare: number } {
  const own = ownRestHours(c, reg, kind, length), inside = kind === 'short' ? 0 : Math.min(own, opt(c, reg, 'workInRest', 0))
  // reading is light activity: all of a Short Rest can go into it. Someone who needs less than the whole of a Long Rest spends that in a trance.
  return { inside, read: kind === 'short' ? own : own < length ? inside : Math.max(inside, Math.min(own, opt(c, reg, 'studyInRest', 2))), spare: length - own }
}
/** How many hours can be worked: in all, and on anything but reading. */
export interface WorkRoom { all: number; other: number }
const reads = (c: Character, id: string) => projectsOf(c).some((p) => p.id === id && p.kind === 'study')
/** How many more hours can go into one project, with these going into the others. */
export function roomFor(c: Character, room: WorkRoom, id: string, work: Work[]): number {
  const rest = work.filter((w) => w.id !== id), all = room.all - workHours(rest)
  return Math.max(0, reads(c, id) ? all : Math.min(all, room.other - workHours(rest.filter((w) => !reads(c, w.id)))))
}
/** The hours of work that don't fit in the rest itself and come after it. */
export function workAfter(c: Character, room: { inside: number; read: number }, work: Work[] | undefined): number {
  const other = (work ?? []).filter((w) => !reads(c, w.id))
  return Math.max(0, workHours(work) - room.read, workHours(other) - room.inside)
}
/** The most hours of work in a day of downtime. `rest`: they rest each night. */
export function downtimeHours(c: Character, reg: Registry, rest: boolean): WorkRoom {
  const day = dayHours(c, reg), night = restLength('long', settingsOf(c, reg).options)
  // where a Long Rest takes days, it isn't what a night is for
  if (night > 16) return { all: day, other: day }
  const w = restWorkHours(c, reg, 'long', night)
  const of = (n: number) => Math.min(hoursIn(settingsOf(c, reg).calendar), day + (rest ? n + w.spare : night))
  return { all: of(w.read), other: of(w.inside) }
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

const nameOf = (reg: Registry, e: InventoryEntry) => itemOf(reg, e)?.name.trim().toLowerCase()
const sameItem = (a: InventoryEntry, b: InventoryEntry) => a.unid?.id === b.unid?.id && (a.custom || b.custom ? !!a.custom && a.custom.id === b.custom?.id : a.itemId === b.itemId && a.variant === b.variant && a.baseId === b.baseId)
/** What could be used for a project: not worn, nothing with things in it, and nothing that's being made itself. */
export const spareItems = (c: Pick<Character, 'inventory'>) => c.inventory.filter((e) => e.qty > 0 && !e.equipped && !e.project && !c.inventory.some((x) => x.in === e.uid))
/** Whether this is the material: what it's linked to, or something with its name. */
export const isMaterial = (reg: Registry, m: ProjectMaterial, e: InventoryEntry) => {
  const name = nameOf(reg, e)
  return !!name && (name === (m.item && nameOf(reg, m.item)) || (!m.link && name === m.name.trim().toLowerCase()))
}
/** What of this the character carries. */
export const carried = (c: Pick<Character, 'inventory'>, reg: Registry, m: ProjectMaterial) => spareItems(c).filter((e) => isMaterial(reg, m, e))
/** The project with what the character has of its linked materials counted in `have`. For working things out, not for saving. */
export function withStock(c: Character, reg: Registry, p: Project): Project {
  if (!p.materials?.some((m) => m.link)) return p
  const left = new Map<string, number>()
  return { ...p, materials: p.materials.map((m) => {
    if (!m.link || !m.item) return m
    const k = nameOf(reg, m.item) ?? '', there = left.get(k) ?? carried(c, reg, m).reduce((n, e) => n + e.qty, 0), n = Math.min(there, missing(m))
    left.set(k, there - n)
    return { ...m, have: (m.have ?? 0) + n }
  }) }
}

const freshUid = (inv: InventoryEntry[], id: string): string => (inv.some((e) => e.uid === id) ? freshUid(inv, `${id}_`) : id)
/** With these in it, on a stack of the same where there is one. */
function putIn(inv: InventoryEntry[], add: InventoryEntry, id: string): InventoryEntry[] {
  const plain = (x: InventoryEntry) => !x.equipped && !x.edits && !x.notes && !x.chargesUsed && !x.chargesMax && !x.studied && !x.project
  const on = plain(add) ? inv.find((x) => plain(x) && sameItem(x, add)) : undefined
  return on ? inv.map((x) => (x === on ? joinStack(x, add) : x)) : [...inv, { ...add, uid: freshUid(inv, id) }]
}
/** Take what the work so far has used of the linked materials out of the inventory, or give back what it hasn't after all. */
function takeUsed(p: Project, inventory: InventoryEntry[], reg: Registry): { project: Project; inventory: InventoryEntry[] } {
  if (p.finished || !p.materials?.some((m) => m.link || m.from)) return { project: p, inventory }
  let inv = inventory
  const materials = p.materials.map((old) => {
    const { from, ...rest } = old, m: ProjectMaterial = from?.length ? { ...rest, link: true, item: rest.item ?? { ...from[0], qty: 1 } } : rest
    if (!m.link || !m.item) return m
    let have = m.have ?? 0
    const want = takenBy(p, m), back = [...(from ?? [])]
    for (const e of have < want ? carried({ inventory: inv }, reg, m) : []) {
      const n = Math.min(want - have, e.qty)
      if (n <= 0) break
      inv = inv.map((x) => (x === e ? splitStack(x, n)[1] : x)).filter((x) => x.qty > 0); have += n
    }
    while (have > want) {
      const e = back.pop() ?? { ...m.item, qty: have - want }, n = Math.min(have - want, e.qty)
      if (n <= 0) continue
      const { in: _in, equipped: _e, slot: _s, attuned: _a, ...item } = e
      inv = putIn(inv, { ...item, qty: n }, `m${m.id}`); have -= n
    }
    return { ...m, have: have || undefined }
  })
  return { project: { ...p, materials }, inventory: inv }
}
const setMaterial = (c: Character, id: string, material: string, fn: (m: ProjectMaterial, p: Project) => ProjectMaterial, reg: Registry) =>
  setProject(c, id, (p) => ({ ...p, materials: p.materials?.map((m) => (m.id === material ? fn(m, p) : m)) }), reg)
/** Count a material from something the character has. What was typed in for it no longer counts, except what's been used. */
export const linkMaterial = (c: Character, id: string, material: string, e: InventoryEntry, reg: Registry) => {
  const { in: _in, equipped: _e, slot: _s, attuned: _a, ...item } = e
  return setMaterial(c, id, material, (m, p) => ({ ...m, name: m.name || (itemOf(reg, e)?.name ?? ''), link: true, item: { ...item, qty: 1 }, have: usedUp(p, m) || undefined }), reg)
}
/** Stop counting it from the inventory. What's there stays there. */
export const unlinkMaterial = (c: Character, id: string, material: string, reg: Registry) => setMaterial(c, id, material, (m) => ({ ...m, link: undefined }), reg)
/** How many of a material that isn't linked are there and not used yet. */
export const unused = (p: Project, m: ProjectMaterial) => (m.link ? 0 : (m.have ?? 0) - usedUp(p, m))
/** Make what isn't used yet of a material an item in the inventory, a custom one if it isn't in the list, and link it. */
export const makeItem = (c: Character, id: string, material: string, reg: Registry) =>
  setMaterial(c, id, material, (m) => ({ ...m, link: true, item: m.item ?? { uid: m.id, qty: 1, custom: { id: `custom_${m.id}`, name: m.name || 'Material', type: 'gear' } } }), reg)
/** Get more of a material: a linked one goes in the inventory. */
export function supply(c: Character, id: string, material: string, n: number, reg: Registry): Character {
  const m = projectsOf(c).find((p) => p.id === id)?.materials?.find((x) => x.id === material)
  if (!m || n <= 0) return c
  return m.link && m.item ? { ...c, inventory: putIn(c.inventory, { ...m.item, qty: n }, `m${m.id}`) } : setMaterial(c, id, material, (x) => ({ ...x, have: (x.have ?? 0) + n }), reg)
}

// ---------- what the books say, with the rules' own numbers ----------

type Options = Record<string, unknown>
const numOf = (o: Options | undefined, k: string, d: number) => { const v = o?.[k]; return typeof v === 'number' && v >= 0 ? v : d }
const MAGIC_DAYS: Record<string, [option: string, days: number]> = { common: ['magicDaysCommon', 5], uncommon: ['magicDaysUncommon', 10], rare: ['magicDaysRare', 50], 'very rare': ['magicDaysVeryRare', 125], legendary: ['magicDaysLegendary', 250] }
const SCROLL_DAYS = [1, 1, 3, 5, 10, 25, 40, 50, 60, 120]
/** Xanathar's Guide: days (its workweeks are 5) and GP. */
const XANATHAR_SCROLLS = [[1, 15], [1, 25], [3, 250], [5, 500], [10, 2500], [20, 5000], [40, 15000], [80, 25000], [160, 50000], [240, 250000]]
/** How long an item takes to make and what the materials cost, for `qty` of them: as in D&D 2024 where the rules (`o`) say nothing else. Undefined for what has no rule. */
export function bookCraft(it: ItemDef, qty = 1, o?: Options): { days: number; cp: number } | undefined {
  // a price is per bundle (20 arrows)
  const price = costCp(it.cost) ?? (it.value !== undefined ? costCp(`${it.value} gp`) : undefined), n = qty / (it.bundle || 1)
  const half = (x: number) => Math.floor((x * n * numOf(o, 'craftCostPct', 50)) / 100), scroll = /^Spell Scroll \((?:Cantrip|Level (\d))\)/i.exec(it.name)
  if (scroll && o?.scrollRule === 'xanathar') { const [days, gp] = XANATHAR_SCROLLS[+(scroll[1] ?? 0)]; return { days: days * qty, cp: gp * 100 * qty } }
  if (scroll && price !== undefined) return { days: SCROLL_DAYS[+(scroll[1] ?? 0)] * qty, cp: half(price) }
  if (it.name === 'Potion of Healing') return { days: qty, cp: half(price ?? 5000) }
  if (it.rarity) {
    const rule = MAGIC_DAYS[it.rarity]
    if (!rule || price === undefined) return
    const days = numOf(o, ...rule)
    const used = it.tags?.includes('consumable') || ['potion', 'scroll', 'consumable'].includes(it.type)
    return { days: Math.ceil(used ? days / 2 : days) * qty, cp: half(price) }
  }
  return price ? { days: Math.max(1, Math.ceil((price * n) / (100 * Math.max(0.01, numOf(o, 'craftPerDay', 10))))), cp: half(price) } : undefined
}

/** The nonmagical things each tool makes, from its `craft` list: names, and kinds such as "Heavy armor" with what they leave out. */
function makes(list: string, it: ItemDef): boolean {
  const name = it.name.replace(/ \(.*\)$/, '').toLowerCase(), same = (s: string) => { const x = s.trim().toLowerCase(); return x === name || x === `${name} armor` || x === `${name}s` }
  return list.split(/,\s*(?![^(]*\))/).some((part) => {
    const m = /^(.*?)(?: \(except (.*)\))?$/.exec(part.trim())!, except = (m[2] ?? '').split(/,\s*(?:and\s+)?/)
    const kind = /^(?:any )?(melee|ranged) weapons?$/i.exec(m[1]), armor = /^(light|medium|heavy) armor$/i.exec(m[1])
    if (kind) return it.type === 'weapon' && !!it.ranged === /ranged/i.test(kind[1]) && !except.some(same)
    if (armor) return it.type === 'armor' && it.armorType === armor[1].toLowerCase() && !except.some(same)
    return same(m[1])
  })
}
const toolsFor = (it: ItemDef, reg: Registry) => Object.values(reg.items).filter((t) => t.type === 'tool' && t.craft && makes(t.craft, it)).map((t) => `tool.${t.id}`)
const T = (...ids: string[]) => ids.map((id) => `tool.${id}`)
/** The tool for a kind of magic item. */
const MAGIC_TOOLS: Record<string, string[]> = {
  Armor: T('leatherworkers_tools', 'smiths_tools', 'weavers_tools'), Weapon: T('leatherworkers_tools', 'smiths_tools', 'woodcarvers_tools'), Potion: T('alchemists_supplies', 'herbalism_kit'),
  Ring: T('jewelers_tools'), Rod: T('woodcarvers_tools'), Staff: T('woodcarvers_tools'), Wand: T('woodcarvers_tools'), Wondrous: T('tinkers_tools'),
}
/** The proficiencies making an item takes: one out of each group. Empty for what D&D 2024 leaves to the DM. */
export function bookNeeds(it: ItemDef, reg: Registry, o?: Options): string[][] {
  if (/^Spell Scroll/i.test(it.name)) return [['skill.arcana', 'tool.calligraphers_supplies']]
  if (it.name === 'Potion of Healing') return [['tool.herbalism_kit']]
  if (!it.rarity) { const t = toolsFor(it, reg); return t.length ? [t] : [] }
  const base = it.baseId ? reg.items[it.baseId] : undefined, own = base ? toolsFor(base, reg) : [], cat = catOf(it)
  const tools = own.length ? own : cat === 'Scroll' ? T('calligraphers_supplies') : MAGIC_TOOLS[cat === 'Other gear' && /^magic (armor|weapon)$/.test(it.type) ? (it.type === 'magic armor' ? 'Armor' : 'Weapon') : cat] ?? MAGIC_TOOLS.Wondrous
  // homebrew: what only druids and rangers can use takes Nature
  const primal = /^requires attunement by an? (?:druid|ranger)(?: or (?:druid|ranger))?$/i.test(it.attunement ?? '')
  const skill = primal ? 'skill.nature' : 'skill.arcana'
  return o?.magicNeeds === 'either' ? [[skill, ...tools]] : [[skill], tools]
}

/** How long making something takes by the rules, in hours, and what the materials cost. An item's own time is only used where the rule is on. */
export function craftPlan(c: Character, reg: Registry, it: ItemDef, qty = 1): { hours: number; cp?: number } | undefined {
  const st = settingsOf(c, reg), own = st.options.itemTimes ? st.craftTimes[timeKey(it)] ?? ownHours(it, reg) : undefined, book = bookCraft(it, qty, st.options)
  return own !== undefined ? { hours: round((own * qty) / (it.bundle || 1)), cp: book?.cp } : book && { hours: book.days * dayHours(c, reg), cp: book.cp }
}

// ---------- training ----------

/** The kinds of proficiency that have their own time and cost, as the options are named. */
/** Training Expertise in something is learning `expertise.skill.stealth`. */
export const expertiseKey = (key: string) => `expertise.${key}`
/** What Expertise is being learnt in, if it's Expertise. */
export const expertiseIn = (key: string) => (key.startsWith('expertise.') ? key.slice(10) : undefined)
/** Whether the rules let Expertise be trained: homebrew, part of the custom training rules. */
export const canTrainExpertise = (c: Character, reg: Registry) => { const o = settingsOf(c, reg).options; return o.trainRule === 'custom' && !!o.trainExpertise }
const trainKind = (key: string) => (expertiseIn(key) ? 'Expertise' : /^weapon\.(simple|martial)$/.test(key) ? 'WeaponGroup' : key.startsWith('weapon.') ? 'Weapon' : key.startsWith('armor.') ? 'Armor' : key.startsWith('tool.') ? 'Tool' : key.startsWith('language.') ? 'Language' : 'Skill')
export const TRAINERS: [Project['trainerSkill'], string][] = [['novice', 'Novice'], [undefined, 'Ordinary'], ['expert', 'Expert'], ['master', 'Master']]
/** What a trainer's skill does to the time or the cost, in percent. */
const TRAINER_PCT = { novice: ['Novice', 125, 50], expert: ['Expert', 80, 200], master: ['Master', 60, 400] } as const
export function trainerPct(c: Character, reg: Registry, p: Pick<Project, 'trainerSkill'>, of: 'Time' | 'Cost'): number {
  const o = settingsOf(c, reg).options, t = o.trainerSkill && p.trainerSkill ? TRAINER_PCT[p.trainerSkill] : undefined
  return t ? numOf(o, `trainer${t[0]}${of}`, of === 'Time' ? t[1] : t[2]) : 100
}
/** How long learning something takes, in hours with an ordinary trainer, and what it costs with this one. */
export function bookTraining(c: Character, reg: Registry, key: string, by: Pick<Project, 'trainerSkill'> = {}): { hours: number; cp: number } {
  const o = settingsOf(c, reg).options, day = dayHours(c, reg), int = o.trainRule === 'r2024' ? 0 : compute(c, reg).stat('int')
  const plan = (hours: number, gp: number) => ({ hours: Math.round(hours), cp: Math.round(gp * trainerPct(c, reg, by, 'Cost')) })
  if (o.trainRule === 'custom') {
    const kind = trainKind(key), faster = (o.trainIntLow ? int : Math.max(0, int)) * numOf(o, 'trainIntPct', 10)
    // however clever, it takes a tenth of the time
    return plan(numOf(o, `trainHours${kind}`, 240) * Math.max(10, 100 - faster) / 100, numOf(o, `trainGp${kind}`, 0))
  }
  if (o.trainRule !== 'xanathar') return plan(numOf(o, 'trainDays', 30) * day, numOf(o, 'trainCost', 0))
  const weeks = Math.max(1, numOf(o, 'trainWeeks', 10) - (o.trainInt === false ? 0 : Math.max(0, int)))
  return plan(weeks * WEEK * day, weeks * numOf(o, 'trainWeekCost', 25))
}
/** Give the character what a finished project taught them. */
export function learn(c: Character, reg: Registry, l: { key: string; name: string }): Character {
  const base = expertiseIn(l.key)
  if (base) return compute(c, reg).profLevel(base) === 'prof' ? { ...c, profOverride: { ...c.profOverride, [base]: 'expertise' } } : c
  if (['prof', 'expertise'].includes(compute(c, reg).profLevel(l.key))) return c
  const profOverride = { ...c.profOverride }
  if (l.key.startsWith('skill.')) return { ...c, profOverride: { ...profOverride, [l.key]: 'prof' } }
  // one taken off the sheet would stay off
  delete profOverride[l.key]
  return { ...c, profOverride, customProfs: [...(c.customProfs ?? []).filter((x) => x.key !== l.key), { key: l.key, name: l.name }] }
}

// ---------- complications ----------

/** Days of work in a workweek. */
const WEEK = 5
const WRONG = {
  craft: ['Word gets around that what you\'re making is unstable and a danger to everyone nearby', 'Your tools are stolen, and you have to buy new ones', 'A local wizard takes a keen interest in the work and insists on watching', 'A powerful noble offers a high price for it and won\'t take no for an answer', 'A dwarf clan says the work is based on lore you stole from them', 'A competitor spreads the word that your work is shoddy'],
  train: ['Your trainer disappears, and it takes a workweek to find another', 'Your trainer teaches old, unusual methods that people remark on', 'Your trainer is a spy sent to find out your plans', 'Your trainer is wanted for a crime', 'Your trainer is cruel and hard to please', 'Your trainer asks for help with a threat'],
}
/** A number from 0 up to 1 that's always the same for the same text, so going back over the same days doesn't change what happened. */
function fixed(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
/** What goes wrong between two amounts of time spent on a project: a chance each time so many workweeks have gone into it. */
function goneWrong(c: Character, reg: Registry, p: Project, from: number, to: number): { id: string; text: string }[] {
  const o = settingsOf(c, reg).options, list = p.kind === 'other' || p.kind === 'study' ? undefined : p.kind === 'train' ? WRONG.train : WRONG.craft
  if (!o.complications || !list) return []
  const every = Math.max(0.2, p.kind === 'train' ? numOf(o, 'complicationTrainWeeks', 10) : numOf(o, 'complicationWeeks', 5)) * WEEK * dayHours(c, reg), out = []
  for (let n = Math.floor(from / every + 1e-6) + 1; n * every <= to + 1e-6; n++) {
    if (fixed(`${p.id}:${n}`) * 100 < numOf(o, 'complicationPct', 10)) out.push({ id: `${n}`, text: list[Math.floor(fixed(`${p.id}:${n}:what`) * list.length)] })
  }
  return out
}

/** The part of the money (besides materials) that a day's work takes. */
export const dayShare = (c: Character, reg: Registry, p: Project) => {
  const other = Math.max(0, totalCp(p) - materialsCp(p)), day = speedOf(c, reg, p) * dayHours(c, reg)
  return p.hours && day ? Math.min(otherDue(p), Math.max(0, Math.ceil(other * Math.min(1, (p.done + day) / p.hours)) - (p.paid ?? 0))) : 0
}
