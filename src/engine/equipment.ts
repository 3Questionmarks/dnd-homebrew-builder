import type { Computed } from './compute'
import { itemOf, requiresAttunement } from './compute'
import { slotLeft, spendSlot } from './actions'
import type { Character, Effect, InventoryEntry, ItemDef, Registry } from './types'

// Where equipped things are: worn in a slot, held in a hand, or kept to hand as a side arm. An inventory entry says
// which with `slot` ("hand0", "hand1"… or "side"). Entries from before there were slots don't, and get the first
// place that fits, so nothing anyone had equipped is taken off. All of it is behind the `equipSlots` rule.

export type SlotId = 'head' | 'eyes' | 'neck' | 'cloak' | 'armor' | 'robe' | 'bracers' | 'gloves' | 'belt' | 'ring' | 'feet' | 'other' | 'hand'
/** `book`: how many D&D 2024 lets you wear (PHB "Multiple Items of the Same Kind"); null = it gives no number. `option`: the custom number. */
export const WORN: { id: Exclude<SlotId, 'hand'>; name: string; one: string; book: number | null; option?: string }[] = [
  { id: 'head', name: 'Headwear', one: 'item of headwear', book: 1, option: 'slotHead' },
  { id: 'eyes', name: 'Eyes', one: 'item over your eyes', book: null, option: 'slotEyes' },
  { id: 'neck', name: 'Amulet', one: 'amulet', book: null, option: 'slotNeck' },
  { id: 'cloak', name: 'Cloak', one: 'cloak', book: 1, option: 'slotCloak' },
  { id: 'armor', name: 'Armor', one: 'suit of armor', book: 1 },
  { id: 'robe', name: 'Robe', one: 'robe', book: null, option: 'slotRobe' },
  { id: 'bracers', name: 'Bracers', one: 'pair of bracers', book: 1, option: 'slotBracers' },
  { id: 'gloves', name: 'Gloves', one: 'pair of gloves', book: 1, option: 'slotGloves' },
  { id: 'belt', name: 'Belt', one: 'belt', book: null, option: 'slotBelt' },
  { id: 'ring', name: 'Ring', one: 'ring', book: null, option: 'slotRing' },
  { id: 'feet', name: 'Footwear', one: 'pair of footwear', book: 1, option: 'slotFeet' },
  { id: 'other', name: 'Other', one: 'other item', book: null },
]
export const SLOT_NAMES: Record<SlotId, string> = { ...Object.fromEntries(WORN.map((s) => [s.id, s.name])), hand: 'Hand' } as Record<SlotId, string>
const isSlot = (s: unknown): s is SlotId => typeof s === 'string' && s in SLOT_NAMES
export const handName = (i: number) => (i === 0 ? 'Main hand' : i === 1 ? 'Off hand' : `Hand ${i + 1}`)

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
  ['robe', /\b(robes?|clothes|vestments?)\b/i],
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
  if (it.tags?.includes('focus')) return 'hand'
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

/** How many go in each slot; null = as many as you like. */
export interface Limits { hands: number; side: number | null; worn: Record<string, number | null> }
/** The limits the rules give, or null with the rule off. A feature's `add: { slot.ring: 1 }` comes on top (compute); its `slot.hand` has to be a plain number. */
export function limitsOf(options: Record<string, unknown>, effects: { effect: Effect }[] = []): Limits | null {
  const mode = options.equipSlots
  if (mode !== 'rules' && mode !== 'custom') return null
  const own = (id?: string) => { const v = id && options[id]; return typeof v === 'number' ? Math.max(0, Math.floor(v)) : null }
  const more = effects.reduce((n, { effect }) => n + (Number(effect.add?.['slot.hand']) || 0), 0)
  return {
    hands: Math.min(12, Math.max(0, (mode === 'custom' ? own('slotHands') ?? 2 : 2) + more)),
    side: mode === 'custom' ? own('slotSide') : null,
    worn: Object.fromEntries(WORN.map((s) => [s.id, mode === 'custom' && s.option ? own(s.option) : s.book])),
  }
}

