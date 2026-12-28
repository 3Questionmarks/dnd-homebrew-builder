// Extras: the creatures a character has with them. Familiars, steeds, summons, and any other the player adds from the
// books, homebrew, or a stat block of their own. They're in settings.extras.
import type { Computed } from './compute'
import { DAMAGE_TYPES, signed } from './dice'
import { evaluate } from './formula'
import { formsFor } from './shape'
import type { MySpell } from './spells'
import { modOf, PARTS } from './statblock'
import type { Character, CreatureDef, Registry } from './types'

/** Hit Points on their own, apart from whose they are. `hp` missing: full. A form a character takes on can have one too, in place of the character's. */
export interface HpPool { hp?: number; temp?: number }
/** The numbers of whoever summoned it, for stat blocks that go by them. */
export interface CasterNums { slot: number; attack: number; dc: number; mod: number; pb: number }
export interface Extra extends HpPool {
  uid: string
  /** the stat block it uses, by id, and which of its forms */
  from?: string
  form?: string
  /** a stat block of its own */
  block?: CreatureDef
  /** what's different from the stat block */
  change?: Partial<CreatureDef>
  name?: string
  conditions?: string[]
  /** limited actions that are used up */
  used?: string[]
  /** it's in Extras, but isn't here now */
  away?: boolean
  notes?: string
  /** the spell that brought it. `on`: the effect it lasts as long as. `kept`: it was in Extras before, and stays after */
  cast?: { key: string; name: string; nums: CasterNums; on?: string; kept?: boolean; peaceful?: boolean; fragile?: boolean }
}
/** One creature to bring: a new one, or one that's in Extras already. */
export interface Summoned { extra?: string; /** another like one in Extras */ copy?: string; from?: string; form?: string; as?: string }

export const extrasOf = (c: Character): Extra[] => c.settings?.extras ?? []
export const setExtras = (c: Character, fn: (l: Extra[]) => Extra[]): Character => ({ ...c, settings: { ...c.settings, extras: fn(extrasOf(c)) } as Character['settings'] })
export const setExtra = (c: Character, uid: string, fn: (x: Extra) => Extra): Character => setExtras(c, (l) => l.map((x) => (x.uid === uid ? fn(x) : x)))
const newId = () => crypto.randomUUID().slice(0, 8)

// ---------- its stat block ----------

/** A stat block with its form and numbers filled in. */
export interface Block extends Omit<CreatureDef, 'ac' | 'hp'> { ac: number; hp: number; form?: string }
const NONE: CasterNums = { slot: 0, attack: 0, dc: 8, mod: 0, pb: 2 }

/** Fill in a stat block: the form picked, and the numbers it takes from its caster. */
export function resolveBlock(def: CreatureDef, form?: string, nums: CasterNums = NONE, change: Partial<CreatureDef> = {}): Block {
  const f = def.forms?.find((x) => x.name === form) ?? def.forms?.[0], { name: _n, words, cost: _c, ...more } = f ?? { name: '' }
  void _n; void _c
  const d: CreatureDef = { ...def, ...(def.fast && nums.slot >= def.fast.level ? { speed: def.fast.speed } : {}), ...more, ...change }, known: Record<string, string> = { form: f?.name ?? '', ...words }
  const num = (x: string | number | undefined) => (typeof x === 'string' ? Math.floor(evaluate(x, (n) => (nums as unknown as Record<string, number>)[n])) : x ?? 0)
  const say = (t: string) => t.replace(/\{([^}]+)\}/g, (_, k: string) => (Object.hasOwn(known, k) ? known[k] : k === 'attack' ? signed(nums.attack) : String(num(k))))
  const out: Block = { ...d, ac: num(d.ac), hp: Math.max(1, num(d.hp)), form: f?.name }
  for (const [k] of PARTS) if (d[k]) out[k] = d[k]!.filter((e) => !e.only || e.only.includes(f?.name ?? '')).map((e) => ({ name: say(e.name), text: say(e.text) }))
  delete out.forms
  return out
}
const LOST: CreatureDef = { id: '?', name: 'Unknown creature' }
export const defOf = (x: Extra, reg: Registry): CreatureDef => x.block ?? (x.from && Object.hasOwn(reg.creatures, x.from) ? reg.creatures[x.from] : LOST)
/** `spells`: the character's, so its numbers keep up with theirs. */
export function blockOf(x: Extra, reg: Registry, spells: MySpell[] = [], comp?: Computed): Block {
  const s = x.cast && spells.find((y) => y.key === x.cast!.key)
  return resolveBlock(defOf(x, reg), x.form, s && comp ? numsOf(s, comp, x.cast!.nums.slot) : x.cast?.nums, x.block ? undefined : x.change)
}
export const numsOf = (s: MySpell, comp: Computed, slot: number): CasterNums => ({ slot, attack: s.hit.total, dc: s.dc.total, mod: s.ability ? comp.stat(s.ability) : 0, pb: comp.stat('prof') })
/** Its name without working out the rest. */
export const calledOf = (x: Extra, reg: Registry) => nameOf(x, { name: (!x.block && x.change?.name) || defOf(x, reg).name })
export const nameOf = (x: Extra, b: Pick<Block, 'name'>) => x.name?.trim() || b.name
export const saveBonus = (b: Pick<Block, 'scores' | 'saves'>, a: string) => b.saves?.[a] ?? modOf(b.scores?.[a] ?? 10)
/** Conditions that give it Disadvantage on this, by name. */
export const hampered = (x: Extra, reg: Registry, what: 'attack' | 'check' | 'save', ability?: string) => (x.conditions ?? []).filter((id) => reg.rules.conditionRules?.[id]?.effects?.some((e) => e.disadvantage?.some((k) => k === what || (!!ability && k === `${what}:${ability}`))))

