import { costCp } from './coins'
import { compute, itemOf } from './compute'
import { profName } from './describe'
import { ownHours, timeKey } from './craftTimes'
import { catOf } from './items'
import { ownRestHours, type RestKind } from './needs'
import { settingsOf } from './settings'
import { endNotices, restLength } from './timed'
import type { Character, InventoryEntry, ItemDef, Project, ProjectMaterial, Registry, Work } from './types'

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
export const conditionPct = (c: Character, reg: Registry, p: Project) => (settingsOf(c, reg).options.workConditions === false ? 100 : p.conditions === 'optimal' ? opt(c, reg, 'workOptimalPct', 200) : p.conditions === 'poor' ? opt(c, reg, 'workPoorPct', 50) : 100)

/** The proficiencies a project takes, one out of each group. Training takes none, nor does anything where the rule is off. */
export const required = (c: Character, reg: Registry, p: Project) =>
  (p.kind === 'train' || settingsOf(c, reg).options.workNeeds === false ? [] : (p.requires ?? []).filter((g) => g.length))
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
const able = (c: Character, reg: Registry, p: Project) => { const l = lacking(c, reg, p); return !l.profs.length && !l.tools.length }

/** The character's own speed at it. What makes someone craft faster doesn't make them learn faster. */
export const mySpeed = (c: Character, reg: Registry, p: Project) => p.speed ?? (p.kind === 'train' ? 1 : ownSpeed(c, reg))
export const helperLimit = (c: Character, reg: Registry) => { const v = settingsOf(c, reg).options.helperLimit; return typeof v === 'number' && v >= 0 ? v : Infinity }
export const fades = (c: Character, reg: Registry) => !!settingsOf(c, reg).options.helperFade
/**
 * The helpers who get something done and what each adds: not in training, only those with the proficiencies it takes,
 * and as many as the rules allow. With diminishing returns, each adds a share of what they would one place earlier.
 */