export interface Gear {
  /** what each hand holds, by inventory uid; a Two-Handed weapon is in two of them */
  hands: (string | undefined)[]
  /** Versatile weapons held in both hands */
  both: Set<string>
  side: string[]
  worn: Record<string, string[]>
}
/** Where everything equipped is. */
export function gearOf(char: Pick<Character, 'inventory' | 'twoHanded'>, reg: Registry, limits: Limits): Gear {
  const hands: Gear['hands'] = Array.from({ length: limits.hands }, () => undefined), side: string[] = [], worn: Gear['worn'] = {}
  const held: { e: InventoryEntry; it: ItemDef }[] = []
  for (const e of char.inventory) {
    const it = e.equipped && !e.in ? itemOf(reg, e) : undefined
    if (!it) continue
    const slot = slotOfEntry(reg, e)
    if (slot === 'hand') held.push({ e, it })
    else (worn[slot] ??= []).push(e.uid)
  }
  const free = (order = hands.map((_, i) => i)) => order.filter((i) => hands[i] === undefined)
  const put = (e: InventoryEntry, it: ItemDef, first: number) => {
    const need = needsTwoHands(it) ? 2 : 1, at = [first, ...free().filter((i) => i !== first)].slice(0, need)
    if (hands[first] !== undefined || at.length < need) return false
    for (const i of at) hands[i] = e.uid
    return true
  }
  const wants = ({ e }: { e: InventoryEntry }) => { const n = e.slot?.match(/^hand(\d+)$/)?.[1]; return n !== undefined && +n < hands.length ? +n : undefined }
  const later = held.filter((h) => { const i = wants(h); return i === undefined || !put(h.e, h.it, i) })
  // without a place of its own: the Shield first, as it counts for Armor Class, then what does something while it's held
  const rank = ({ it }: { it: ItemDef }) => (isShield(it) ? 0 : it.effects?.length ? 1 : 2)
  for (const { e, it } of [...later].sort((a, b) => rank(a) - rank(b))) {
    const at = e.slot === 'side' ? undefined : free(isShield(it) ? [1, ...hands.map((_, i) => i).filter((i) => i !== 1)].filter((i) => i < hands.length) : undefined)[0]
    if (at === undefined || !put(e, it, at)) side.push(e.uid)
  }
  const both = new Set<string>()
  for (const { e, it } of held) if (it.versatile && !needsTwoHands(it) && char.twoHanded?.includes(e.uid) && hands.includes(e.uid) && free().length > both.size) both.add(e.uid)
  return { hands, both, side: held.map((h) => h.e.uid).filter((u) => side.includes(u)), worn }
}

/** Every entry says where it is, so what moves next doesn't shift the rest. */
function settle(char: Character, reg: Registry, limits: Limits): { char: Character; gear: Gear } {
  const gear = gearOf(char, reg, limits)
  return { gear, char: { ...char, inventory: char.inventory.map((e) => {
    const at = gear.hands.indexOf(e.uid), slot = at >= 0 ? `hand${at}` : gear.side.includes(e.uid) ? 'side' : undefined
    if (e.slot === slot) return e
    const { slot: _was, ...rest } = e
    void _was
    return slot ? { ...rest, slot } : rest
  }) } }
}
const change = (char: Character, uid: string, patch: Partial<InventoryEntry>): Character => ({ ...char, inventory: char.inventory.map((e) => (e.uid === uid ? { ...e, ...patch } : e)) })
const entry = (char: Character, uid: string) => char.inventory.find((e) => e.uid === uid)

/** Take it off, or put it away for good. */
export const takeOff = (char: Character, reg: Registry, limits: Limits, uid: string): Character => change(settle(char, reg, limits).char, uid, { equipped: false, slot: undefined })

