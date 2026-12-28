import type { Computed } from './compute'
import { itemOf } from './compute'
import { isBroken } from './body'
import { slotLeft, spendSlot } from './actions'
import { outOfHand } from './powers'
import type { Character, Effect, InventoryEntry, ItemDef, Registry } from './types'

// Where equipped things are: worn in a slot, held in a hand, or kept to hand as a side arm. An inventory entry says
// which with `slot` (a worn slot's id, "hand0", "hand1"… or "side"). Entries that don't, or whose slot is gone, get the
// first place that fits, so nothing anyone had equipped is taken off. All of it is behind the `equipSlots` rule.

/** The kinds of things that go in slots. Which slot takes which is up to the layout. */
export const KINDS = [['head', 'Headwear'], ['eyes', 'Eyewear'], ['cloak', 'Cloaks'], ['armor', 'Armor'], ['robe', 'Robes'], ['bracers', 'Bracers'], ['gloves', 'Gloves'], ['belt', 'Belts'], ['feet', 'Footwear'], ['neck', 'Amulets'], ['ring', 'Rings'], ['clothes', 'Casual wear'], ['other', 'Anything else']] as const
export type WornKind = (typeof KINDS)[number][0]
export type SlotId = WornKind | 'hand'
export const SLOT_NAMES: Record<SlotId, string> = { ...Object.fromEntries(KINDS), hand: 'Hand' } as Record<SlotId, string>
const isSlot = (s: unknown): s is SlotId => typeof s === 'string' && Object.hasOwn(SLOT_NAMES, s)
export const handName = (i: number) => (i === 0 ? 'Main hand' : i === 1 ? 'Off hand' : `Hand ${i + 1}`)

/** A slot for worn things. `count`: how many go in it, null = as many as you like. `at`: where the menu shows it. */
export interface SlotDef { id: string; name: string; accepts: WornKind[]; count: number | null; at: 'left' | 'right' | 'below' }
export interface EquipLayout { hands: number; /** side arms */ side: number | null; slots: SlotDef[] }
export const MAX_HANDS = 12, MAX_SLOTS = 40, MAX_COUNT = 50

// the order the user picked, after Baldur's Gate 3: the body from head to feet down the left, cloak, jewellery and belt on the right
const one = (id: WornKind, name: string, count: number | null, at: SlotDef['at'] = 'left', accepts: WornKind[] = [id]): SlotDef => ({ id, name, accepts, count, at })
/** `robe`: one of its own, or it takes the place of armor. `n`: how many of what the book gives no number for. */
const layout = (robe: boolean, n: { eyes: number | null; belt: number | null; neck: number | null; ring: number | null }): EquipLayout => ({ hands: 2, side: null, slots: [
  one('head', 'Headwear', 1), one('eyes', 'Eyes', n.eyes), ...(robe ? [one('armor', 'Armor', 1), one('robe', 'Robe', null)] : [one('armor', 'Armor or robe', 1, 'left', ['armor', 'robe'])]),
  one('gloves', 'Gloves', 1), one('bracers', 'Bracers', 1), one('feet', 'Footwear', 1),
  one('cloak', 'Cloak', 1, 'right'), one('neck', 'Amulet', n.neck, 'right'), one('belt', 'Belt', n.belt, 'right'), one('ring', 'Ring', n.ring, 'right'), one('clothes', 'Casual wear', 1, 'right'), one('other', 'Other', null, 'below')] })
const free = { eyes: null, belt: null, neck: null, ring: null }
// "rules" is PHB "Multiple Items of the Same Kind", which gives no number for the rest
export const LAYOUTS: Record<string, EquipLayout> = { rules: layout(true, free), rai: layout(false, free), homebrew: layout(false, { eyes: 1, belt: 1, neck: 1, ring: 2 }) }