// ---------- Hit Points ----------

export const hpOf = (p: HpPool, max: number) => Math.min(p.hp ?? max, max)
const words = (s = '') => s.split(';')[0].toLowerCase()
/** How much of this damage gets through. */
export function through(n: number, type: string | undefined, b: Pick<Block, 'resist' | 'immune' | 'vulnerable'>): number {
  if (!type) return n
  const has = (s?: string) => new RegExp(`\\b${type}\\b`).test(words(s))
  return has(b.immune) ? 0 : (has(b.resist) ? Math.floor(n / 2) : n) * (has(b.vulnerable) ? 2 : 1)
}
export const DAMAGE_KINDS = DAMAGE_TYPES
/** Damage comes off Temporary Hit Points first. */
export function hurt<T extends HpPool>(p: T, n: number, max: number): T {
  const temp = p.temp ?? 0, left = Math.max(0, n - temp)
  return { ...p, temp: Math.max(0, temp - n) || undefined, hp: Math.max(0, hpOf(p, max) - left) }
}
export const healed = <T extends HpPool>(p: T, n: number, max: number): T => { const hp = Math.min(max, hpOf(p, max) + n); return { ...p, hp: hp >= max ? undefined : hp } }
/** Temporary Hit Points don't add up: the higher counts. */
export const withTemp = <T extends HpPool>(p: T, n: number): T => ({ ...p, temp: Math.max(p.temp ?? 0, n) || undefined })

/** Damage to one of the character's. Some spells end with it. */
export function hurtExtra(c: Character, uid: string, n: number, max: number): Character {
  const x = extrasOf(c).find((y) => y.uid === uid)
  if (!x || n <= 0) return c
  return x.cast?.fragile ? removeExtra(c, uid) : setExtra(c, uid, (y) => hurt(y, n, max))
}

// ---------- coming and going ----------