/** Keep it to hand without holding it. A Shield can't be: it's strapped on or it isn't. */
export function toSide(char: Character, reg: Registry, limits: Limits, uid: string): Character {
  const { char: c, gear } = settle(char, reg, limits), e = entry(c, uid)
  if (!e || e.in || isShield(itemOf(reg, e)) || gear.side.includes(uid) || (limits.side !== null && gear.side.length >= limits.side)) return char
  return change(c, uid, { equipped: true, slot: 'side' })
}

/** Hold it, in hand `at` or wherever it fits best. What was there becomes a side arm (a Shield comes off). Null when there aren't the hands for it. */
export function hold(char: Character, reg: Registry, limits: Limits, uid: string, at?: number): Character | null {
  const { char: c, gear } = settle(char, reg, limits), e = entry(c, uid), it = e && itemOf(reg, e)
  if (!it || e.in) return null
  const need = needsTwoHands(it) ? 2 : 1, shield = isShield(it), all = gear.hands.map((_, i) => i)
  if (need > all.length) return null
  const who = (i: number) => gear.hands[i], isFree = (i: number) => who(i) === undefined || who(i) === uid
  const shieldAt = (i: number) => { const x = who(i) && entry(c, who(i)!); return !!x && isShield(itemOf(reg, x)) }
  // a Shield takes the other Shield's place, or the off hand; a weapon leaves the Shield alone if it can
  const cost = (i: number) => (i === at ? -1 : shield && shieldAt(i) ? 0 : isFree(i) ? 1 : shieldAt(i) ? 3 : 2)
  const order = [...all].sort((a, b) => cost(a) - cost(b) || (shield ? Math.abs(a - 1) - Math.abs(b - 1) : a - b))
  const take = order.slice(0, need), out = new Set(all.filter((i) => take.includes(i)).map(who).filter((u): u is string => !!u && u !== uid))
  if (shield) for (const i of all) if (shieldAt(i) && who(i) !== uid) out.add(who(i)!)
  let next = c, side = gear.side.filter((u) => u !== uid).length
  for (const u of out) {
    const keep = !isShield(itemOf(reg, entry(c, u)!)) && (limits.side === null || side < limits.side)
    if (keep) side++
    next = change(next, u, keep ? { slot: 'side' } : { equipped: false, slot: undefined })
  }
  return change(next, uid, { equipped: true, slot: `hand${at !== undefined && take.includes(at) ? at : Math.min(...take)}` })
}

/** Wear it. With one of its kind allowed it replaces what's worn; `instead` picks which one it replaces. Null when there's no room. */
export function wear(char: Character, reg: Registry, limits: Limits, uid: string, instead?: string): Character | null {
  const { char: c, gear } = settle(char, reg, limits), e = entry(c, uid)
  if (!e || e.in) return null
  const slot = slotOfEntry(reg, e), max = limits.worn[slot] ?? null, on = (gear.worn[slot] ?? []).filter((u) => u !== uid)
  const off = instead ? [instead] : max === 1 ? on : []
  if (max !== null && on.filter((u) => !off.includes(u)).length >= max) return null
  return change(off.reduce((x, u) => change(x, u, { equipped: false, slot: undefined }), c), uid, { equipped: true, slot: undefined })
}