// what a wondrous item is, by its name: the books don't say it any other way
const BY_NAME: [SlotId, RegExp][] = [
  ['cloak', /\b(cloak|cape|mantle)\b|^wings of flying/i],
  ['head', /\b(hat|cap|helm|helmet|headband|circlet|crown|hood|mask|tiara|diadem)\b/i],
  ['eyes', /\b(goggles|glasses|lenses|spectacles)\b|^eyes of/i],
  ['neck', /\b(amulet|necklace|periapt|medallion|brooch|pendant|talisman|scarab)\b/i],
  ['bracers', /\b(bracers?|vambraces?)\b/i],
  ['gloves', /\b(gloves?|gauntlets?)\b/i],
  ['feet', /\b(boots?|slippers?|shoes|sandals)\b/i],
  ['belt', /\b(belt|girdle)\b/i],
  ['robe', /\b(robes?|vestments?)\b/i],
  ['clothes', /\b(clothes|clothing|costume|outfit)\b/i],
]
const HELD = new Set(['weapon', 'magic weapon', 'shield', 'rod', 'staff', 'wand'])
export const isShield = (it?: ItemDef) => it?.type === 'shield' || (it?.type === 'magic armor' && /\bshield\b/i.test(it.name))
/** Where an item goes. Homebrew can say with `slot:`, and so can the sheet for one item. */
export function slotOf(it: ItemDef): SlotId {
  if (isSlot(it.slot)) return it.slot
  if (HELD.has(it.type) || isShield(it)) return 'hand'
  if (it.type === 'armor' || it.type === 'magic armor') return 'armor'
  if (it.type === 'ring') return 'ring'
  const named = BY_NAME.find(([, re]) => re.test(it.name))?.[0]
  if (named) return named
  if (it.tags?.includes('container')) return 'other'
  if (it.tags?.includes('focus') || it.focus) return 'hand'
  const text = it.description ?? ''
  return /\bholding (this|the|it|one end)\b/i.test(text) && !/\b(wearing|wear|worn)\b/i.test(text) ? 'hand' : 'other'
}
/** The same for something owned: giving it a name of your own doesn't move it. */
export function slotOfEntry(reg: Registry, e: InventoryEntry): SlotId {
  const it = itemOf(reg, e)
  if (!it) return 'other'
  const plain = e.edits?.name ? itemOf(reg, { ...e, edits: { ...e.edits, name: undefined } }) : it
  return slotOf(plain ?? it)
}
export const needsTwoHands = (it?: ItemDef) => !!it?.properties?.some((p) => /^two-handed/i.test(p))

export type Limits = EquipLayout
/** The slots the rules give, or null with the rule off. A feature's `add: { slot.ring: 1 }` comes on top (compute); its `slot.hand` has to be a plain number. */
export function limitsOf({ options, equipLayout }: { options: Record<string, unknown>; equipLayout?: EquipLayout }, effects: { effect: Effect }[] = []): Limits | null {
  const mode = String(options.equipSlots), l = mode === 'custom' ? equipLayout ?? LAYOUTS.homebrew : Object.hasOwn(LAYOUTS, mode) ? LAYOUTS[mode] : null
  if (!l) return null
  const more = effects.reduce((n, { effect }) => n + (Number(effect.add?.['slot.hand']) || 0), 0)
  return { hands: Math.min(MAX_HANDS, Math.max(0, l.hands + more)), side: l.side, slots: l.slots.map((s) => ({ ...s })) }
}
/** The slots that take this kind of thing. */
export const slotsFor = (limits: Limits, kind: SlotId) => limits.slots.filter((s) => (s.accepts as SlotId[]).includes(kind))
/** The slots this item can go in, or null for the hands. An item can name one of the Custom slots, whatever that takes. */
export function placesFor(reg: Registry, limits: Limits, e: InventoryEntry): SlotDef[] | null {
  const said = itemOf(reg, e)?.slot, own = said && !isSlot(said) ? limits.slots.find((s) => s.id === said) : undefined
  if (own) return [own]
  const kind = slotOfEntry(reg, e)
  return kind === 'hand' ? null : slotsFor(limits, kind)
}

