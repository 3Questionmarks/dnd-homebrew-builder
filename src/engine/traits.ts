// Beneficial and detrimental properties that artifacts have besides their own, rolled or chosen from the rules' tables
// (`itemProperties`) or written by hand. They're kept with the item (`traits`), and work while its owner is attuned to it.
import type { Effect, InventoryEntry, ItemDef, ItemPower, ItemProperty, ItemTrait, PropertyKind, Registry } from './types'

export const PROPERTY_KINDS: [PropertyKind, string][] = [['minorGood', 'Minor beneficial'], ['majorGood', 'Major beneficial'], ['minorBad', 'Minor detrimental'], ['majorBad', 'Major detrimental']]
export const RUNES: [PropertyKind, string][] = [['rune', 'Runes']]
/** One written by hand. */
export const OWN = 'own'
export const propertyOf = (reg: Registry, id: string): ItemProperty | undefined => reg.rules.itemProperties?.find((p) => p.id === id)
export const kindOfTrait = (reg: Registry, t: ItemTrait): PropertyKind => propertyOf(reg, t.id)?.kind ?? t.kind ?? 'minorGood'
export const traitsOf = (reg: Registry, e: InventoryEntry): { t: ItemTrait; p?: ItemProperty }[] => (e.unid || e.project ? [] : (e.traits ?? []).map((t) => ({ t, p: propertyOf(reg, t.id) })))

/** Put what was picked in every {pick}. */
export function fillPick<T>(v: T, pick: string, name = pick): T {
  const fill = (x: unknown): unknown => (typeof x === 'string' ? x.replaceAll('{pick}', pick).replaceAll('{pickName}', name)
    : Array.isArray(x) ? x.map(fill)
    : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, y]) => [fill(k), fill(y)])) : x)
  return fill(v) as T
}
/** The weapon with a rune's bonus: up to +3 in all, and dice of the same damage together. */
function improved(it: ItemDef, p: NonNullable<ItemProperty['item']>): ItemDef {
  const extraDamage = [...(it.extraDamage ?? [])]
  for (const x of p.extraDamage ?? []) {
    const i = extraDamage.findIndex((y) => y.type === x.type && y.dice.split('d')[1] === x.dice.split('d')[1])
    if (i < 0) extraDamage.push(x)
    else extraDamage[i] = { ...extraDamage[i], dice: `${parseInt(extraDamage[i].dice) + parseInt(x.dice)}d${x.dice.split('d')[1]}` }
  }
  return { ...it, ...(p.bonus ? { bonus: Math.min(3, (it.bonus ?? 0) + p.bonus) } : {}), ...(extraDamage.length ? { extraDamage } : {}), ...(p.crit ? { crit: p.crit } : {}),
    ...(p.range && !it.range ? { range: p.range } : {}), ...(p.properties ? { properties: [...(it.properties ?? []), ...p.properties] } : {}) }
}
/** The item with what its properties do. One that still needs something chosen does nothing. */
export function withTraits(reg: Registry, it: ItemDef, traits: ItemTrait[]): ItemDef {
  const effects: Effect[] = [], powers: ItemPower[] = []
  let own = it
  for (const t of traits) {
    const p = propertyOf(reg, t.id), pick = t.pick?.trim()
    if (!p || (p.pick && !pick)) continue
    // being attuned is enough, wherever the item is kept
    for (const e of p.effects ?? []) effects.push({ ...(pick ? fillPick(e, pick) : e), carried: true })
    if (p.item) own = improved(own, p.item)
    for (const w of p.powers ?? []) powers.push({ ...w, text: w.text ?? p.text })
    if (p.cast) powers.push({ name: `Cast ${pick}`, id: `trait_${p.id}`, action: 'action', carried: true, text: p.text, ...(p.cast === 'daily' ? { uses: 1, again: 6 } : {}) })
  }
  return effects.length || powers.length || own !== it ? { ...own, effects: [...(it.effects ?? []), ...effects], powers: [...(it.powers ?? []), ...powers] } : it
}
/** Nothing about it works before its quest is done. */
export const onQuest = (reg: Registry, e: InventoryEntry) => !!e.traits && traitsOf(reg, e).some(({ t, p }) => p?.quest && !t.done)
export const isAlone = (reg: Registry, e: InventoryEntry) => !!e.traits && traitsOf(reg, e).some(({ p }) => p?.alone)

/** How many of a kind the item should have and hasn't yet. */
export const missing = (reg: Registry, it: ItemDef, traits: ItemTrait[], kind: PropertyKind) => Math.max(0, (Number(it.randomProperties?.[kind]) || 0) - traits.filter((t) => kindOfTrait(reg, t) === kind).length)
/** It has this one as often as it can. */
export const full = (p: ItemProperty, traits: ItemTrait[]) => traits.filter((t) => t.id === p.id).length >= (p.most ?? 1)
/** Roll one it doesn't have yet. `d100`: rolls the die. */
export function rollTrait(reg: Registry, traits: ItemTrait[], kind: PropertyKind, d100: () => number): ItemTrait | undefined {
  const left = (reg.rules.itemProperties ?? []).filter((p) => p.kind === kind && !full(p, traits))
  if (!left.length) return undefined
  for (let i = 0; i < 1000; i++) { const n = d100(), p = left.find((x) => n >= x.from && n <= x.to); if (p) return { id: p.id } }
  return { id: left[0].id }
}
