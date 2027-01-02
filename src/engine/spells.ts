// A character's spells: those added by hand and those their items cast, what each rolls, what casting one takes, and what
// it changes. The Spells tab, the hotbar and readying all work from this. What a spell does while it lasts: spellEffects.ts.
import { addSummons, type Summoned } from './extras'
import { slotLeft, takeAction, KIND_NAME, type Kind } from './actions'
import { dropHeld } from './casts'
import { endShape } from './shape'
import type { Computed } from './compute'
import { splitTyped, untyped } from './dice'
import { effectDef } from './effects'
import { atLevel, track, tracked } from './ongoing'
import { costlyOf, fitsFor, focusFor, focusKinds, kindNamed, materialsFor, takeComponent } from './components'
import { handsStopSpell } from './equipment'
import type { Part } from './explain'
import { slug } from './loader'
import { chargesLeft, costOf, effectOn, entryFor, powerStop, unitsOf, usePower as spendPower, type PowerOf } from './powers'
import { settingsOf } from './settings'
import { endItemSpell, itemSpellId } from './itemSpells'
import { formOf, lasting, sameSpell, spellEffectId } from './spellEffects'
import type { Character, Effect, FreeUses, OwnSpell, Registry, SpellBook, SpellDef, SpellEdit, SpellPart } from './types'

export const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9]
/** "1st level" */
export const levelName = (l: number) => (l ? `${l}${['th', 'st', 'nd', 'rd'][l] ?? 'th'} level` : 'Cantrip')
export const slotName = (l: number) => `Level ${l} Spell Slots`
export const bookOf = (c: Pick<Character, 'settings'>): SpellBook => c.settings?.spells ?? {}
export const changeBook = (c: Character, fn: (b: SpellBook) => SpellBook): Character => ({ ...c, settings: { ...c.settings, spells: fn(bookOf(c)) } as Character['settings'] })

const FREE_RESET: Record<FreeUses['per'], string | undefined> = { short: 'short rest', long: 'long rest', dawn: 'dawn', never: undefined }
export const FREE_PER: [FreeUses['per'], string][] = [['long', 'Long Rest'], ['short', 'Short or Long Rest'], ['dawn', 'Dawn'], ['never', 'Never']]

/** The spell an added one is, before the player's changes. */
export const ownDef = (reg: Registry, s: OwnSpell): SpellDef | undefined => (s.custom ? { ...s.custom, id: `own_${s.id}` } : s.spell && Object.hasOwn(reg.spells, s.spell) ? reg.spells[s.spell] : undefined)
export const ownKey = (id: string) => `own:${id}`
/** The free uses of added spells, as limited uses with names of their own, by the spell's id. */
export function freeUses(list: OwnSpell[], edits: SpellBook['edits'], reg: Registry, stat: (n: string) => number, formula?: (f: string) => number): { id: string; name: string; max: number; reset?: string; source: string }[] {
  const names = new Set<string>()
  return list.flatMap((s) => {
    if (!s.free) return []
    const { by, n, per } = s.free, base = `${edits?.[ownKey(s.id)]?.name || ownDef(reg, s)?.name || 'Spell'}${s.from ? ` (${s.from})` : ' (free uses)'}`
    let name = base
    for (let i = 2; names.has(name); i++) name = `${base} ${i}`
    names.add(name)
    return [{ id: s.id, name, max: Math.max(0, by === 'number' ? Math.floor(typeof n === 'string' ? (formula ? formula(n) : +n || 1) : n ?? 1) : by === 'prof' ? stat('prof') : Math.max(1, stat(by))), reset: FREE_RESET[per], source: s.from || 'Spells' }]
  })
}
/** Change what has been added. Uses that were spent stay spent when a spell gets another name. */
export function changeOwn(c: Character, reg: Registry, fn: (b: SpellBook) => SpellBook): Character {
  const next = changeBook(c, fn), at = (x: Character) => new Map(freeUses(bookOf(x).list ?? [], bookOf(x).edits, reg, () => 0).map((f) => [f.id, f.name]))
  const was = at(c), now = at(next), used = { ...c.resourcesUsed }
  for (const [id, name] of was) if (now.get(id) !== name) delete used[name]
  for (const [id, name] of now) { const n = was.has(id) && was.get(id) !== name ? c.resourcesUsed[was.get(id)!] : undefined; if (n) used[name] = n }
  return { ...next, resourcesUsed: used }
}
/** Dawn gives back the free uses that come back then. */
export function dawnSpells(c: Character, reg: Registry): Character {
  const names = freeUses(bookOf(c).list ?? [], bookOf(c).edits, reg, () => 0).filter((f) => f.reset === 'dawn' && c.resourcesUsed[f.name])
  if (!names.length) return c
  const used = { ...c.resourcesUsed }
  for (const f of names) delete used[f.name]
  return { ...c, resourcesUsed: used }
}