export interface Gear {
  /** what each hand holds, by inventory uid; a Two-Handed weapon is in two of them */
  hands: (string | undefined)[]
  /** what's sheathed or stowed and goes back in each hand; the hand itself is free */
  sheathed: (string | undefined)[]
  /** Versatile weapons held in both hands: whenever the other one is empty, unless the player says one */
  both: Set<string>
  side: string[]
  /** by slot id */
  worn: Record<string, string[]>
  /** worn, but no slot takes it */
  loose: string[]
  /** out of your hands for now by what it does: an Animated Shield hovering */
  afloat: string[]
}
/** Where everything equipped is. */
export function gearOf(char: Pick<Character, 'inventory' | 'activeEffects'>, reg: Registry, limits: Limits): Gear {
  const hands: Gear['hands'] = Array.from({ length: limits.hands }, () => undefined), sheathed: Gear['sheathed'] = hands.map(() => undefined), side: string[] = [], worn: Gear['worn'] = {}, loose: string[] = [], unplaced: { e: InventoryEntry; takes: SlotDef[] }[] = []
  const held: { e: InventoryEntry; it: ItemDef }[] = [], out = outOfHand(char, reg), afloat: string[] = []
  for (const e of char.inventory) {
    const it = e.equipped && !e.in ? itemOf(reg, e) : undefined
    if (!it) continue
    const takes = placesFor(reg, limits, e)
    if (!takes && out.has(e.uid)) { afloat.push(e.uid); continue }
    if (!takes) { held.push({ e, it }); continue }
    const own = takes.find((s) => s.id === e.slot)
    if (own) (worn[own.id] ??= []).push(e.uid)
    else if (takes.length) unplaced.push({ e, takes })
    else loose.push(e.uid)
  }
  const roomIn = (s: SlotDef) => s.count === null || (worn[s.id]?.length ?? 0) < s.count
  for (const { e, takes } of unplaced) (worn[(takes.find(roomIn) ?? takes[0]).id] ??= []).push(e.uid)
  const free = (order = hands.map((_, i) => i)) => order.filter((i) => hands[i] === undefined)
  const put = (e: InventoryEntry, it: ItemDef, first: number) => {
    const need = needsTwoHands(it) ? 2 : 1, at = [first, ...free().filter((i) => i !== first)].slice(0, need)
    if (hands[first] !== undefined || at.length < need) return false
    for (const i of at) hands[i] = e.uid
    return true
  }
  const wants = ({ e }: { e: InventoryEntry }) => { const n = e.slot?.match(/^hand(\d+)$/)?.[1]; return n !== undefined && +n < hands.length ? +n : undefined }
  const away = held.filter((h) => h.e.sheathed && !isShield(h.it) && wants(h) !== undefined), kept = new Set(away.map(wants))
  const later = held.filter((h) => !away.includes(h)).filter((h) => { const i = wants(h); return i === undefined || !put(h.e, h.it, i) })
  // without a place of its own: the Shield first, as it counts for Armor Class, then what does something while it's held
  const rank = ({ it }: { it: ItemDef }) => (isShield(it) ? 0 : it.effects?.length ? 1 : 2)
  for (const { e, it } of [...later].sort((a, b) => rank(a) - rank(b))) {
    const at = e.slot === 'side' ? undefined : free((isShield(it) ? [1, ...hands.map((_, i) => i).filter((i) => i !== 1)].filter((i) => i < hands.length) : hands.map((_, i) => i)).sort((a, b) => +kept.has(a) - +kept.has(b)))[0]
    if (at === undefined || !put(e, it, at)) side.push(e.uid)
  }
  // something else in its hand makes it a side arm
  for (const h of away) { const i = wants(h)!; if (hands[i] === undefined && sheathed[i] === undefined) sheathed[i] = h.e.uid; else side.push(h.e.uid) }
  const both = new Set<string>()
  for (const { e, it } of held) if (it.versatile && !needsTwoHands(it) && !e.oneHand && hands.includes(e.uid) && free().length > both.size) both.add(e.uid)
  return { hands, sheathed, both, side: held.map((h) => h.e.uid).filter((u) => side.includes(u)), worn, loose, afloat }
}

/** Every entry says where it is, so what moves next doesn't shift the rest. */
function settle(char: Character, reg: Registry, limits: Limits): { char: Character; gear: Gear } {
  const gear = gearOf(char, reg, limits), at = new Map(Object.entries(gear.worn).flatMap(([id, all]) => all.map((u) => [u, id] as const)))
  return { gear, char: { ...char, inventory: char.inventory.map((e) => {
    const away = gear.sheathed.indexOf(e.uid), hand = away >= 0 ? away : gear.hands.indexOf(e.uid), slot = hand >= 0 ? `hand${hand}` : gear.side.includes(e.uid) ? 'side' : at.get(e.uid)
    if (e.slot === slot && !!e.sheathed === away >= 0) return e
    const { slot: _was, sheathed: _in, ...rest } = e
    void _was; void _in
    return { ...rest, ...(slot ? { slot } : {}), ...(away >= 0 ? { sheathed: true } : {}) }
  }) } }
}
const change = (char: Character, uid: string, patch: Partial<InventoryEntry>): Character => ({ ...char, inventory: char.inventory.map((e) => (e.uid === uid ? { ...e, ...patch } : e)) })
const entry = (char: Character, uid: string) => char.inventory.find((e) => e.uid === uid)

