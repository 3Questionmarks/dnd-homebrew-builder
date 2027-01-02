// The Material components of spells: a Component Pouch or a Spellcasting Focus for ordinary ones, the thing itself for
// those with a price.
import { atHand } from './ammo'
import { classesOf } from './classes'
import { costCp } from './coins'
import { itemOf, requiresAttunement } from './compute'
import { isShield } from './equipment'
import { useUp } from './powers'
import type { Computed } from './compute'
import type { Character, InventoryEntry, ItemDef, Registry, SpellDef } from './types'

/** One component with a price: "a diamond worth 300+ GP, which the spell consumes". */
export interface Costly { what: string; gp: number; used: boolean; /** the item it has to be, by id */ item?: string }
export interface Fits { e: InventoryEntry; it: ItemDef; /** how many of them it takes */ n: number }

/** What of a spell's components has a price: as `costs` says, or else read from its words. */
export function costlyOf(material: string | undefined, costs?: SpellDef['costs']): Costly[] {
  if (costs?.length) return costs.filter((x) => (x.gp ?? 0) > 0).map((x) => ({ what: x.what || (x.item ?? '').replace(/_/g, ' '), gp: x.gp!, used: !!x.used, ...(x.item ? { item: x.item } : {}) }))
  const text = (material ?? '').replace(/\u00a0/g, ' '), out: Costly[] = [], re = /worth ([\d,]+)\+? GP( each)?/g, found = [...text.matchAll(re)]
  let from = 0
  found.forEach((m, i) => {
    const what = text.slice(from, m.index).replace(/^.*which the spell consumes/, '').replace(/^[\s,]*(and )?/, '').trim(), rest = text.slice(m.index! + m[0].length, found[i + 1]?.index)
    out.push({ what, gp: +m[1].replace(/,/g, ''), used: /consumes/.test(rest) || /all of which the spell consumes/.test(text) })
    from = m.index! + m[0].length
  })
  const onyx = text.match(/([\d,]+)\+ GP ((?:\w+ )*\w+)/)
  return found.length || !onyx ? out : [{ what: onyx[2].replace(/ for each.*/, ''), gp: +onyx[1].replace(/,/g, ''), used: false }]
}

const PLAIN = new Set(['with', 'worth', 'dust', 'powder', 'powdered', 'pinch', 'rare', 'such', 'from', 'made', 'pair', 'image', 'object', 'four', 'least', 'pieces', 'yourself', 'specially', 'marked', 'other', 'materials', 'feet', 'constructed', 'tiny', 'miniature', 'black', 'metal', 'silver', 'encrusted', 'focus', 'large', 'enough', 'hold', 'creature', 'being', 'target', 'engraved', 'that', 'each', 'spell', 'targets', 'crushed', 'burning', 'tools'])
const wordsOf = (s: string) => (s.toLowerCase().match(/[a-z]{3,}/g) ?? []).map((w) => w.replace(/s$/, '')).filter((w) => !PLAIN.has(w) && !PLAIN.has(`${w}s`))
const isItem = (id: string, it: ItemDef) => it.id === id || it.base === id || it.variantId === id
const isThing = (what: string, it: ItemDef) => { const want = wordsOf(what), has = wordsOf(it.name); return has.some((w) => want.includes(w)) || (want.some((w) => w === 'gem' || w === 'jewel') && !!it.tags?.includes('gem')) }
/** Sold by amount, so several cheaper ones make up its price. */
const loose = (what: string) => /dust|powder|incense|ink|oil|salt|diamonds\b/.test(what)

const near = (c: Character, reg: Registry) => c.inventory.flatMap((e) => { const it = itemOf(reg, e); return it && e.qty > 0 && !e.unid && atHand(c, reg, { it, e }) ? [{ e, it }] : [] })
/** What at hand will do for a component with a price, cheapest first. */
export function fitsFor(c: Character, reg: Registry, x: Costly): Fits[] {
  return near(c, reg).flatMap(({ e, it }) => {
    const each = (costCp(it.cost) ?? (it.value ?? 0) * 100) / (it.bundle || 1), n = loose(x.what) && each > 0 ? Math.max(1, Math.ceil((x.gp * 100) / each)) : 1
    return (x.item ? isItem(x.item, it) : isThing(x.what, it)) && each * n >= x.gp * 100 && n <= e.qty ? [{ e, it, n, all: each * n }] : []
  }).sort((a, b) => a.all - b.all).map(({ e, it, n }) => ({ e, it, n }))
}
/** Take what a spell uses up out of the inventory. */
export function takeComponent(c: Character, f: { uid: string; n: number }): Character {
  let next = c
  for (let i = 0; i < f.n; i++) next = useUp(next, f.uid)
  return next
}