export function helping(c: Character, reg: Registry, p: Project): { id: string; adds: number }[] {
  if (p.kind === 'train') return []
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

export const setProject = (c: Character, id: string, fn: (p: Project) => Project): Character => ({ ...c, projects: c.projects?.map((p) => (p.id === id ? fn(p) : p)) })
/** The ones there's still work on. */
export const openProjects = (c: Character) => (c.projects ?? []).filter((p) => !p.finished && !isDone(p))

/** The part of the work that can be done without a material: none, unless it's a special one that says so. */
const without = (m: ProjectMaterial) => (m.special ? Math.min(100, Math.max(0, m.without ?? 0)) / 100 : 0)
/** How far it can get with the materials there are and what's been paid, in hours done. */
export function reach(c: Character, reg: Registry, p: Project): number {
  const rule = settingsOf(c, reg).options.materialRule
  if (rule === 'off' || p.noMaterials) return p.hours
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
  let next = c
  for (const w of work ?? []) {
    const p = openProjects(next).find((x) => x.id === w.id)
    const speed = p ? speedOf(next, reg, p) : 0
    if (!p || w.hours <= 0 || !speed) continue
    // a sliver left by rounding counts as done
    const max = Math.max(p.done, reach(next, reg, p)), to = Math.min(max, round(p.done + w.hours * speed)), done = p.hours - to < 0.01 ? p.hours : to
    if (done < p.hours && max - done < 0.01) endNotices.say.add(`${p.name || 'Your project'} can't go on without ${[...needs(p), ...(otherDue(p) ? ['more money'] : [])].join(', ')}`)
    if (done === p.done) continue
    const spent = round((p.spent ?? 0) + Math.min(w.hours, (done - p.done) / speed)), wrong = goneWrong(next, reg, p, p.spent ?? 0, spent)
    for (const x of wrong) endNotices.say.add(`Complication with ${p.name || 'your project'}: ${x.text}`)
    next = setProject(next, p.id, (x) => ({ ...x, done, spent, ...(wrong.length ? { complications: [...(x.complications ?? []), ...wrong] } : {}) }))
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

const sameItem = (a: InventoryEntry, b: InventoryEntry) => (a.custom || b.custom ? !!a.custom && a.custom.id === b.custom?.id : a.itemId === b.itemId && a.variant === b.variant && a.baseId === b.baseId)
/** What could be set aside for a project: not worn, and nothing with things in it. */
export const spareItems = (c: Character) => c.inventory.filter((e) => e.qty > 0 && !e.equipped && !c.inventory.some((x) => x.in === e.uid))
/** Whether this is the material: the same item, or one with its name. */
export const isMaterial = (reg: Registry, m: ProjectMaterial, e: InventoryEntry) => {
  const name = m.name.trim().toLowerCase()
  return (!!m.item && sameItem(m.item, e)) || (!!name && itemOf(reg, e)?.name.toLowerCase() === name)
}
/** What of this the character carries. */
export const carried = (c: Character, reg: Registry, m: ProjectMaterial) => spareItems(c).filter((e) => isMaterial(reg, m, e))
/** Set things aside for a material, out of the inventory: up to `want` of those that `pick` says. */
export function setAside(c: Character, id: string, material: string, pick: (e: InventoryEntry) => boolean, want: number): Character {
  if (!c.projects?.find((p) => p.id === id)?.materials?.some((x) => x.id === material)) return c
  const take: Record<string, number> = {}, from: InventoryEntry[] = []
  let left = want
  for (const e of spareItems(c).filter(pick)) {
    const n = Math.min(left, e.qty)
    if (n <= 0) break
    const kept = { ...e, qty: n }
    delete kept.in; delete kept.attuned
    take[e.uid] = n; from.push(kept); left -= n
  }
  return want > left ? setProject({ ...c, inventory: c.inventory.map((e) => (take[e.uid] ? { ...e, qty: e.qty - take[e.uid] } : e)).filter((e) => e.qty > 0) }, id,
    (p) => ({ ...p, materials: p.materials!.map((x) => (x.id === material ? { ...x, have: (x.have ?? 0) + want - left, from: [...(x.from ?? []), ...from] } : x)) })) : c
}
/** Take what's missing of a material out of the inventory. */
export function useCarried(c: Character, id: string, material: string, reg: Registry): Character {
  const m = c.projects?.find((p) => p.id === id)?.materials?.find((x) => x.id === material)
  return m ? setAside(c, id, material, (e) => isMaterial(reg, m, e), missing(m)) : c
}
/** How many of a material the work hasn't used up yet, out of those that are items. */
export const unused = (p: Project, m: ProjectMaterial) => {
  const done = p.hours ? Math.min(1, p.done / p.hours) : 1, w = without(m), used = done >= 1 ? 1 : done <= w ? 0 : (done - w) / (1 - w)
  const free = Math.max(0, (m.have ?? 0) - Math.ceil(m.qty * used - 1e-6))
  return m.item ? free : Math.min(free, (m.from ?? []).reduce((n, e) => n + e.qty, 0))
}
/** Put what isn't used yet in the inventory: what was set aside as it was, and anything else as the material's own item. */
export function putBack(c: Character, id: string, material: string, uid: () => string): Character {
  const p = c.projects?.find((x) => x.id === id), m = p?.materials?.find((x) => x.id === material), n = p && m ? unused(p, m) : 0
  if (!m || !n) return c
  const from = [...(m.from ?? [])], back: InventoryEntry[] = []
  let left = n
  while (left > 0 && from.length) {
    const e = from.pop()!, k = Math.min(left, e.qty)
    if (k < e.qty) from.push({ ...e, qty: e.qty - k })
    back.push({ ...e, qty: k, uid: uid() }); left -= k
  }
  if (left > 0 && m.item) back.push({ ...m.item, qty: left, uid: uid() })
  const inventory = c.inventory.map((e) => ({ ...e }))
  for (const e of back) {
    const plain = (x: InventoryEntry) => !x.equipped && !x.edits && !x.notes && !x.chargesUsed && !x.chargesMax
    const with_ = plain(e) ? inventory.find((x) => plain(x) && sameItem(x, e)) : undefined
    if (with_) with_.qty += e.qty; else inventory.push(e)
  }
  return setProject({ ...c, inventory }, id, (x) => ({ ...x, materials: x.materials!.map((y) => (y.id === material ? { ...y, have: (y.have ?? 0) - n || undefined, from: from.length ? from : undefined } : y)) }))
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
  const o = settingsOf(c, reg).options, list = p.kind === 'other' ? undefined : p.kind === 'train' ? WRONG.train : WRONG.craft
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