/** The spell is over with the last creature it brought. */
const endSpell = (c: Character, on: string | undefined): Character => (on && c.activeEffects?.includes(on) && !extrasOf(c).some((x) => x.cast?.on === on) ? { ...c, activeEffects: c.activeEffects.filter((e) => e !== on) } : c)
/** Take it out of Extras. One that was there before its spell only goes away. */
export function removeExtra(c: Character, uid: string, forGood = false): Character {
  const x = extrasOf(c).find((y) => y.uid === uid)
  if (!x) return c
  return endSpell(setExtras(c, (l) => (x.cast?.kept && !forGood ? l.map((y) => (y.uid === uid ? sentAway(y) : y)) : l.filter((y) => y.uid !== uid))), x.cast?.on)
}
const sentAway = ({ cast: _, ...x }: Extra): Extra => { void _; return { ...x, away: true } }
/** Creatures whose spell is over are gone. */
export function settleExtras(c: Character): Character {
  const over = (x: Extra) => !!x.cast?.on && !c.activeEffects?.includes(x.cast.on)
  return extrasOf(c).some(over) ? setExtras(c, (l) => l.flatMap((x) => (over(x) ? (x.cast!.kept ? [sentAway(x)] : []) : [x]))) : c
}
/** What a rest gives back. */
export const restExtras = (c: Character, kind: 'short' | 'long' | 'full'): Character => {
  const back = (x: Extra): Extra => {
    const used = x.used?.filter((n) => kind === 'short' && !/short/i.test(n)), { hp, used: _, ...rest } = x
    void _
    return { ...rest, ...(used?.length ? { used } : {}), ...(hp !== undefined && (kind === 'short' || hp <= 0) ? { hp } : {}) }
  }
  return extrasOf(c).length ? setExtras(c, (l) => l.map(back)) : c
}
const howMany = (count: string, nums: CasterNums) => Math.max(1, Math.floor(evaluate(count, (n) => (nums as unknown as Record<string, number>)[n])))
/** The groups a spell picks from at this slot, each with how many it brings. */
export const groupsOf = (def: MySpell['def'], nums: CasterNums) => def.summons?.either?.filter((g) => nums.slot >= (g.slot ?? 0)).map((g) => ({ from: g.from, most: howMany(g.count, nums) }))
/** The creatures a spell can bring that have a stat block. */
export function choicesOf(def: MySpell['def'], reg: Registry): CreatureDef[] {
  const s = def.summons
  if (!s) return []
  if (s.upTo !== undefined) return formsFor({ cr: s.upTo }, reg, 0).map((x) => reg.creatures[x.id])
  if (s.either) return s.either.flatMap((g) => g.from.flatMap((id) => reg.creatures[id] ?? []))
  return s.cr !== undefined ? Object.values(reg.creatures).filter((x) => !x.switchedOff && !x.spellOnly && String(x.cr) === s.cr && x.type?.startsWith('Beast')).sort((a, b) => a.name.localeCompare(b.name)) : (s.from ?? []).flatMap((id) => reg.creatures[id] ?? [])
}
export const countOf = (def: MySpell['def'], nums: CasterNums) => groupsOf(def, nums)?.[0]?.most ?? (def.summons?.count ? howMany(def.summons.count, nums) : 1)
/** What it counts as towards how many the spell brings. */
export const costOf = (d: CreatureDef | undefined, form?: string) => d?.forms?.find((f) => f.name === form)?.cost ?? 1

const likeIt = (x: Extra | undefined): Partial<Extra> => (x ? { from: x.from, form: x.form, block: x.block, change: x.change, name: x.name } : {})
/** Those in Extras that can be what this spell brings: the player's own, and what it brought before and has no end. */
export const reusable = (c: Character, key: string) => extrasOf(c).filter((x) => !x.cast || (x.cast.key === key && !x.cast.on))

export function addSummons(c0: Character, list: Summoned[], s: MySpell, comp: Computed, { level, on, one }: { level: number; on?: string; one?: boolean }): Character {
  const sum = s.def.summons, cast: Extra['cast'] = { key: s.key, name: s.def.name, nums: numsOf(s, comp, level), on, ...(sum?.peaceful ? { peaceful: true } : {}), ...(sum?.fragile ? { fragile: true } : {}) }
  const taken = new Set(list.flatMap((x) => x.extra ?? []))
  // a new familiar or steed takes the last one's place
  const c = one ? setExtras(c0, (l) => l.flatMap((x) => (x.cast?.key === s.key && !taken.has(x.uid) ? (x.cast.kept ? [sentAway(x)] : []) : [x]))) : c0
  const fresh = list.filter((x) => !x.extra).map((x): Extra => (x.copy ? { ...likeIt(extrasOf(c0).find((y) => y.uid === x.copy)), uid: newId(), cast } : { uid: newId(), from: x.from, ...(x.form ? { form: x.form } : {}), ...(sum?.change || x.as ? { change: { ...sum?.change, ...(x.as ? { type: x.as } : {}) } } : {}), cast }))
  // one that was summoned the same way before isn't one the player keeps
  return setExtras(c, (l) => [...l.map((x): Extra => (taken.has(x.uid) ? { ...x, hp: undefined, temp: undefined, away: undefined, cast: { ...cast, ...(!x.cast || x.cast.kept ? { kept: true } : {}) } } : x)), ...fresh])
}
export const addExtra = (c: Character, x: Omit<Extra, 'uid'>): Character => setExtras(c, (l) => [...l, { ...x, uid: newId() }])
