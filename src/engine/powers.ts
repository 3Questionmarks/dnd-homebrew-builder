// What an item does when it's used: switched on (Animated Shield, Flame Tongue) or used up until dawn (its charges, a
// property that works once a day). One that's on is an active effect like any other, so its time counts down, rests
// and conditions end it and the history has it. Its id says which item it belongs to: "item:<inventory uid>:<power>:<version>:<item>".
// What a potion does stays on whoever drank it, though the potion is gone: "used:<power>:<item or version>".
import { splitStack } from './odd'
import { spendSlot, takeAction, type Kind } from './actions'
import { dayOf } from './calendar'
import { nowOf } from './clock'
import { chargesOf, resolveItem } from './items'
import { guessPower } from './marks'
import { hasStudied } from './study'
import { endNotices } from './timed'
import type { Character, Effect, EffectDef, InventoryEntry, ItemDef, ItemPower, Registry } from './types'
import type { Computed } from './compute'

export type Power = ItemPower & { id: string; action: NonNullable<ItemPower['action']>; /** a spell it casts */ spell?: boolean }
/** One of the powers of something the character has, as the sheet offers it. */
export interface PowerOf { uid: string; it: ItemDef; p: Power; /** its effect's id */ id: string; on: boolean; /** the item is worn, held or carried as it takes, and attuned */ works: boolean }

const idOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

