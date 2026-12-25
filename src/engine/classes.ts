import type { Character, CharacterSettings, ClassDef, Feature, Registry } from './types'

// A character's classes. `classId` is the one it started in, and settings.levelClasses says which class each level after
// the first was taken in. A level that doesn't say follows the one before, so a single class needs nothing written down.
// They sit in the settings with the hit point rolls, as each roll belongs to a level.

export interface TakenClass { id: string; level: number; subclassId?: string; /** the class of level 1 */ starting: boolean }

/** The class each level was taken in, from level 1. */
export function levelOrder(char: Character): string[] {
  if (!char.classId) return []
  const said = char.settings?.levelClasses ?? [], out = [char.classId]
  for (let i = 1; i < char.level; i++) out.push(said[i - 1] ?? out[i - 1])
  return out
}

/** The classes a character has levels in, starting class first and the rest in the order they were taken. */
export function classesOf(char: Character): TakenClass[] {
  const count = new Map<string, number>()
  for (const id of levelOrder(char)) count.set(id, (count.get(id) ?? 0) + 1)
  return [...count].map(([id, level]) => {
    const starting = id === char.classId
    return { id, level, starting, subclassId: starting ? char.subclassId : char.settings?.classSubclass?.[id] }
  })
}

const withOrder = (c: Character, order: string[]): Character => ({ ...c, classId: order[0], settings: { ...c.settings, levelClasses: order.slice(1) } })

const setSubclasses = (c: Character, subs: Record<string, string | undefined>): Character => {
  const { [c.classId ?? '']: first, ...rest } = subs
  return { ...c, subclassId: first, settings: { ...c.settings, classSubclass: Object.fromEntries(Object.entries(rest).filter((e): e is [string, string] => !!e[1])) } }
}
const subclassesOf = (c: Character): Record<string, string | undefined> => ({ ...c.settings?.classSubclass, ...(c.classId ? { [c.classId]: c.subclassId } : {}) })

/** The hit point rolls without those made with a die their level no longer has. */
function keepRolls(before: Character, after: Character, reg: Registry): Character {
  const was = levelOrder(before), now = levelOrder(after), die = (id?: string) => (id ? reg.classes[id]?.hitDie : undefined)
  const stays = (i: number) => was[i + 1] === undefined || now[i + 1] === undefined || die(was[i + 1]) === die(now[i + 1])
  const s = after.settings
  if (!s?.hpRolls?.length) return after
  return { ...after, settings: { ...s, hpRolls: s.hpRolls.map((v, i) => (stays(i) ? v : null)), hpRollLog: (s.hpRollLog ?? []).map((v, i) => (stays(i) ? v : null)) } }
}

/** Take one level (2 or later) in another class. */
export function setLevelClass(c: Character, level: number, id: string, reg: Registry): Character {
  const order = levelOrder(c)
  if (level < 2 || level > order.length) return c
  order[level - 1] = id
  return keepRolls(c, withOrder(c, order), reg)
}

/** Swap one class for another, at every level it was taken. Its subclass goes with it. */
export function replaceClass(c: Character, from: string | undefined, to: string, reg: Registry): Character {
  if (!from || !c.classId) return { ...c, classId: to, subclassId: c.classId === to ? c.subclassId : undefined }
  if (from === to) return c
  const subs = subclassesOf(c)
  delete subs[from]
  return keepRolls(c, setSubclasses(withOrder(c, levelOrder(c).map((id) => (id === from ? to : id))), subs), reg)
}