// ---------- which spells ----------

export interface MySpell {
  /** what its changes and its place on the hotbar are kept under */
  key: string
  /** the spell with the player's changes */
  def: SpellDef
  /** nothing is known about it but its name */
  bare?: boolean
  edit: SpellEdit
  source: string
  own?: OwnSpell
  item?: PowerOf
  /** the class it counts as a spell of */
  cls?: string
  ability: string
  /** the level an item casts it at, with the fewest charges */
  level: number
  /** a limited number of casts that take no spell slot */
  free?: Computed['resources'][number]
  /** what modifiers add to its damage (spellBonus), a number or dice each */
  adds?: { amount?: number; dice?: string; type?: string; label: string }[]
  /** what modifiers multiply its damage by */
  times?: number
  /** its save DC and attack bonus */
  dc: { total: number; parts: Part[] }
  hit: { total: number; parts: Part[] }
}

const byName = new WeakMap<Registry['spells'], Map<string, SpellDef>>()
const plain = (s: string) => s.toLowerCase().replace(/[’']/g, '').trim()
/** A spell by its name, or another name of its. */
export function spellNamed(reg: Registry, name: string): SpellDef | undefined {
  let m = byName.get(reg.spells)
  if (!m) byName.set(reg.spells, m = new Map(Object.values(reg.spells).flatMap((d) => [...(d.aliases ?? []), d.name].map((n): [string, SpellDef] => [plain(n), d]))))
  return m.get(plain(name))
}

const TIMES: Kind[] = ['action', 'bonus', 'reaction']
/** What casting it takes from a turn, if it's done in one. */
export const kindOf = (d: Pick<SpellDef, 'time'>): Kind | undefined => TIMES.find((k) => k === d.time)
export const timeName = (d: Pick<SpellDef, 'time'>) => { const k = kindOf(d); return k ? KIND_NAME[k] : d.time ?? '' }

const UNITS: Record<string, number> = { round: 1, minute: 10, hour: 600, day: 14400 }
/** "10 minutes" → 100 */
export const roundsIn = (s?: string) => { const m = s?.match(/(\d+)\s*(round|minute|hour|day)s?\b/i); return m ? +m[1] * UNITS[m[2].toLowerCase()] : undefined }
const edited = (d: SpellDef, e: SpellEdit): SpellDef => ({
  ...d, name: e.name || d.name, icon: e.icon || d.icon, tint: e.color || d.tint, rune: e.rune ?? d.rune, time: e.time || d.time, range: e.range || d.range, duration: e.duration || d.duration, damage: e.damage && !d.heal ? e.damage : d.damage, heal: e.damage && d.heal ? e.damage : d.heal,
  ...(e.duration ? { rounds: roundsIn(e.duration), roundsAt: undefined } : d.rounds ? {} : { rounds: roundsIn(d.duration) }),
  concentration: e.concentration ?? d.concentration, freeAt: e.concentration === undefined ? d.freeAt : undefined, ritual: e.ritual ?? d.ritual, ...(e.type ? { types: undefined } : {}),
})

/** The save DC and attack bonus an item gives its spells, where it says them. */
export function itemNumbers(x: PowerOf): { dc?: number; hit?: number } {
  const text = x.it.description ?? '', dc = x.p.forces?.dc ?? text.match(/\bsave DC (?:is )?(\d+)/)?.[1], hit = text.match(/spell attack bonus (?:is )?\+(\d+)|\(\+(\d+) to hit\)|\+(\d+) to hit\b/)
  return { dc: dc === undefined ? undefined : +dc, hit: hit ? +(hit[1] ?? hit[2] ?? hit[3]) : undefined }
}

/** A spell as what gives it says: another casting time, range, components or Concentration */
function givenWay(d: SpellDef, s: OwnSpell): SpellDef {
  if (!s.time && !s.range && s.components === undefined && s.concentration === undefined) return d
  const r = d.range?.match(/^(\d+)(\s*(?:feet|ft\.?|foot))/i), x = s.range
  const feet = x && (r || x.set !== undefined) ? (x.set ?? (+r![1] + (x.add ?? 0)) * (x.times ?? 1)) : undefined
  return { ...d, ...(s.time ? { time: s.time } : {}), ...(s.components !== undefined ? { components: s.components === 'none' ? '' : s.components, ...(s.components.includes('M') ? {} : { material: undefined }) } : {}),
    ...(s.concentration !== undefined ? { concentration: s.concentration } : {}), ...(feet !== undefined ? { range: r ? d.range!.replace(r[0], `${Math.floor(feet)}${r[2]}`) : `${Math.floor(feet)} feet` } : {}) }
}
/** The modifiers that go for this spell (`spellBonus`): by its level, the ability it's cast with, its class, or the spell itself */
type SpellMod = { label: string; how: 'add' | 'multiply' | 'setBase' | 'set'; set?: string; type?: string; dice?: string; amount: number }
function bonusesFor(comp: Computed, s: Pick<MySpell, 'def' | 'cls' | 'ability'>, to: NonNullable<Effect['spellBonus']>['to']): SpellMod[] {
  return comp.effects.flatMap(({ effect, source, key }) => {
    const b = effect.spellBonus
    if (b?.to !== to || (b.levels?.length && !b.levels.map(Number).includes(s.def.level)) || (b.ability && b.ability !== s.ability) || (b.class && b.class !== s.cls) || (b.spell && b.spell !== s.def.id)) return []
    const at = comp.at(key)
    if (!at.requiresOk(effect.when)) return []
    const label = source.split(': ').at(-1)!, add = b.add === undefined ? '' : String(b.add)
    const dice = /\d*d\d+/.test(add)
    return [{ label, how: b.how ?? 'add', set: b.set, type: b.type, dice: dice ? at.interp(add) : undefined, amount: dice || !add ? 0 : at.evalF(add) }]
  })
}
/** A number with what modifiers do to it: the highest base set, then what's added, then multiplied (rounded down), then the highest set */
function changed(n: { total: number; parts: Part[] }, l: SpellMod[]): { total: number; parts: Part[] } {
  if (!l.length) return n
  const best = (how: SpellMod['how']) => l.filter((x) => x.how === how).sort((a, b) => b.amount - a.amount)[0]
  const set = best('set')
  if (set) return { total: set.amount, parts: [{ amount: set.amount, label: set.label, sub: 'sets it' }] }
  const base = best('setBase'), parts: Part[] = base ? [{ amount: base.amount, label: base.label, sub: 'sets the base' }] : n.parts.length ? [...n.parts] : [{ amount: n.total, label: 'Its own' }]
  for (const x of l) if (x.how === 'add' && x.amount) parts.push({ amount: x.amount, label: x.label })
  let total = parts.reduce((k, p) => k + p.amount, 0)
  for (const x of l) if (x.how === 'multiply' && x.amount) { const was = total; total = Math.floor(total * x.amount); parts.push({ amount: total - was, label: x.label, sub: `× ${x.amount}` }) }
  return { total, parts }
}
/** A spell with what modifiers do to it: its DC and attack, range, casting time and damage */
function withBonuses(comp: Computed, s: MySpell): MySpell {
  const dc = bonusesFor(comp, s, 'dc'), hit = bonusesFor(comp, s, 'attack'), range = bonusesFor(comp, s, 'range'), time = bonusesFor(comp, s, 'time').find((x) => x.set)?.set, dmg = bonusesFor(comp, s, 'damage')
  if (!dc.length && !hit.length && !range.length && !time && !dmg.length) return s
  const r = s.def.range?.match(/^(\d+)(\s*(?:feet|ft\.?|foot))/i)
  // a range in feet changes in its place; one that isn't (Self, Touch) only by setting it
  const feet = range.length && (r || range.some((x) => x.how === 'set' || x.how === 'setBase')) ? changed({ total: r ? +r[1] : 0, parts: [] }, range).total : undefined
  const newRange = feet === undefined ? undefined : r ? s.def.range!.replace(r[0], `${feet}${r[2]}`) : `${feet} feet`
  // damage: a base set is the spell's own dice; what's set is all of it; multiplied before what's added
  const typed = (d: string) => (splitTyped(d) ? d : `${d} ${splitTyped(s.def.damage ?? '')?.[0]?.type ?? ''}`.trim())
  const baseDmg = dmg.filter((x) => x.how === 'setBase' && x.dice).at(-1), setDmg = dmg.filter((x) => x.how === 'set' && x.dice).at(-1), times = dmg.filter((x) => x.how === 'multiply' && x.amount).reduce((k, x) => k * x.amount, 1)
  const adds = dmg.filter((x) => x.how === 'add')
  return {
    ...s, dc: changed(s.dc, dc), hit: changed(s.hit, hit), ...(adds.length ? { adds } : {}), ...(times !== 1 ? { times } : {}),
    def: { ...s.def, ...(time ? { time } : {}), ...(newRange ? { range: newRange } : {}), ...(setDmg ? { damage: typed(setDmg.dice!), cantrip: false, upcast: undefined } : baseDmg ? { damage: typed(baseDmg.dice!) } : {}) },
    ...(setDmg ? { adds: undefined, times: undefined } : {}),
  }
}

/** Every spell the character can cast, or has. */
export function spellsOf(char: Character, comp: Computed, reg: Registry): MySpell[] {
  const book = bookOf(char), named = (id: string) => reg.rules.abilities.some((a) => a.id === id)
  /** `ability`: '' when nothing says one, for what the character has usually */
  const number = (kind: 'dc' | 'attack', ability: string, cls: string | undefined, e: SpellEdit, fixed?: { n?: number; from: string }): { total: number; parts: Part[] } => {
    const set = kind === 'dc' ? e.setDc : e.setHit, more = (kind === 'dc' ? e.dc : e.hit) || 0, stat = `spell.${kind}`, asClass = comp.casters.some((x) => x.own && x.id && x.id === cls)
    if (set !== undefined) return { total: set, parts: [{ amount: set, label: 'Set by hand' }] }
    const own: Part[] = more ? [{ amount: more, label: 'Your own modifier' }] : [], of = (parts: Part[]) => ({ total: parts.reduce((n, p) => n + p.amount, 0), parts })
    if (fixed?.n !== undefined && !e.ability) return of([{ amount: fixed.n, label: fixed.from }, ...own])
    const at = asClass && !e.ability ? `${stat}.${cls}` : ability ? `${stat}.${ability}` : stat
    // with another ability, or for a class that casts none itself, what goes for the class still counts
    const ofClass = cls && at !== `${stat}.${cls}` ? [...comp.contributions(`${stat}.${cls}`).map((c) => ({ amount: c.amount, label: c.label })), ...(char.statAdjust?.others?.[`${stat}.${cls}`] ?? []).map((m) => ({ amount: m.amount || 0, label: m.note || 'Your own modifier' }))] : []
    const base = comp.explain(at), all = of([...ofClass, ...own])
    return { total: comp.stat(at) + all.total, parts: [...base, ...all.parts] }
  }
  const own = [...(book.list ?? []), ...(comp.granted ?? [])].flatMap((s): MySpell[] => {
    const d = ownDef(reg, s), key = ownKey(s.id), edit = book.edits?.[key] ?? {}
    const mine = named(edit.ability ?? '') ? edit.ability : undefined, of = comp.casters.find((x) => x.own && x.id && x.id === s.cls)?.ability, says = mine ?? of ?? (named(s.ability ?? '') ? s.ability : undefined), ability = says ?? comp.spellAbility, free = comp.resources.find((r) => r.spell === s.id)
    const def = d ?? { id: s.spell ?? s.id, name: s.spell?.replace(/_/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase()) ?? 'Spell', level: 0 }
    return [{ key, def: edited(givenWay(def, s), edit), bare: !d, edit, source: s.from ?? '', own: s, cls: s.cls, ability, level: Math.max(def.level, s.castAt ?? 0), free, dc: number('dc', says ?? '', s.cls, edit), hit: number('attack', says ?? '', s.cls, edit) }]
  })
  const items = comp.powers.filter((x) => x.p.spell && (x.works || x.on) && (!x.p.during || comp.powers.some((y) => y.uid === x.uid && y.p.id === x.p.during && y.on))).map((x): MySpell => {
    const key = `item:${x.uid}:${x.p.id}`, edit = book.edits?.[key] ?? {}, m = x.p.name.match(/^(.*?)(?: \((.*)\))?$/)!, at = m[2]?.match(/^level (\d)$/)?.[1], found = spellNamed(reg, m[1])
    const def: SpellDef = { ...(found ?? { id: slug(m[1]), name: m[1], level: +(at ?? 0), save: x.p.forces?.ability, saved: x.p.forces?.saved === 'half' ? 'half' : 'none', damage: x.p.roll }), ...(m[2] && !at ? { name: x.p.name } : {}), time: x.p.action === 'other' ? found?.time ?? '1 minute' : x.p.action }
    const ability = edit.ability && named(edit.ability) ? edit.ability : comp.spellAbility, says = itemNumbers(x)
    return { key, def: edited(def, edit), bare: !found, edit, source: x.it.name, item: x, ability, level: Math.max(def.level, +(at ?? 0)), dc: number('dc', edit.ability ? ability : '', undefined, edit, { n: says.dc, from: x.it.name }), hit: number('attack', edit.ability ? ability : '', undefined, edit, { n: says.hit, from: x.it.name }) }
  })
  return [...own, ...items].map((s) => withBonuses(comp, s)).sort((a, b) => a.def.level - b.def.level || a.def.name.localeCompare(b.def.name))
}

// ---------- what it rolls ----------

const tokens = (e: string) => e.split('+').map((t) => t.trim()).filter(Boolean)
/** `expr` with `up` added `n` times, more dice of a kind it has already joining those: 8d6 fire and two times 1d6 fire is 10d6 fire. */
export function grow(expr: string, up: string | undefined, n: number): string {
  if (!up || n <= 0) return expr
  const out = tokens(expr)
  for (const u of tokens(up)) {
    const m = u.match(/^(?:(\d*)d(\d+)|(\d+))\s*(.*)$/)
    if (!m) continue
    const die = m[2], add = +(die ? m[1] || 1 : m[3]) * n, type = m[4]
    const at = out.findIndex((t) => { const x = t.match(/^(?:(\d*)d(\d+)|(\d+))\s*(.*)$/); return x && x[2] === die && (!x[4] || !type || x[4] === type) })
    if (at < 0) { out.push(`${add}${die ? `d${die}` : ''}${type ? ` ${type}` : ''}`); continue }
    out[at] = out[at].replace(die ? /^(\d*)(?=d)/ : /^(\d+)/, (x) => String(+(x || 1) + add))
  }
  return out.join(' + ')
}
/** Added before the first damage type, so it's of that type: "1d8 force" and 3 is "1d8 + 3 force". */
const plusNumber = (expr: string, n: number) => (n ? expr.replace(/^([^a-z]*(?:d\d+[^a-z]*)*)/, (x) => `${x.trim()} ${n < 0 ? '-' : '+'} ${Math.abs(n)} `).replace(/ +/g, ' ').trim() : expr)
/** 1 to 4: what a cantrip's dice are multiplied by at this character level. */
export const cantripStep = (level: number) => 1 + [5, 11, 17].filter((l) => level >= l).length

export interface Rolls { name?: string; attack?: 'melee' | 'ranged'; save?: string; saved?: SpellPart['saved']; damage?: string; heal?: string; temp?: string }
export interface CastRolls { parts: Rolls[]; /** how many times the first is rolled, and what one is called */ times: number; timesName?: string; targets: number }
/** Everything the spell rolls when it's cast at this level, with the character's numbers in it. */
export function rollsAt(s: Pick<MySpell, 'def' | 'edit' | 'ability'> & { adds?: MySpell['adds']; times?: number }, level: number, comp: Computed, charLevel: number, type?: string): CastRolls {
  const { def, edit } = s, up = Math.max(0, level - def.level), step = cantripStep(charLevel), mod = s.ability ? comp.stat(s.ability) : 0
  const dice = (p: SpellPart, expr: string | undefined, main: boolean) => {
    if (!expr) return undefined
    let e = grow(expr, p.upcast, up)
    if (main && def.cantrip && def.level === 0) e = e.replace(/(\d*)d(\d+)/g, (_, n: string, d: string) => `${+(n || 1) * step}d${d}`)
    if (p.addMod) e = plusNumber(e, mod)
    if (main && edit.more?.trim()) { const m = edit.more.trim(); e = /^[+-]?\s*\d+$/.test(m) ? plusNumber(e, +m.replace(/\s/g, '')) : `${e} + ${m.replace(/^\+\s*/, '')}` }
    const one = main || p.types ? edit.type || (p.types && (type && p.types.includes(type) ? type : p.types[0])) : undefined
    // what modifiers add to its damage: a number to its own, dice of a type of their own
    if (main && p.damage && expr === p.damage && s.times && s.times !== 1) { const t = splitTyped(e)?.[0]?.type; e = `(${untyped(e)}) * ${s.times}${t ? ` ${t}` : ''}` }
    if (main && p.damage && expr === p.damage) for (const a of s.adds ?? []) if (a.amount) e = plusNumber(e, a.amount)
    const extra = main && p.damage && expr === p.damage ? (s.adds ?? []).filter((a) => a.dice).map((a) => ` + ${a.dice}${a.type ? ` ${a.type}` : ''}`).join('') : ''
    return comp.interp(one ? `${untyped(e)} ${one}` : e) + extra
  }
  const part = (p: SpellPart, main: boolean): Rolls => ({ name: p.name, attack: p.attack, save: p.save, saved: p.saved, damage: dice(p, p.damage, main), heal: dice(p, p.heal, main), temp: dice(p, p.temp, main && !p.damage && !p.heal) })
  return {
    parts: [part(def, true), ...(def.also ?? []).map((p) => part(p, false))].filter((p) => p.attack || p.save || p.damage || p.heal || p.temp),
    times: (def.times ?? 1) + (def.timesUp ?? 0) * up + (def.timesCantrip ? step - 1 : 0), timesName: def.timesName, targets: (def.targets ?? 1) + (def.targetsUp ?? 0) * up,
  }
}

/** What one of its hits is called: "Magic Missile dart 2". */
export const hitName = (name: string, r: CastRolls, n: number) => (r.times > 1 ? `${name} ${r.timesName ?? ''}`.trim() + ` ${n + 1}` : name)

// ---------- after a hit ----------

/** A spell cast as part of a hit (Divine Smite), at one level: what it adds, and why it can't be. */
export interface HitSpell { key: string; s: MySpell; way: PayWay; ways: PayWay[]; damage?: string; save?: string; stop: string }
/** Those that can go on this attack. `levels`: the slot picked for each, by its key. */
export function hitSpells(char: Character, comp: Computed, reg: Registry, ranged: boolean, levels: Record<string, Pay> = {}, blocked?: string): HitSpell[] {
  return spellsOf(char, comp, reg).filter((s) => s.def.onHit === 'any' || (s.def.onHit === 'melee' && !ranged)).flatMap((s) => {
    const ways = waysToPay(s, char, comp).filter((w) => w.pay.by !== 'ritual'), way = ways.find((w) => levels[s.key] && samePay(w.pay, levels[s.key]) && !w.why) ?? bestPay(ways) ?? ways[0]
    if (!way) return []
    const p = rollsAt(s, way.level, comp, char.level).parts[0]
    return [{ key: s.key, s, way, ways: ways.filter((w) => !w.why), damage: p?.save ? undefined : p?.damage, save: p?.save, stop: way.why ? 'No uses or spell slots left' : castStops(char, comp, reg, s, way.pay, blocked)[0] ?? '' }]
  })
}

// ---------- casting ----------

/** What pays for a cast: one of its free uses, a spell slot, the item's charges, 10 more minutes, or nothing. */
export type Pay = { by: 'free' } | { by: 'slot'; level: number } | { by: 'item'; charges: number } | { by: 'ritual' } | { by: 'none' }
export interface PayWay { pay: Pay; label: string; /** the level it's cast at */ level: number; left?: number; why?: string }
export const samePay = (a: Pay, b: Pay) => JSON.stringify(a) === JSON.stringify(b)

export const usesSlots = (s: MySpell) => !s.item && s.def.level > 0 && !s.own?.noSlot
export function waysToPay(s: MySpell, char: Character, comp: Computed): PayWay[] {
  const { def, item } = s, out: PayWay[] = []
  if (item) {
    const e = entryFor(char, item), [least, most] = costOf(item.p), left = e && chargesLeft(item.it, e, item.p.from), why = powerStop(char, { ...comp, economyBlocked: {} }, item)
    if (!most) return [{ pay: { by: 'item', charges: 0 }, label: item.p.uses ? 'Use' : 'Cast', level: s.level, why }]
    for (let n = least; n <= most; n++) out.push({ pay: { by: 'item', charges: n }, label: `${n} ${unitsOf(item.it, n)}`, level: Math.min(9, s.level + (most > least ? n - least : 0)), why: why || (left !== undefined && n > left ? `${left} left` : '') })
    return out
  }
  if (s.free) { const left = s.free.max - (char.resourcesUsed[s.free.name] ?? 0); out.push({ pay: { by: 'free' }, label: 'Free cast', level: def.level, left, why: left <= 0 ? 'none left' : '' }) }
  if (usesSlots(s)) for (const r of comp.resources) if (r.slot && r.slot >= def.level) {
    const left = r.max - (char.resourcesUsed[r.name] ?? 0)
    out.push({ pay: { by: 'slot', level: r.slot }, label: levelName(r.slot), level: r.slot, left, why: left <= 0 ? 'none left' : '' })
  }
  if (def.level > 0 && def.ritual) out.push({ pay: { by: 'ritual' }, label: 'Ritual', level: def.level })
  // a cantrip, or something nothing says the limits of
  if (def.level === 0 ? !s.free : !out.length && !usesSlots(s)) out.push({ pay: { by: 'none' }, label: def.level ? 'At will' : 'Cast', level: def.level })
  return out
}
/** The first way that works: what's free before what isn't. */
export const bestPay = (ways: PayWay[]) => ways.find((w) => !w.why && w.pay.by !== 'ritual') ?? ways.find((w) => !w.why)

/** Whether it can be cast in one go now, and why not. A player can cast it anyway. */
export function castStops(char: Character, comp: Computed, reg: Registry, s: MySpell, pay: Pay | undefined, blocked?: string): string[] {
  const { def } = s, out: string[] = [], kind = pay?.by === 'ritual' ? undefined : kindOf(def), opt = settingsOf(char, reg).options
  if (comp.noSpells.length) out.push(`You can't cast spells: ${comp.noSpells.join(', ')}`)
  if (kind && !slotLeft(char, comp, kind)) out.push(comp.economyBlocked[kind]?.length ? `No ${KIND_NAME[kind]}s: ${comp.economyBlocked[kind]!.join(', ')}` : `No ${KIND_NAME[kind]}s left this turn`)
  if (def.concentration && blocked) out.push(`You can't concentrate: ${blocked}`)
  if (pay?.by === 'slot' && kind !== 'reaction' && char.turnBased && char.turnUsed?.slotCast && opt.oneSlotSpell !== false) out.push('Already cast with a slot this turn')
  // an item needs no components, and where the spell is an attack the weapon is its component
  const bare = s.item || def.onWeapon?.strike, kinds = focusKinds(char, reg, s.cls), mats = bare || !def.components?.includes('M') ? undefined : materialsFor(char, comp, reg, def, s.cls)
  if (mats && opt.spellComponents !== false) {
    const priced = costlyOf(def.material, def.costs)
    for (const x of priced) if (!fitsFor(char, reg, x).length) out.push(`You don't have ${x.what} worth ${x.gp.toLocaleString('en-US')}+ GP at hand`)
    if (!priced.length && !mats.ok) out.push(`No Component Pouch${kinds.map((k, i) => `${i === kinds.length - 1 ? ' or' : ','} ${kindNamed(reg, k) ?? k}`).join('')} at hand (Material)`)
  }
  if (!bare && comp.gear && opt.spellHands !== false) {
    const c = def.components ?? '', no = handsStopSpell(char, reg, comp.gear, { somatic: c.includes('S'), material: c.includes('M'), worn: mats?.worn, focus: (it) => focusFor(it, s.cls, kinds, reg) }, comp.somaticHandsFull.length > 0)
    if (no) out.push(no)
  }
  return out
}

export interface CastHow { /** the spell's `amount` */ amount?: number; /** the creatures it brings */ summon?: Summoned[]; pay: Pay; level: number; /** what was chosen from its `picks` */ pick?: string; /** the weapon of yours it goes on, by its place in the inventory */ weapon?: string; /** what it does goes on yourself */ self?: boolean; /** someone else has it, and keeping it up is seen to with that */ others?: boolean; /** what the cast is known by, for Concentration */ id: string; /** the damage type picked */ type?: string; /** who it's on, in words */ to?: string; /** it was readied, and is let go with a Reaction */ readied?: boolean; /** Material components it uses up */ uses?: { uid: string; n: number }[] }
/** Spend what pays for it. */
function spendOn(c0: Character, comp: Computed, s: MySpell, pay: Pay, kind?: Kind): Character {
  const { item } = s
  let c = c0
  if (item && pay.by === 'item') c = spendPower(c, { ...comp, economyBlocked: {} }, { ...item, p: { ...item.p, action: 'other' } }, pay.charges)
  const spend = pay.by === 'free' ? s.free?.name : pay.by === 'slot' ? slotName(pay.level) : undefined
  if (spend) c = { ...c, resourcesUsed: { ...c.resourcesUsed, [spend]: (c.resourcesUsed[spend] ?? 0) + 1 } }
  return pay.by === 'slot' && kind !== 'reaction' && c.turnBased ? { ...c, turnUsed: { ...c.turnUsed, slotCast: 1 } } : c
}
/** The components it uses up, by what was picked for each (its place in the inventory, or '' for none), and otherwise the cheapest that will do. */
export const componentsUsed = (c: Character, reg: Registry, s: MySpell, picked: Record<number, string> = {}): { uid: string; n: number }[] =>
  s.item || settingsOf(c, reg).options.spellComponents === false ? [] : costlyOf(s.def.material, s.def.costs).flatMap((x, i) => {
    const fits = x.used && picked[i] !== '' ? fitsFor(c, reg, x) : [], f = fits.find((y) => y.e.uid === picked[i]) ?? fits[0]
    return f ? [{ uid: f.e.uid, n: f.n }] : []
  })
/** A readied spell is cast at once: it's paid for, and held with Concentration as long as `holds` is on. The Ready action pays for its time. */
export const holdSpell = (c: Character, comp: Computed, reg: Registry, s: MySpell, pay: Pay, id: string, holds: string): Character =>
  ({ ...effectOn(dropHeld(componentsUsed(c, reg, s).reduce(takeComponent, spendOn(c, comp, s, pay))), 'concentrating', -1), concentratingOn: { id, name: `${s.def.name} (readied)`, holds: [holds], readied: true } })

/** Cast it: spend what it takes, start concentrating, and put what it does on you. */
export function castSpell(c0: Character, comp: Computed, reg: Registry, s: MySpell, { pay, level, pick, weapon, self, others, id, type, to, readied, uses, summon, amount }: CastHow): Character {
  const def = atLevel(formOf(s.def, pick), level, c0.level), kind = readied ? 'reaction' : pay.by === 'ritual' ? undefined : kindOf(def), timed = kind ? takeAction(c0, comp, kind, def.name) : c0
  let c = readied ? timed : (uses ?? []).reduce(takeComponent, spendOn(timed, comp, s, pay, kind))
  if (def.onWeapon) c = endItemSpell(c, def)
  // whoever sent it to others has seen to the Concentration already
  const on = weapon ? itemSpellId(def, weapon, level, type, { ability: s.ability, level: c0.level }) : !others && self && lasting(def) ? spellEffectId(def, level, pick ?? type, s.dc.total, amount) : undefined, group = others && !def.concentration ? id : undefined
  if (def.concentration && !others) c = { ...effectOn(dropHeld(c), 'concentrating', def.rounds ?? -1), concentratingOn: { id, name: def.name } }
  if (on && def.shape) c = endShape(c, reg)
  if (on) c = effectOn({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => !sameSpell(x, on)) }, on, def.rounds ?? effectDef(reg, on)?.duration ?? -1)
  if (on && def.makes) c = { ...c, inventory: [...c.inventory, { uid: `made${id}`, custom: { id: `made_${def.id}`, ...def.makes.item }, qty: def.makes.qty, made: { by: c.id, on } }] }
  // an item that stays on while its spell lasts has an effect already
  const byItem = s.item && c.activeEffects?.includes(s.item.id) ? s.item.id : undefined
  const bring = (c: Character, on?: string) => (summon ? addSummons(c, summon, s, comp, { level, on, one: def.summons?.one }) : c)
  if (!tracked(def)) return bring(on && def.concentration ? { ...c, concentratingOn: { ...c.concentratingOn!, holds: [on] } } : c)
  const now = track(c, reg, s, def, def.apart ? undefined : on ?? byItem, { key: s.key, level, type, pick, to, group, others })
  return bring(def.concentration && now.char.concentratingOn?.name === def.name ? { ...now.char, concentratingOn: { ...now.char.concentratingOn, holds: [now.id, ...(def.apart && on ? [on] : [])], ...(byItem ? {} : { by: now.id }) } } : now.char, now.id)
}