/** The kinds of Spellcasting Focus a class's spells can use: its own, and what the character's subclass of it adds. */
export function focusKinds(char: Character, reg: Registry, cls: string | undefined): string[] {
  if (!cls) return []
  const sub = classesOf(char).find((c) => c.id === cls)?.subclassId
  return [...new Set([...(reg.rules.focuses ?? []).filter((f) => f.classes?.includes(cls)).map((f) => f.id), ...(reg.classes[cls]?.spellFocus ?? []), ...((sub && reg.subclasses[sub]?.spellFocus) || [])])]
}
/** What it counts as: what it says itself, or else by its type (a wand is an Arcane Focus). */
export const focusOf = (it: ItemDef, reg: Registry): string[] | true =>
  it.focus ?? (it.tags?.includes('focus') ? true : (reg.rules.focuses ?? []).filter((f) => f.types?.includes(it.type ?? '')).map((f) => f.id))
/** Whether it's a Spellcasting Focus for this class's spells: `kinds` are what those can use. */
export function focusFor(it: ItemDef, cls: string | undefined, kinds: string[], reg: Registry): boolean {
  const is = focusOf(it, reg)
  return is === true || (!!cls && is.some((x) => x === cls || kinds.includes(x)))
}
export const classNamed = (reg: Registry, id: string) => reg.classes[id]?.name ?? id.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase())
export const kindNamed = (reg: Registry, id: string) => reg.rules.focuses?.find((f) => f.id === id)?.name
/** What an item counts as, in words: "Arcane Focus", "Focus for Warlock spells". */
export const focusNames = (it: ItemDef, reg: Registry): string[] => ((is) => is === true ? ['Focus for any spell'] : is.map((x) => kindNamed(reg, x) ?? `Focus for ${classNamed(reg, x)} spells`))(focusOf(it, reg))
/** Every class whose spells a focus could be for. */
export const focusClasses = (reg: Registry): string[] => [...new Set([...reg.rules.abilities.flatMap((a) => a.casters ?? []), ...(reg.rules.focuses ?? []).flatMap((f) => f.classes ?? []), ...Object.values(reg.classes).filter((c) => c.spellcasting).map((c) => c.id)])].sort()

/** Whether there's anything for its ordinary Material components: `focus` is one that's worn, `held` one in hand. */
export function materialsFor(c: Character, comp: Computed, reg: Registry, def: Pick<SpellDef, 'material' | 'costs'>, cls: string | undefined): { ok: boolean; worn: boolean } {
  const gear = comp.gear, kinds = focusKinds(c, reg, cls), on = c.inventory.flatMap((e) => { const it = e.equipped && !e.in ? itemOf(reg, e) : undefined; return it && focusFor(it, cls, kinds, reg) && (!comp.attunement || !requiresAttunement(it) || e.attuned) ? [{ e, it }] : [] })
  const inHand = (uid: string) => !gear || gear.hands.includes(uid), shield = !!gear?.hands.some((u) => { const e = c.inventory.find((x) => x.uid === u), it = e && itemOf(reg, e); return !!it && isShield(it) })
  const worn = !!gear && on.some(({ e, it }) => !inHand(e.uid) && !gear.side.includes(e.uid) && !gear.sheathed.includes(e.uid) && (it.variantId !== 'holy_symbol_emblem' || shield || !gear.hands.length))
  const held = on.some(({ e }) => inHand(e.uid))
  const has = near(c, reg).some(({ e, it }) => e.itemId === 'component_pouch' || it.base === 'component_pouch' || (!!def.material && !costlyOf(def.material, def.costs).length && (def.costs?.some((x) => x.item) ? def.costs.some((x) => !!x.item && isItem(x.item, it)) : isThing(def.material, it))))
  return { ok: held || worn || has, worn }
}