/** Take a class away again, with its choices kept in case it comes back. Its levels go too, or with `keepLevels` are taken in the class before them. */
export function removeClass(c: Character, id: string, reg: Registry, keepLevels: boolean): Character {
  if (id === c.classId) return c
  const order = levelOrder(c), subs = subclassesOf(c), stays = (_: unknown, i: number) => order[i] !== id
  delete subs[id]
  if (keepLevels) return keepRolls(c, setSubclasses(withOrder(c, order.reduce<string[]>((out, x) => [...out, x === id ? out.at(-1)! : x], [])), subs), reg)
  const next = setSubclasses(withOrder({ ...c, level: order.filter(stays).length }, order.filter(stays)), subs), s = next.settings
  // the rolls start at level 2
  const own = <T,>(list: T[] | undefined) => list?.filter((_, i) => i + 1 >= order.length || stays(_, i + 1))
  const left = { ...next, settings: { ...s, ...(s?.hpRolls && { hpRolls: own(s.hpRolls) }), ...(s?.hpRollLog && { hpRollLog: own(s.hpRollLog) }) } }
  // its spent dice go with it, and aren't spent from the other classes' instead
  const spent = new Map(dicePools(c, reg).map((p) => [p.die, p.spent]))
  return withDice(left, dicePools(left, reg).map((p) => ({ ...p, spent: Math.min(p.max, spent.get(p.die) ?? 0) })))
}

export const setSubclass = (c: Character, cls: string, sub: string | undefined): Character => setSubclasses(c, { ...subclassesOf(c), [cls]: sub })

/** Go to a level. Levels gained are in `cls`, or the class of the last level. */
export function toLevel(c: Character, level: number, reg: Registry, cls?: string): Character {
  const order = levelOrder(c), next = { ...c, level }
  if (!cls || level <= c.level || !order.length) return next
  return keepRolls(next, withOrder(next, [...order, ...Array<string>(level - order.length).fill(cls)]), reg)
}

// ---------- the rules ----------

export type MulticlassProfs = 'some' | 'all' | 'none'
const minimum = (st: CharacterSettings) => (typeof st.options.multiclassMinimum === 'number' ? st.options.multiclassMinimum : 13)
export const mostClasses = (st: CharacterSettings) => (typeof st.options.multiclassMax === 'number' ? Math.max(1, st.options.multiclassMax) : Infinity)

/** What a class gives: all of it as the first one, and only some of its proficiencies when it's added later. */
export function classFeatures(cls: ClassDef, starting: boolean, st: CharacterSettings): Feature[] {
  const how = st.options.multiclassProfs as MulticlassProfs
  if (starting || how === 'all') return cls.features
  return [...(how === 'none' ? [] : cls.multiclass?.features ?? []), ...cls.features.filter((f) => !f.startingOnly)]
}
export const givesSaves = (starting: boolean, st: CharacterSettings) => starting || st.options.multiclassProfs === 'all'

/** "Strength or Dexterity 13": what multiclassing with this class takes. */
export function needsText(cls: ClassDef | undefined, st: CharacterSettings, reg: Registry): string {
  const name = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id
  return (cls?.multiclass?.abilities ?? []).map((any) => `${any.map(name).join(' or ')} ${minimum(st)}`).join(' and ')
}
const meets = (cls: ClassDef | undefined, st: CharacterSettings, score: (ability: string) => number) =>
  st.options.multiclassRequire === false || (cls?.multiclass?.abilities ?? []).every((any) => !any.length || any.some((a) => score(a) >= minimum(st)))

/** Why a character can't add this class (or take it `instead` of another), or undefined when it can. */
export function cantAdd(char: Character, id: string, st: CharacterSettings, reg: Registry, score: (ability: string) => number, instead?: string): string | undefined {
  const has = classesOf(char).filter((c) => c.id !== instead)
  if (has.some((c) => c.id === id)) return undefined
  if (st.options.multiclass === false) return "These rules don't allow multiclassing."
  if (has.length >= mostClasses(st)) return `These rules allow ${mostClasses(st) === 1 ? '1 class' : `${mostClasses(st)} classes`}.`
  const short = [id, ...has.map((c) => c.id)].filter((x) => !meets(reg.classes[x], st, score))
  return short.length ? short.map((x) => `${reg.classes[x].name} needs ${needsText(reg.classes[x], st, reg)}.`).join(' ') : undefined
}