/** What the item itself has against being put on, or '': it's destroyed, or as many as can be are in use already. */
export function wearStop(char: Character, reg: Registry, uid: string, off: (string | undefined)[] = []): string {
  const e = entry(char, uid), it = e && itemOf(reg, e)
  if (!e || !it || e.equipped) return ''
  if (isBroken(it, e)) return "It's destroyed"
  const kind = (x: ItemDef) => x.familyId ?? x.id
  if (!it.most || char.inventory.filter((x) => { const o = x.uid !== uid && x.equipped && !x.in && !off.includes(x.uid) ? itemOf(reg, x) : undefined; return !!o && kind(o) === kind(it) }).length < it.most) return ''
  return `You can only have ${it.most} ${reg.items[kind(it)]?.name ?? it.name}s in use at once`
}
/** Take it off, or put it away for good. */
export const takeOff = (char: Character, reg: Registry, limits: Limits, uid: string): Character => change(settle(char, reg, limits).char, uid, { equipped: false, slot: undefined, sheathed: undefined })

/** Each Versatile weapon's grip, a side arm's as it will be once drawn. `can`: there's a hand for two. */
export function grips(char: Character, reg: Registry, limits: Limits): Map<string, { two: boolean; can: boolean }> {
  const out = new Map<string, { two: boolean; can: boolean }>(), { hands } = gearOf(char, reg, limits)
  for (const e of char.inventory) {
    const it = e.equipped && !e.in ? itemOf(reg, e) : undefined
    if (!it?.versatile || needsTwoHands(it)) continue
    const held = hands.includes(e.uid) ? char : hold(char, reg, limits, e.uid)
    const can = !!held && gearOf(change(held, e.uid, { oneHand: undefined }), reg, limits).both.has(e.uid)
    out.set(e.uid, { can, two: can && !e.oneHand })
  }
  return out
}

/** Keep it to hand without holding it. A Shield can't be: it's strapped on or it isn't. */
export function toSide(char: Character, reg: Registry, limits: Limits, uid: string): Character {
  const { char: c, gear } = settle(char, reg, limits), e = entry(c, uid)
  if (!e || e.in || isShield(itemOf(reg, e)) || gear.side.includes(uid) || (limits.side !== null && gear.side.length >= limits.side)) return char
  return change(c, uid, { equipped: true, slot: 'side', sheathed: undefined })
}

/** Sheathe or stow what's in a hand: the hand is free, and it's still where this goes. A Shield can't be. */
export function sheathe(char: Character, reg: Registry, limits: Limits, uid: string): Character {
  const { char: c, gear } = settle(char, reg, limits), e = entry(c, uid)
  return e && gear.hands.includes(uid) && !isShield(itemOf(reg, e)) ? change(c, uid, { sheathed: true }) : char
}

/** Hold it, in hand `at`, the hand it was sheathed from, or wherever it fits best. What was there becomes a side arm (a Shield comes off). Null when there aren't the hands for it. */
export function hold(char: Character, reg: Registry, limits: Limits, uid: string, to?: number): Character | null {
  const { char: c, gear } = settle(char, reg, limits), e = entry(c, uid), it = e && itemOf(reg, e)
  if (!it || e.in) return null
  const home = gear.sheathed.indexOf(uid), at = to ?? (home >= 0 && gear.hands[home] === undefined ? home : undefined), kept = (i: number) => gear.sheathed[i] !== undefined && gear.sheathed[i] !== uid
  const need = needsTwoHands(it) ? 2 : 1, shield = isShield(it), all = gear.hands.map((_, i) => i)
  if (need > all.length) return null
  const who = (i: number) => gear.hands[i], isFree = (i: number) => who(i) === undefined || who(i) === uid
  const shieldAt = (i: number) => { const x = who(i) && entry(c, who(i)!); return !!x && isShield(itemOf(reg, x)) }
  // a Shield takes the other Shield's place, or the off hand; a weapon leaves the Shield alone if it can
  const cost = (i: number) => (i === at ? -1 : shield && shieldAt(i) ? 0 : isFree(i) ? (kept(i) ? 1.5 : 1) : shieldAt(i) ? 3 : 2)
  const order = [...all].sort((a, b) => cost(a) - cost(b) || (shield ? Math.abs(a - 1) - Math.abs(b - 1) : a - b))
  const take = order.slice(0, need), out = new Set(all.filter((i) => take.includes(i)).map(who).filter((u): u is string => !!u && u !== uid))
  // and what's sheathed from a hand this goes in
  for (const i of take) if (kept(i)) out.add(gear.sheathed[i]!)
  if (shield) for (const i of all) if (shieldAt(i) && who(i) !== uid) out.add(who(i)!)
  let next = c, side = gear.side.filter((u) => u !== uid).length
  for (const u of out) {
    const keep = !isShield(itemOf(reg, entry(c, u)!)) && (limits.side === null || side < limits.side)
    if (keep) side++
    next = change(next, u, { sheathed: undefined, ...(keep ? { slot: 'side' } : { equipped: false, slot: undefined }) })
  }
  return change(next, uid, { sheathed: undefined, equipped: true, slot: `hand${at !== undefined && take.includes(at) ? at : Math.min(...take)}` })
}