/** The Equip button. Something held goes in a free hand, or is a side arm when there isn't one. Says why when it can't. */
export function toggle(char: Character, reg: Registry, limits: Limits, uid: string): { char: Character; why?: string } {
  const e = entry(char, uid), it = e && itemOf(reg, e)
  if (!e || !it) return { char }
  if (e.equipped) return { char: takeOff(char, reg, limits, uid) }
  if (e.in) return { char, why: 'Take it out of the container to equip it' }
  const slot = slotOfEntry(reg, e)
  if (slot !== 'hand') {
    const next = wear(char, reg, limits, uid)
    if (next) return { char: next }
    const max = limits.worn[slot] ?? 0, one = WORN.find((s) => s.id === slot)!.one
    return { char, why: max === 0 ? `The rules don't allow any ${SLOT_NAMES[slot].toLowerCase()} slot` : `You can wear ${max} (${one}). Take one off first` }
  }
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
 * What it takes, in turn-based mode: one weapon goes in or out of your hands with each attack of the Attack action, one
 * more with the turn's free object interaction, and each after that takes the Utilize action, as a Shield always does
 * (PHB "Interacting with Things", "Attack", and the Armor table). `attack`: it's part of an attack being made now.
 */
export function payFor(char: Character, comp: Computed, work: { items: number; shields: number }, attack = false): { char: Character; ok: boolean; note: string } {
  if (!char.turnBased || !(work.items + work.shields)) return { char, ok: true, note: '' }
  let c = char, items = work.items
  const used: string[] = [], mark = (k: string, v: number) => { c = { ...c, turnUsed: { ...c.turnUsed, [k]: v } } }
  if (items && attack) { items--; used.push('part of the attack') }
  else if (attack) mark('attackSwap', 1)
  else if (items && c.turnUsed?.attackSwap) { items--; mark('attackSwap', 0); used.push('part of your attack') }
  if (items && !c.turnUsed?.object) { items--; mark('object', 1); used.push('your free object interaction') }
  for (let n = items + work.shields; n > 0; n--) {
    if (attack || !slotLeft(c, comp, 'action')) return { char, ok: false, note: attack ? 'It takes the Utilize action, on top of the attack' : 'It takes the Utilize action, and you have no action left this turn' }
    c = spendSlot(c, comp, 'action'); used.push('the Utilize action')
  }
  return { char: c, ok: true, note: `Used ${used.join(' and ')}` }
}
/** An attack made without drawing or stowing anything leaves that for afterwards. */
export const attacked = (char: Character): Character => (char.turnBased ? { ...char, turnUsed: { ...char.turnUsed, attackSwap: 1 } } : char)

/**
 * Why a spell's components can't be done with what's in your hands, or ''. A Somatic component needs a hand free, and
 * so does a Material one unless you hold a Spellcasting Focus; the focus hand can do both. A feature with
 * `somaticHandsFull` (War Caster) does Somatic ones with weapons or a Shield in hand. A Two-Handed weapon only takes
 * its second hand for attacks. For spells, once a class has them.
 */
export function handsStopSpell(char: Character, reg: Registry, gear: Gear, spell: { somatic?: boolean; material?: boolean }, somaticHandsFull = false): string {
  const held = [...new Set(gear.hands.filter((u): u is string => !!u))].map((u) => itemOf(reg, entry(char, u)!))
  const free = gear.hands.length - held.length > 0, focus = held.some((it) => it?.tags?.includes('focus'))
  if (spell.material && !free && !focus) return 'No free hand for its Material components'
  if (!spell.somatic || free || (spell.material && focus)) return ''
  if (somaticHandsFull && gear.hands.length && held.some((it) => isShield(it) || it?.type === 'weapon' || it?.type === 'magic weapon')) return ''
  return 'No free hand for its Somatic components'
}

/** Everything the character is attuned to, in inventory order. */
export const attunedTo = (char: Character, reg: Registry) => char.inventory.filter((e) => e.attuned && requiresAttunement(itemOf(reg, e)))
/** Attuned to this item, in place of `instead` where given. Null when every attunement slot is in use. */
export function attune(char: Character, reg: Registry, slots: number, uid: string, instead?: string): Character | null {
  const others = attunedTo(char, reg).filter((e) => e.uid !== uid && e.uid !== instead).length
  if (others >= slots) return null
  return { ...char, inventory: char.inventory.map((e) => (e.uid === uid ? { ...e, attuned: true } : e.uid === instead ? { ...e, attuned: undefined } : e)) }
}
export const endAttunement = (char: Character, uid: string): Character => ({ ...char, inventory: char.inventory.map((e) => (e.uid === uid ? { ...e, attuned: undefined } : e)) })