/** What about a character's classes doesn't fit its rules. */
export function classProblems(char: Character, st: CharacterSettings, reg: Registry, score: (ability: string) => number): string[] {
  const has = classesOf(char).filter((c) => reg.classes[c.id])
  if (has.length < 2) return []
  if (st.options.multiclass === false) return [`Multiclassing isn't allowed, and there are levels in ${has.map((c) => reg.classes[c.id].name).join(', ')}.`]
  const most = mostClasses(st)
  return [
    ...(has.length > most ? [`${has.length} classes, and the most allowed is ${most}.`] : []),
    ...has.filter((c) => !meets(reg.classes[c.id], st, score)).map((c) => `Multiclassing with ${reg.classes[c.id].name} needs ${needsText(reg.classes[c.id], st, reg)}.`),
  ]
}

// ---------- in words ----------

/** "Fighter 3 / Rogue 2", or just "Fighter". With `subs`: "Fighter / Champion", and "Fighter 3 (Champion) / Rogue 2". */
export function classText(char: Character, reg: Registry, subs = false): string {
  const all = classesOf(char).filter((c) => reg.classes[c.id]), sub = (c: TakenClass) => (subs && c.subclassId ? reg.subclasses[c.subclassId]?.name : undefined)
  if (all.length === 1) return [reg.classes[all[0].id].name, sub(all[0])].filter(Boolean).join(' / ')
  return all.map((c) => `${reg.classes[c.id].name} ${c.level}${sub(c) ? ` (${sub(c)})` : ''}`).join(' / ')
}

// ---------- Hit Point Dice ----------

/** Hit Point Dice of one size. */
export interface DicePool { die: number; max: number; spent: number }

/** `n` dice given back, the largest first. */
export function giveBack(pools: DicePool[], n: number): DicePool[] {
  return pools.map((p) => { const back = Math.min(p.spent, Math.max(0, n)); n -= back; return { ...p, spent: p.spent - back } })
}

/**
 * The character's Hit Point Dice by size, largest first. `hitDiceUsed` is how many are spent in all, and the settings say
 * which: a rest can change the total alone, and then the largest dice come back first.
 */
export function dicePools(char: Character, reg: Registry): DicePool[] {
  const max = new Map<number, number>()
  for (const id of levelOrder(char)) { const d = reg.classes[id]?.hitDie; if (d) max.set(d, (max.get(d) ?? 0) + 1) }
  if (!max.size) max.set(0, char.level)
  const said = char.settings?.hitDiceSpent ?? {}
  const pools = [...max].sort(([a], [b]) => b - a).map(([die, n]) => ({ die, max: n, spent: Math.max(0, Math.min(n, said[die] ?? 0)) }))
  let over = (char.hitDiceUsed ?? 0) - pools.reduce((n, p) => n + p.spent, 0)
  if (over <= 0) return giveBack(pools, -over)
  return pools.map((p) => { const more = Math.min(p.max - p.spent, over); over -= more; return { ...p, spent: p.spent + more } })
}

/** The character with its Hit Point Dice spent as these say. */
export function withDice(c: Character, pools: DicePool[]): Character {
  const used = pools.reduce((n, p) => n + p.spent, 0) || undefined
  if (pools.length < 2) return { ...c, hitDiceUsed: used }
  return { ...c, hitDiceUsed: used, settings: { ...c.settings, hitDiceSpent: Object.fromEntries(pools.map((p) => [p.die, p.spent])) } }
}

/** Dice coming back and others being spent, as on a rest. `by`: how many of each size were spent. */
export function changeDice(c: Character, reg: Registry, back: number, spent: number, by?: Record<string, number>): Character {
  let pools = giveBack(dicePools(c, reg), back), left = spent
  const spend = (p: DicePool, n: number) => { const m = Math.min(p.max - p.spent, n, left); left -= m; return { ...p, spent: p.spent + m } }
  if (by) pools = pools.map((p) => spend(p, by[p.die] ?? 0))
  return withDice(c, pools.map((p) => spend(p, left)))
}