/** Wear it, in slot `at` or the first with room. A slot for one thing swaps what's in it; `instead` picks what it replaces. Null when there's no room. */
export function wear(char: Character, reg: Registry, limits: Limits, uid: string, at?: string, instead?: string): Character | null {
  const { char: c, gear } = settle(char, reg, limits), e = entry(c, uid)
  if (!e || e.in) return null
  const takes = (placesFor(reg, limits, e) ?? []).filter((s) => at === undefined || s.id === at)
  const on = (s: SlotDef) => (gear.worn[s.id] ?? []).filter((u) => u !== uid)
  const room = (s: SlotDef) => s.count === null || on(s).filter((u) => u !== instead).length < s.count
  const to = takes.find(room) ?? takes.find((s) => s.count === 1)
  if (!to) return null
  const off = instead ? [instead] : room(to) ? [] : on(to)
  if (wearStop(c, reg, uid, off)) return null
  return change(off.reduce((x, u) => change(x, u, { equipped: false, slot: undefined }), c), uid, { equipped: true, slot: to.id })
}

/** The Equip button. Something held goes in a free hand, or is a side arm when there isn't one. Says why when it can't. */
export function toggle(char: Character, reg: Registry, limits: Limits, uid: string): { char: Character; why?: string } {
  const e = entry(char, uid), it = e && itemOf(reg, e)
  if (!e || !it) return { char }
  if (e.equipped) return { char: takeOff(char, reg, limits, uid) }
  if (e.in) return { char, why: 'Take it out of the container to equip it' }
  const stop = wearStop(char, reg, uid)
  const places = placesFor(reg, limits, e)
  if (places) {
    const next = wear(char, reg, limits, uid)
    if (next) return { char: next }
    if (stop) return { char, why: stop }
    const full = places.filter((s) => s.count)
    return { char, why: full.length ? `Nothing more fits (${full.map((s) => `${s.name}: ${s.count}`).join(', ')}). Take something off first` : `No slot takes this (${SLOT_NAMES[slotOfEntry(reg, e)].toLowerCase()})` }
  }
  if (stop) return { char, why: stop }
  const gear = gearOf(char, reg, limits), room = gear.hands.filter((h) => h === undefined).length >= (needsTwoHands(it) ? 2 : 1)
  if (!room && !isShield(it)) {
    const next = toSide(char, reg, limits, uid)
    if (next !== char) return { char: next }
    return { char, why: 'Your hands are full, and there is no room for another side arm' }
  }
  const next = hold(char, reg, limits, uid)
  return next ? { char: next } : { char, why: 'You have no hand for it' }
}

/** What went in or out of the hands: how many things to draw or stow, and whether a Shield goes on or off. */
export function handling(before: Character, after: Character, reg: Registry, limits: Limits): { items: number; shields: number } {
  const a = new Set(gearOf(before, reg, limits).hands), b = new Set(gearOf(after, reg, limits).hands)
  const moved = [...new Set([...a, ...b])].filter((u): u is string => !!u && a.has(u) !== b.has(u))
  const shields = moved.filter((u) => { const e = entry(after, u) ?? entry(before, u); return !!e && isShield(itemOf(reg, e)) }).length
  return { items: moved.length - shields, shields }
}