// A spell cast from an item takes its usual casting time. These don't take a Magic action.
const CAST: Record<string, 'bonus' | 'reaction' | 'other'> = {
  Shield: 'reaction', 'Hellish Rebuke': 'reaction', 'Feather Fall': 'reaction', 'Shining Smite': 'bonus', "Leomund's Tiny Hut": 'other', "Mordenkainen's Private Sanctum": 'other', 'Magic Circle': 'other', 'Magic Jar': 'other',
  'Planar Ally': 'other', 'Planar Binding': 'other', Clairvoyance: 'other', Scrying: 'other', Augury: 'other', Commune: 'other', Resurrection: 'other', Awaken: 'other', 'Conjure Elemental': 'other', 'Animate Dead': 'other', 'Wind Walk': 'other',
}
/** "2 eye": 2 charges from the pool called eye */
type Cost = Pick<Power, 'charges' | 'from' | 'uses'>
const costFrom = (cost: number | string): Cost => { const [charges, from] = String(cost).split(' '); return from ? { charges, from } : { charges: cost } }
const all = new WeakMap<ItemDef, Power[]>()
/** Everything the item can be used for, its spells last. */
export function powersOf(it?: ItemDef): Power[] {
  if (!it?.powers && !it?.spells && !it?.uses) return []
  let out = all.get(it)
  if (!out) {
    const spells = Object.entries(it.spells ?? {}).map(([name, how]): Power => {
      const { cost, ...more } = typeof how === 'object' ? how : { cost: how }
      return { id: `cast_${idOf(name)}`, spell: true, name, action: CAST[name.replace(/ \(.*/, '')] ?? 'action', ...(cost === 'dawn' ? { uses: 1 } : cost === 0 ? {} : costFrom(cost)), ...more }
    })
    const own = it.powers ?? [], known = new Set([SPELLS, ...own.flatMap((p) => [p.name, p.under ?? p.name]), ...spells.map((p) => bare(p.name))])
    // a part marked as an action that has nothing more to it still gets its entry
    const marked = Object.entries(it.uses ?? {}).filter(([name]) => !known.has(name)).map(([name, text]) => guessPower(name, text))
    out = [...[...own, ...marked].map((p): Power => ({ ...p, name: p.name || it.name, id: p.id ?? idOf(p.name), action: p.action ?? 'other' })), ...spells]
    all.set(it, out)
  }
  return out
}
/** Whether it stays on, rather than being over once it's used. */
export const isSwitch = (p: ItemPower) => !!(p.effects || p.note || p.conditions || p.lasts || p.pool || p.hands || p.weapon || p.becomes || p.untilTurn || p.off)

/** The mark for the spells it casts that have no part of their own. */
const SPELLS = 'Spells'
const bare = (name: string) => name.replace(/ \(.*/, '')
/** The description by its headings ("**Metal Shell.** …"), without them. What comes first has none. */
function sections(it: ItemDef) {
  const out: { head: string; text: string }[] = [{ head: '', text: '' }]
  for (const para of (it.description ?? '').split('\n\n')) {
    const m = para.match(/^\*\*(.+?)(?: \([^)]*\))?\.\*\* ?/), last = out[out.length - 1]
    if (m) out.push({ head: m[1], text: para.slice(m[0].length) })
    else if (!last.head || !/^\*\*[^*]+:\*\*/.test(para)) last.text += (last.text && '\n\n') + para  // facts of a version ("**Size:** …") come after everything
  }
  return out.filter((x) => x.text)
}
/** One entry under Actions: a power with its own name and text, or several that share them. */
export interface PowerEntry { name: string; text: string; ids: string[]; /** nothing says which part of the description it is */ unmarked?: boolean }
/** These powers of an item as entries. Their text is the part of the description marked for them, or the one under a heading
 *  with their name; spells without one share an entry. Else it's what comes before the first heading. */
export function entriesOf(it: ItemDef, list: Power[]): PowerEntry[] {
  const parts = sections(it), under = (name: string) => it.uses?.[name] ?? parts.find((x) => x.head === name)?.text
  const out: PowerEntry[] = [], spells: Power[] = [], first = () => parts[0]?.text ?? ''
  for (const p of list) {
    const cast = !!p.spell, key = p.under ?? (cast ? bare(p.name) : p.name), text = p.text ?? under(key)
    if (cast && !text) { spells.push(p); continue }
    const name = cast ? `Cast ${p.name}` : key, same = !cast && p.under ? out.find((x) => x.name === name) : undefined
    if (same) same.ids.push(p.id)
    else out.push({ name, text: text ?? first(), ids: [p.id], unmarked: text === undefined || undefined })
  }
  for (const from of [...new Set(spells.map((p) => p.from))]) {
    const own = spells.filter((p) => p.from === from), pool = it.pools?.find((x) => x.id === from)
    const naming = parts.filter((x) => x.head && own.some((p) => x.text.includes(bare(p.name)))), listed = (pool ? naming : parts).filter((x) => /^(Spells|Spellcasting)$/.test(x.head)), told = listed.length ? listed : naming
    const text = it.uses?.[SPELLS] ?? (told.map((x) => x.text).join('\n\n') || undefined)
    out.push({ name: `${own.length > 1 ? 'Cast a Spell' : `Cast ${own[0].name}`}${pool ? ` (${pool.name})` : ''}`, text: text ?? first(), ids: own.map((p) => p.id), unmarked: text === undefined || undefined })
  }
  return out
}

const powerId = (uid: string, it: ItemDef, p: Power) => `item:${uid}:${p.id}:${it.variantId ?? ''}:${it.familyId ?? it.id}`
const parts = (id: string) => { const [kind, uid, power, variant, ...item] = id.split(':'); return kind === 'item' && item.length ? { uid, power, variant: variant || undefined, item: item.join(':') } : null }
const find = (reg: Registry, id: string) => {
  const at = parts(id), it = at ? resolveItem(reg, at.item, { variant: at.variant }) : undefined, p = powersOf(it).find((x) => x.id === at!.power)
  return it && p ? { uid: at!.uid, it, p } : undefined
}
const USED = 'used:'
export const usedId = (it: ItemDef, p: Power) => `${USED}${p.id}:${it.variantId ?? it.id}`
/** A card's magic that comes again while it's still on is on once more beside it, with a time and uses of its own: "used:use_card:card_fool#2". */
export function anotherId(c: Pick<Character, 'activeEffects' | 'customFeatures'>, id: string): string {
  let n = 1
  const at = () => (n > 1 ? `${id}#${n}` : id)
  while (c.activeEffects?.includes(at()) || c.customFeatures.some((f) => f.card === at())) n++
  return at()
}
/** The same for each time a card's magic is on. A number that was rolled for it makes no difference, something chosen does. */
export const stackId = (id: string) => (id.startsWith(USED) ? id.replace(/#\d+$/, '').replace(/~\d[^:]*/, '') : id.includes(':') ? id : id.replace(/#\d+$/, ''))
/** The id with what was chosen for it: "used:use_card~str:star_card_minor". */
export const chosenId = (id: string, chosen: string[]) => id.replace(/^(used:[^:~]+)/, `$1~${chosen.join(',')}`)
/** {pick} and {pick2} in its effects are what was chosen. Without a choice those do nothing. */
function withChosen(effects: Effect[], chosen: string[]): Effect[] {
  const fill = (x: unknown): unknown => (typeof x === 'string' ? x.replaceAll('{pick}', chosen[0] ?? '').replaceAll('{pick2}', chosen[1] ?? '') : Array.isArray(x) ? x.map(fill)
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => [fill(k), fill(v)])) : x)
  return effects.flatMap((e) => { const s = JSON.stringify(e); return (s.includes('{pick}') && !chosen[0]) || (s.includes('{pick2}') && !chosen[1]) ? [] : [s.includes('{pick') ? fill(e) as Effect : e] })
}
/** The item that was used up, and what for, behind the effect it left. */
export function usedUp(reg: Registry, id: string): { it: ItemDef; p: Power } | undefined {
  if (!id.startsWith(USED)) return undefined
  const [, power, ...item] = id.replace(/#\d+$/, '').split(':'), [name, chosen] = power.split('~'), it = resolveItem(reg, item.join(':')), p = powersOf(it).find((x) => x.id === name)
  return it && p ? { it, p: p.effects ? { ...p, effects: withChosen(p.effects, chosen?.split(',') ?? []) } : p } : undefined
}
/** The id its number is kept under when only so many of what it lets you do can be done, each once. */
export const anyId = (on: string) => `${on}/any`
/** How many of those are left. */
export function anyLeft(c: Pick<Character, 'usesGiven' | 'resourcesUsed'>, on: string): number | undefined {
  const all = c.usesGiven?.[anyId(on)]
  return all === undefined ? undefined : Math.max(0, all - Object.entries(c.resourcesUsed).filter(([k, n]) => n > 0 && k.startsWith(`${on}/`)).length)
}
/** What someone who has used an item up can still do with it: breathe fire, direct the whip. */
export const powersLeft = (c: Pick<Character, 'activeEffects' | 'customFeatures' | 'usesGiven' | 'resourcesUsed'>, reg: Registry): PowerOf[] => [...(c.activeEffects ?? []), ...c.customFeatures.flatMap((f) => f.card ?? [])].flatMap((on) => {
  const u = usedUp(reg, on), any = anyLeft(c, on)
  return u ? powersOf(u.it).filter((p) => p.during === u.p.id && (any === undefined || (any > 0 && !c.resourcesUsed[`${on}/${p.id}`]))).map((p) => { const id = `${on}/${p.id}`; return { uid: on, it: u.it, p: c.usesGiven?.[id] ? { ...p, uses: c.usesGiven[id] } : p, id, on: false, works: true } }) : []
})
/** The entry of what's used. One that's gone has its uses counted with the character's others. */
export const entryFor = (c: Character, { uid, id, p }: Pick<PowerOf, 'uid' | 'id' | 'p'>): InventoryEntry | undefined =>
  uid.startsWith(USED) ? { uid, qty: 1, spent: { [p.id]: { n: c.resourcesUsed[id] ?? 0 } } } : c.inventory.find((i) => i.uid === uid)

/** The effect of an item's power that's on. */
export function powerEffect(reg: Registry, id: string): EffectDef | undefined {
  const f = usedUp(reg, id) ?? find(reg, id)
  if (!f) return undefined
  const { it, p } = f, effects: Effect[] = [...(p.effects ?? []), ...(p.note ? [{ note: p.note }] : [])]
  return { id, name: !p.drawn && powersOf(it).filter((x) => isSwitch(x) && !x.drawn).length > 1 ? `${it.name}: ${p.name}` : it.name, ...(it.card ? { icon: it.card.icon } : {}), effects, conditions: p.conditions, endsOn: p.endsOn, endsOnRoll: p.endsOnRoll, untilTurn: p.untilTurn, rest: p.untilRest ? 'ends' : it.card && p.consumes ? 'outlasts' : undefined, duration: typeof p.lasts === 'string' ? undefined : p.lasts ?? p.pool,
    ...(p.consumes ? { description: it.card && !p.during ? it.card.text : entriesOf(it, [p])[0]?.text, cast: { name: it.name, harmful: p.harmful } } : p.during && p.text ? { description: p.text } : {}) }
}
/** What of the character's is out of their hands by itself, and works (free) or doesn't (away) as if it were held. */
export function outOfHand(c: Pick<Character, 'activeEffects'>, reg: Registry): Map<string, 'free' | 'away'> {
  const out = new Map<string, 'free' | 'away'>()
  for (const id of c.activeEffects ?? []) { const f = id.startsWith('item:') ? find(reg, id) : undefined; if (f?.p.hands) out.set(f.uid, f.p.hands) }
  return out
}
/** An entry's powers, while the item `held`: worn or in hand, `awake`: attuned if it has to be. */
export const powersOn = (c: Character, e: InventoryEntry, it: ItemDef, held: boolean, awake: boolean): PowerOf[] =>
  powersOf(it).filter((p) => !p.drawn).map((p) => { const id = p.consumes ? usedId(it, p) : powerId(e.uid, it, p); return { uid: e.uid, it, p, id, on: !p.consumes && !!c.activeEffects?.includes(id), works: awake && (held || !!p.carried || !!p.consumes) } })

/** The weapon it is while these are on: other damage, a flaming blade, or another weapon altogether. */
export function weaponWith(it: ItemDef, on: Power[]): ItemDef {
  return on.reduce((w, p) => (p.weapon ? { ...w, ...p.weapon, extraDamage: [...(w.extraDamage ?? []), ...(p.weapon.extraDamage ?? [])] } : w), it)
}

// ---------- using them ----------

/** Dice that come up the same wherever this is worked out: two devices following party time have to agree. */
export function rollFor(seed: string, dice: string): number {
  let h = 2166136261
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  const next = () => { h = (h + 0x6d2b79f5) | 0; let t = Math.imul(h ^ (h >>> 15), 1 | h); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const m = dice.replace(/\s/g, '').replace('−', '-').match(/^(?:(\d+)d(\d+))?\+?(-?\d+)?$/)
  if (!m) return 0
  let n = +(m[3] ?? 0)
  for (let i = 0; i < +(m[1] ?? 0); i++) n += 1 + Math.floor(next() * +m[2])
  return n
}
/** "2d4 minutes", "1d12 hours", "10 days", in seconds */
function waitOf(seed: string, wait: string, day: number): number {
  const m = wait.match(/^(.+?) (minute|hour|day)s?$/)
  return m ? rollFor(seed, m[1]) * (m[2] === 'day' ? day : m[2] === 'hour' ? 3600 : 60) : 0
}
/** How many rounds it lasts this time. */
export const lastsFor = (c: Character, { uid, p }: Pick<PowerOf, 'uid' | 'p'>): number | undefined => (typeof p.lasts === 'string' ? Math.round(waitOf(`${uid}${p.id}${nowOf(c)}`, p.lasts, dayOf(c)) / 6) : p.lasts)
const change = (c: Character, uid: string, fn: (e: InventoryEntry) => InventoryEntry): Character => ({ ...c, inventory: c.inventory.map((e) => (e.uid === uid ? fn(e) : e)) })
const setSpent = (e: InventoryEntry, power: string, v?: NonNullable<InventoryEntry['spent']>[string]): InventoryEntry => {
  const { [power]: _was, ...rest } = e.spent ?? {}, spent = v ? { ...rest, [power]: v } : rest
  void _was
  return { ...e, spent: Object.keys(spent).length ? spent : undefined }
}
const POOL = 'pool:'
/** How many of its charges are spent. `from`: of that pool. */
export const chargesGone = (it: ItemDef, e: InventoryEntry, from?: string) => from ? e.spent?.[POOL + from]?.n ?? 0 : e.chargesUsed ?? (it.newCharges === undefined ? 0 : Math.max(0, (maxCharges(it, e) ?? 0) - it.newCharges))
export const maxCharges = (it: ItemDef, e: InventoryEntry, from?: string) => from ? it.pools?.find((p) => p.id === from)?.max ?? e.poolMax?.[from] : chargesOf(it)?.max ?? e.chargesMax
export const chargesLeft = (it: ItemDef, e: InventoryEntry, from?: string) => { const max = maxCharges(it, e, from); return max === undefined ? undefined : Math.max(0, max - chargesGone(it, e, from)) }
/** Mark how many are spent. */
export const setGone = (it: ItemDef, e: InventoryEntry, n: number, from?: string): InventoryEntry =>
  from ? setSpent(e, POOL + from, n > 0 ? { n: Math.min(n, maxCharges(it, e, from) ?? n) } : undefined) : { ...e, chargesUsed: n || (it.newCharges === undefined ? undefined : 0) }
/** What its charges are called. */
export const unitsOf = (it: ItemDef, n = 2) => { const u = it.unit ?? 'charge'; return n === 1 ? u : `${u}${/(ch|sh|s|x)$/.test(u) ? 'es' : 's'}` }
/** Its dice: `charges` is how many are spent, `left` how many it has. */
export const rollOf = (comp: Computed, x: PowerOf | undefined, dice: string, charges: number, left = 0) => (x ? comp.interp(dice.replace(/\bcharges\b/g, String(charges)).replace(/\bleft\b/g, String(left))) : dice)
/** The fewest and most charges it takes. */
export const costOf = (p: ItemPower): [number, number] => { const m = String(p.charges ?? 0).match(/^(\d+)(?:-(\d+))?$/); return m ? [+m[1], +(m[2] ?? m[1])] : [0, 0] }

/** Rounds left of what it can be on for in all (Boots of Speed: 10 minutes until a Long Rest). */
export const poolLeft = (p: Power, e: InventoryEntry) => Math.max(0, (p.pool ?? 0) - (e.spent?.[p.id]?.n ?? 0))
const PER = { dawn: 'dawn', short: 'a Short or Long Rest', long: 'a Long Rest' }
/** Why it can't be used now, or ''. */
export function powerStop(c: Character, comp: Computed, x: PowerOf): string {
  const e = entryFor(c, x), { p, it } = x, was = e?.spent?.[p.id]
  if (!e || x.on) return ''
  if (was?.left) { const h = Math.ceil(was.left / 3600), day = dayOf(c) / 3600; return `Ready again in ${h >= 2 * day ? `${Math.ceil(h / day)} days` : `${h} hr`}` }
  if (p.pool ? !poolLeft(p, e) : p.uses && !p.during && (was?.n ?? 0) >= p.uses) return p.burnsUp ? 'Burned up' : `Used until ${PER[p.per ?? (p.pool ? 'long' : 'dawn')]}`
  if (it.study?.first && !hasStudied(c, it, e)) return 'Study it first'
  if (p.absorbs?.all && (was?.n ?? 0) >= p.absorbs.all) return "It can't absorb any more"
  if (p.needs && chargesLeft(it, e, p.needs) === undefined) return `Set its ${unitsOf(it)} first`
  if (p.needs && !chargesLeft(it, e, p.needs)) return `It has no ${it.pools?.find((x) => x.id === p.needs)?.name.toLowerCase() ?? p.needs} left`
  const need = costOf(p)[0], left = chargesLeft(it, e, p.from)
  if (need && left === undefined) return `Set its ${unitsOf(it)} first`
  if (need > (left ?? 0)) return left ? `It has ${left} ${unitsOf(it, left)} left` : `No ${unitsOf(it)} left`
  if (p.hitDie && (c.hitDiceUsed ?? 0) >= c.level) return 'No Hit Point Dice left'
  if (p.action === 'other') return ''
  return (comp.economyBlocked[p.action as Kind] ?? []).join(', ')
}

const pay = (c: Character, comp: Computed, action: Power['action'] | undefined, name?: string) => (!action || action === 'other' ? c : name ? takeAction(c, comp, action, name) : spendSlot(c, comp, action))
/** Without what's in this container, or in anything in it. */
export function withoutInside(inv: InventoryEntry[], uid: string): InventoryEntry[] {
  const gone = new Set([uid])
  for (let n = 0; n !== gone.size;) { n = gone.size; for (const x of inv) if (x.in && gone.has(x.in)) gone.add(x.uid) }
  return inv.filter((x) => x.uid === uid || !gone.has(x.uid))
}
/** One of what's in this entry is gone. */
export const useUp = (c: Character, uid: string): Character => ({ ...c, inventory: c.inventory.flatMap((e) => (e.uid !== uid ? [e] : e.qty > 1 ? [splitStack(e, 1)[1]] : [])) })
/** Switch an effect on, or start its time over. */
export const effectOn = (c: Character, id: string, rounds?: number): Character => {
  const er = { ...c.effectRounds }
  if (rounds) er[id] = rounds; else delete er[id]
  return { ...c, activeEffects: [...(c.activeEffects ?? []).filter((i) => i !== id), id], effectsOff: (c.effectsOff ?? []).filter((i) => i !== id), effectRounds: er }
}
/** Nothing is left to use of what a used-up item or a card gave. */
const over = (c: Character, on: string): Character => ({ ...c, activeEffects: c.activeEffects?.filter((i) => i !== on), customFeatures: c.customFeatures.filter((f) => f.card !== on) })
/** Use it, or switch it off if it's on. `charges`: how many, where that's up to the player. `spent`: only what it takes: it
 *  goes on someone else, or your saving throw kept it off you. */
export function usePower(c0: Character, comp: Computed, x: PowerOf, charges?: number, spent?: boolean): Character {
  const { p, it, uid, id } = x
  if (x.on) return { ...pay(c0, comp, p.off), activeEffects: (c0.activeEffects ?? []).filter((i) => i !== id) }
  const e0 = entryFor(c0, x)
  if (!e0 || powerStop(c0, comp, x)) return c0
  if (uid.startsWith(USED)) {
    const paid = pay(c0, comp, p.action, `${it.name}: ${p.name}`), n = (c0.resourcesUsed[id] ?? 0) + 1
    // it can leave an effect of its own (Comet: Advantage on Death Saving Throws)
    const c = isSwitch(p) && !spent ? effectOn(paid, it.card ? anotherId(paid, usedId(it, p)) : usedId(it, p), lastsFor(c0, x)) : paid
    if (!p.uses) return c
    const { [id]: _was, ...others } = c.resourcesUsed
    void _was
    if (anyLeft(c0, uid) !== undefined) {
      const used = { ...c, resourcesUsed: { ...others, [id]: n } }
      if (anyLeft(used, uid)) return used
      return over({ ...c, resourcesUsed: Object.fromEntries(Object.entries(others).filter(([k]) => !k.startsWith(`${uid}/`))) }, uid)
    }
    return n < p.uses ? { ...c, resourcesUsed: { ...others, [id]: n } } : over({ ...c, resourcesUsed: others }, uid)
  }
  const siblings = powersOf(it), [least, most] = costOf(p), cost = Math.min(most, Math.max(least, charges ?? least)), turnsOn = isSwitch(p) && !spent, lasts = lastsFor(c0, x), seed = `${uid}${p.id}${nowOf(c0)}`
  let c = pay(c0, comp, p.action, `${it.name}: ${p.name}`)
  if (p.consumes) {
    c = useUp(c, uid)
    if (!turnsOn) return c
    // what it lets you do starts over
    return { ...effectOn(c, id, lasts), resourcesUsed: Object.fromEntries(Object.entries(c.resourcesUsed).filter(([k]) => !k.startsWith(`${id}/`))) }
  }
  if (p.empties) c = { ...c, inventory: withoutInside(c.inventory, uid) }
  const used = (e0.spent?.[p.id]?.n ?? 0) + 1
  c = change(c, uid, (e0) => {
    let e = e0
    if (cost) e = setGone(it, e, chargesGone(it, e, p.from) + cost, p.from)
    if (p.absorbs) e = setSpent({ ...e, chargesUsed: Math.max(0, chargesGone(it, e) - (charges ?? 1)) }, p.id, p.absorbs.all ? { n: (e.spent?.[p.id]?.n ?? 0) + (charges ?? 1) } : undefined)
    if (p.pool) e = setSpent(e, p.id, { n: p.pool, per: p.burnsUp ? undefined : p.per ?? 'long' })
    else if (p.uses) e = setSpent(e, p.id, { n: used, per: p.during ? undefined : p.per ?? 'dawn' })
    // the wait starts once it's over; one that lasts until it's ended starts then (settlePowers)
    if (p.wait && (p.lasts || !turnsOn)) e = setSpent(e, p.id, { n: 1, left: (lasts ?? 0) * 6 + waitOf(seed, p.wait, dayOf(c0)) })
    if (turnsOn) {
      e = { ...e, running: [...(e.running ?? []).filter((r) => r !== p.id), p.id], ...(p.hands ? { slot: undefined } : {}) }
      for (const s of siblings) if (s.during === p.id) e = setSpent(e, s.id, s.starts ? { n: s.starts } : undefined)
    }
    return e
  })
  const same = (i: string) => { const at = parts(i); return at?.uid === uid && !!p.group && siblings.some((s) => s.id === at.power && s.group === p.group) }
  if (turnsOn) {
    c = effectOn({ ...c, activeEffects: (c.activeEffects ?? []).filter((i) => !same(i)) }, id, p.pool ? poolLeft(p, e0) : lasts)
  } else if (p.during && p.uses && used >= p.uses) c = { ...c, activeEffects: (c.activeEffects ?? []).filter((i) => { const at = parts(i); return at?.uid !== uid || at.power !== p.during }) }
  return c
}
/** What an oil that coats a weapon or ammunition works on: nonmagical, and dealing Piercing or Slashing damage. */
export function coatable(reg: Registry, it: ItemDef): 'weapon' | 'ammunition' | undefined {
  if (it.rarity || it.bonus || it.tags?.includes('magic')) return undefined
  const cuts = (w: ItemDef) => w.damageType === 'piercing' || w.damageType === 'slashing'
  if (it.type === 'weapon') return !it.ranged && cuts(it) ? 'weapon' : undefined
  return it.type === 'ammunition' && Object.values(reg.items).some((w) => w.ammo === it.name && cuts(w)) ? 'ammunition' : undefined
}
/** Coat what's in an entry: one weapon or 20 pieces, as an entry of their own if there are more. */
export function coat(c: Character, reg: Registry, p: ItemPower, on: string, newUid: string): Character {
  const e = c.inventory.find((x) => x.uid === on), was = e?.itemId ? resolveItem(reg, e.itemId, { variant: e.variant, baseId: e.baseId }) : undefined, kind = was && coatable(reg, was)
  if (!e || !kind || !p.coats) return c
  const to = reg.itemAlias[p.coats[kind]], n = Math.min(e.qty, kind === 'weapon' ? 1 : 20)
  const made: InventoryEntry = { ...e, itemId: to.itemId, variant: to.variant, baseId: was.id, qty: n }
  return { ...c, inventory: c.inventory.flatMap((x) => (x !== e ? [x] : n < e.qty ? [{ ...e, qty: e.qty - n }, { ...made, uid: newUid, equipped: false, slot: undefined }] : [made])) }
}

/** The last charge was just spent, and the item may not survive it. */
export const lastCharge = (it: ItemDef, before: Character, after: Character, uid: string) => {
  const left = (c: Character) => { const e = c.inventory.find((i) => i.uid === uid); return e ? chargesLeft(it, e) : undefined }
  return left(after) === 0 && !!left(before) && /last charge, roll 1d20/i.test(it.description ?? '')
}

/** What of the items' powers is over, though nobody switched it off: effect id → why. */
export function overPowers(c: Character, comp: Computed, reg: Registry): Map<string, string> {
  const out = new Map<string, string>()
  for (const id of c.activeEffects ?? []) {
    const after = usedUp(reg, id), stop = (p: ItemPower) => { const by = comp.conditions.find((k) => p.endsWith?.includes(k.id)); if (by) out.set(id, `ended: ${by.id[0].toUpperCase()}${by.id.slice(1)}`) }
    if (after) stop(after.p)
    if (!id.startsWith('item:')) continue
    const x = comp.powers.find((i) => i.id === id), e = c.inventory.find((i) => i.uid === x?.uid)
    if (!x || !e) out.set(id, "ended: you don't have the item any more")
    else if (!x.works) out.set(id, "ended: the item isn't in use")
    else if (x.p.hands && /^(hand\d|side$)/.test(e.slot ?? '')) out.set(id, 'ended: you took hold of it')
    else stop(x.p)
  }
  return out
}
/** Put items right after a power has ended: back in the hand if there's one free, its time left kept, or its wait begun. */
export function settlePowers(c: Character, comp: Computed): Character {
  let next = c
  for (const e of c.inventory) {
    if (!e.running?.length) continue
    const mine = comp.powers.filter((x) => x.uid === e.uid), done = e.running.filter((r) => !mine.some((x) => x.p.id === r && x.on))
    if (!done.length) continue
    const running = e.running.filter((r) => !done.includes(r))
    next = change(next, e.uid, (x) => ({ ...x, running: running.length ? running : undefined }))
    for (const { p, it, id } of mine) {
      if (!done.includes(p.id)) continue
      const burn = (y: Character): Character => ({ ...y, inventory: y.inventory.flatMap((x) => (x.uid !== e.uid ? [x] : x.qty > 1 ? [setSpent({ ...x, qty: x.qty - 1 }, p.id)] : [])) })
      const left = c.effectRounds?.[id] ?? 0
      if (p.pool && left > 0) next = change(next, e.uid, (x) => setSpent(x, p.id, { n: p.pool! - left, per: p.burnsUp ? undefined : p.per ?? 'long' }))
      else if (p.pool && p.burnsUp) {
        endNotices.say.add(`${it.name} burned up`)
        next = burn(next)
      } else if (p.burnsUp && !p.pool && left <= 0) {
        endNotices.say.add(typeof p.burnsUp === 'string' ? p.burnsUp : `${it.name} burned up`)
        next = burn(next)
      }
      if (p.wait) next = change(next, e.uid, (x) => {
        const was = x.spent?.[p.id]?.left
        return setSpent(x, p.id, { n: 1, left: p.lasts ? Math.max(1, (was ?? 0) - left * 6) : waitOf(`${x.uid}${p.id}${nowOf(c)}`, p.wait!, dayOf(c)) })
      })
      // back in the hand if there's one free, and if not it falls
      if (p.hands && !e.slot && comp.gear?.side.includes(e.uid)) {
        next = change(next, e.uid, (x) => ({ ...x, equipped: false, slot: undefined }))
        endNotices.say.add(`${it.name} fell to the ground: your hands are full`)
      }
    }
  }
  return next
}

// ---------- getting them back ----------

/** Mark how many of its uses are spent, by hand. */
export const setUses = (c: Character, { uid, p, id }: PowerOf, n: number): Character => uid.startsWith(USED) ? { ...c, resourcesUsed: { ...c.resourcesUsed, [id]: n } } : change(c, uid, (e) => setSpent(e, p.id, n <= 0 ? undefined
  : p.wait ? { n: 1, left: waitOf(`${uid}${p.id}${nowOf(c)}`, p.wait, dayOf(c)) } : { n: Math.min(n, p.uses ?? n), per: p.per ?? 'dawn' }))
/** How many uses it has in all and how many are spent, and when they're back, for those that are counted by themselves. */
export function usesOf({ p }: PowerOf, e: InventoryEntry): { max: number; used: number; reset: string } | undefined {
  if ((p.during && !e.uid.startsWith(USED)) || p.pool || p.consumes || (!p.uses && !p.wait)) return undefined
  const max = p.uses ?? 1
  return { max, used: Math.min(max, e.spent?.[p.id]?.n ?? 0), reset: p.during ? 'never' : p.wait ?? RESET[p.per ?? 'dawn'] }
}
export const RESET = { dawn: 'dawn', short: 'short rest', long: 'long rest' }

/** What it regains at dawn: dice, or everything. */
export function dawnCharges(it: ItemDef, from?: string): string | 'all' | undefined {
  if (from) return it.pools?.find((p) => p.id === from)?.regain
  const m = chargesOf(it)?.regain?.match(/^Regains (.+?) charges? .*\bdawn\b/i)?.[1]
  if (!m) return undefined
  return /^(all|its|their)\b/i.test(m) ? 'all' : /^(\d+|\d+d\d+( ?[+−-] ?\d+)?)$/.test(m) ? m : undefined
}
/** Time goes by: waits get shorter, and each dawn gives back charges and what works once a day. `dawn`: when it is on each day, in seconds since midnight. */
export function tickPowers(c: Character, seconds: number, itemOf: (e: InventoryEntry) => ItemDef | undefined, dawn: (day: number) => number): Character {
  if (seconds <= 0 || !c.inventory.some((e) => e.spent || e.chargesUsed)) return c
  const from = nowOf(c), len = dayOf(c), day = (s: number) => { const d = Math.floor(s / len); return s - d * len < dawn(d) ? d - 1 : d }, first = day(from) + 1, dawns = day(from + seconds) - first + 1
  let any = false
  const inventory = c.inventory.map((e) => {
    let next = e
    for (const [k, s] of Object.entries(e.spent ?? {})) {
      if (s.left) next = setSpent(next, k, s.left > seconds ? { ...s, left: s.left - seconds } : undefined)
      else if (dawns > 0 && s.per === 'dawn') next = setSpent(next, k)
    }
    if (dawns > 0) for (const p of (e.spent && itemOf(e)?.pools) || []) {
      const was = chargesGone(itemOf(e)!, e, p.id)
      let used = was
      if (p.regain) for (let d = 0; d < dawns && used > 0; d++) used = Math.max(0, used - rollFor(`${e.uid}${p.id}${first + d}`, p.regain))
      if (used !== was) { next = setGone(itemOf(e)!, next, used, p.id); endNotices.say.add(`${itemOf(e)!.name} (${p.name}) regained ${was - used} charge${was - used === 1 ? '' : 's'}`) }
    }
    if (dawns > 0 && e.chargesUsed) {
      const it = itemOf(e), gain = it && dawnCharges(it)
      if (gain) {
        let used = e.chargesUsed
        for (let d = 0; d < dawns && used > 0; d++) used = gain === 'all' ? 0 : Math.max(0, used - Math.max(0, rollFor(`${e.uid}${first + d}`, gain)))
        const got = e.chargesUsed - used
        next = { ...next, chargesUsed: used || undefined }
        if (got) endNotices.say.add(`${it.name} regained ${got} charge${got === 1 ? '' : 's'}`)
      }
    }
    if (next !== e) any = true
    return next
  })
  return any ? { ...c, inventory } : c
}
/** A rest gives back what works once a rest. */
export function restPowers(c: Character, kind: 'short' | 'long' | 'full'): Character {
  const back = (per?: string) => per === 'short' || (per === 'long' && kind !== 'short')
  if (!c.inventory.some((e) => Object.values(e.spent ?? {}).some((s) => back(s.per)))) return c
  return { ...c, inventory: c.inventory.map((e) => Object.entries(e.spent ?? {}).reduce((x, [k, s]) => (back(s.per) ? setSpent(x, k) : x), e)) }
}