/**
 * What it takes, in turn-based mode: one weapon goes in or out of your hands with each attack of the Attack action,
 * before or after it, one more with the turn's free object interaction, and each after that takes the Utilize action,
 * as a Shield always does (PHB "Time-Limited Object Interactions", "Attack", and the Armor table). `attack`: it's part
 * of an attack being made now. Before one, a second weapon counts as the next attack's, not as a Utilize action.
 * In turnUsed, `attackSwap` is 1 when an attack made has that to spare and -1 when the next one's is spoken for, and
 * `objectSwap` says the object interaction went on a weapon, so an attack can take it over.
 * With the `freeDrawing` rule only a Shield takes anything.
 */
export function payFor(char: Character, comp: Computed, work: { items: number; shields: number }, attack = false): { char: Character; ok: boolean; note: string } {
  let c = char, items = comp.gear?.freeDrawing ? 0 : work.items
  if (!char.turnBased || !(items + work.shields)) return { char, ok: true, note: '' }
  const used: string[] = [], mark = (k: string, v: number) => { c = { ...c, turnUsed: { ...c.turnUsed, [k]: v } } }, swap = () => c.turnUsed?.attackSwap ?? 0
  const spare = () => { if (items && swap() > 0) { items--; mark('attackSwap', 0); used.push('part of your last attack') } }
  if (attack) {
    if (swap() < 0) mark('attackSwap', 0)
    else if (items) { items--; used.push('part of the attack'); spare() }
    else mark('attackSwap', 1)
  } else spare()
  if (items && !c.turnUsed?.object) { items--; mark('object', 1); if (!attack) mark('objectSwap', 1); used.push('your free object interaction') }
  const midAction = (c.turnUsed?.attacksLeft ?? 0) > 0
  if (items && !attack && swap() === 0 && (midAction || slotLeft(c, comp, 'action'))) { items--; mark('attackSwap', -1); used.push('part of your next attack') }
  for (let n = items + work.shields; n > 0; n--) {
    if (attack) return { char, ok: false, note: 'It takes the Utilize action, on top of the attack' }
    const next = spendSlot(c, comp, 'action')
    // the attack that's spoken for needs an action too
    if (next === c || (swap() < 0 && !midAction && !slotLeft(next, comp, 'action'))) return { char, ok: false, note: `It takes the Utilize action, and you have no action left ${next === c ? 'this turn' : 'for it before your attack'}` }
    c = next; used.push('the Utilize action')
  }
  return { char: c, ok: true, note: `Used ${used.join(' and ')}` }
}
/** An attack made without drawing or stowing anything covers what was drawn or stowed before it, or leaves that for afterwards. */
export function attacked(char: Character): Character {
  if (!char.turnBased) return char
  const used = char.turnUsed ?? {}
  if ((used.attackSwap ?? 0) < 0) return { ...char, turnUsed: { ...used, attackSwap: 0 } }
  return { ...char, turnUsed: used.object && used.objectSwap ? { ...used, object: 0, objectSwap: 0 } : { ...used, attackSwap: 1 } }
}

/**
 * Why a spell's components can't be done with what's in your hands, or ''. A Somatic component needs a hand free, and
 * so does a Material one unless you hold a Spellcasting Focus; the focus hand can do both. A feature with
 * `somaticHandsFull` (War Caster) does Somatic ones with weapons or a Shield in hand. A Two-Handed weapon only takes
 * its second hand for attacks. For spells, once a class has them.
 */
export function handsStopSpell(char: Character, reg: Registry, gear: Gear, spell: { somatic?: boolean; material?: boolean; /** it's done with a focus that's worn */ worn?: boolean; /** which foci work for it */ focus?: (it: ItemDef) => boolean }, somaticHandsFull = false): string {
  const held = [...new Set(gear.hands.filter((u): u is string => !!u))].map((u) => itemOf(reg, entry(char, u)!))
  const free = gear.hands.length - held.length > 0, focus = held.some((it) => !!it && (spell.focus ? spell.focus(it) : !!it.tags?.includes('focus')))
  if (spell.material && !free && !focus && !spell.worn) return 'No free hand (Material)'
  if (!spell.somatic || free || (spell.material && focus)) return ''
  if (somaticHandsFull && gear.hands.length && held.some((it) => isShield(it) || it?.type === 'weapon' || it?.type === 'magic weapon')) return ''
  return 'No free hand (Somatic)'
}
