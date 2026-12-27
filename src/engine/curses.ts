// Cursed items. Attuning to one (or putting it on, for one that curses its wearer) puts its curse on the character, as an
// active effect with the id "curse:<item or version>". It stays there without the item. Taking the effect off is what
// Remove Curse does: the curse is lifted, and so is the attunement. "curse:<item>/<name>" is what a failed save against
// it brings on (going berserk).
import { itemOf } from './compute'
import { resolveItem } from './items'
import { settingsOf } from './settings'
import { nowOf } from './clock'
import type { Character, CurseHurt, EffectDef, InventoryEntry, ItemCurse, ItemDef, Registry } from './types'

const CURSE = 'curse:'
const idOf = (it: ItemDef) => `${CURSE}${it.variantId ?? it.familyId ?? it.id}`
const split = (id: string) => { const [item, state] = id.slice(CURSE.length).split('/'); return { item, state } }
/** The part of the description about the curse, up to the next heading. */
function curseText(it: ItemDef): string {
  const paras = (it.description ?? '').split('\n\n'), at = paras.findIndex((p) => p.startsWith('**Curse.**'))
  if (at < 0) return ''
  const rest = paras.slice(at + 1), end = rest.findIndex((p) => /^\*\*[^*]+[.:]\*\*/.test(p))
  return [paras[at].replace(/^\*\*Curse\.\*\* ?/, ''), ...(end < 0 ? rest : rest.slice(0, end))].join('\n\n')
}
/** What a curse does while it's on someone. */
export function curseEffect(reg: Registry, id: string): EffectDef | undefined {
  if (!id.startsWith(CURSE)) return undefined
  const { item, state } = split(id), it = resolveItem(reg, item), curse = it?.curse
  if (!it || !curse) return undefined
  const brought = [curse.hurt, curse.rest].find((h) => h && h.name === state)
  if (state !== undefined) return brought && { id, name: brought.name, description: brought.text ?? curseText(it) }
  return { id, name: `Cursed: ${it.name}`, description: curseText(it), effects: curse.effects }
}

/** A curse the character is under, with the item if they still have it. */
export interface Curse { id: string; it: ItemDef; curse: ItemCurse; e?: InventoryEntry }
export const cursesOn = (c: Character, reg: Registry): Curse[] => (c.activeEffects ?? []).filter((id) => id.startsWith(CURSE) && !id.includes('/')).flatMap((id) => {
  const it = resolveItem(reg, split(id).item)
  if (!it?.curse) return []
  return [{ id, it, curse: it.curse, e: c.inventory.find((e) => { const own = itemOf(reg, e); return !!own?.curse && idOf(own) === id }) }]
})
/** The curse that keeps them from giving up this item, if they're under it. */
export const heldBy = (c: Character, reg: Registry, uid: string): Curse | undefined => {
  const e = c.inventory.find((x) => x.uid === uid), it = e && itemOf(reg, e)
  return it?.curse && e?.cursed === c.id ? cursesOn(c, reg).find((x) => x.id === idOf(it)) : undefined
}
/** Whether the item has its owner in its grip as things are: attuned, or worn where that's enough. */
const grips = (c: Character, reg: Registry, e: InventoryEntry, it: ItemDef) => {
  const worn = !!e.equipped && !e.in && e.slot !== 'side'
  return !!e.attuned || (worn && (!!it.curse!.worn || settingsOf(c, reg).options.attunement === false))
}
/** Remove Curse: it no longer holds them, and their attunement to the item ends. */
export function liftCurse(c: Character, reg: Registry, id: string): Character {
  return settleCurses({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => x !== id) }, reg)
}
/** Put a new curse on the character, and let go of the items whose curse has been lifted. The same character when there's nothing to do. */
export function settleCurses(c: Character, reg: Registry): Character {
  let on = c.activeEffects ?? [], any = false
  const inventory = c.inventory.map((e) => {
    const it = e.attuned || e.equipped || e.cursed ? itemOf(reg, e) : undefined
    if (!it?.curse || (e.cursed && e.cursed !== c.id && !grips(c, reg, e, it))) return e
    const id = idOf(it)
    if (e.cursed === c.id) {
      if (on.includes(id)) return e
      any = true
      return { ...e, cursed: undefined, attuned: undefined, ...(it.curse.worn || settingsOf(c, reg).options.attunement === false ? { equipped: false, slot: undefined } : {}) }
    }
    if (!grips(c, reg, e, it)) return e
    any = true
    if (!on.includes(id)) on = [...on, id]
    return { ...e, cursed: c.id, ...(it.curse.rest ? { curseRest: c.lastRestEnd } : {}) }
  })
  // what it brought on goes with it
  const left = on.filter((id) => !id.startsWith(CURSE) || !id.includes('/') || on.includes(id.slice(0, id.indexOf('/'))))
  return any || left.length !== on.length ? { ...c, inventory, activeEffects: left } : c
}
/** The saves that damage from another creature calls for. */
export const curseSaves = (c: Character, reg: Registry) => cursesOn(c, reg).flatMap((x) => (x.curse.hurt && x.e && !c.activeEffects!.includes(`${x.id}/${x.curse.hurt.name}`) ? [{ ...x, hurt: x.curse.hurt }] : []))
/** The saves a curse calls for at the end of a Long Rest, for the last one. */
export const restSaves = (c: Character, reg: Registry) => (c.lastRestEnd === undefined || c.restProgress || c.lastRestEnd > nowOf(c) ? [] : cursesOn(c, reg).flatMap((x) =>
  (x.curse.rest && x.e?.cursed === c.id && x.e.curseRest !== c.lastRestEnd && !c.activeEffects!.includes(`${x.id}/${x.curse.rest.name}`) ? [{ ...x, hurt: x.curse.rest }] : [])))
/** It's been made, or skipped. */
export const restSaved = (c: Character, x: Curse): Character => ({ ...c, inventory: c.inventory.map((e) => (e.uid === x.e?.uid ? { ...e, curseRest: c.lastRestEnd } : e)) })
export const giveIn = (c: Character, { id, hurt }: Curse & { hurt: CurseHurt }): Character => {
  const state = `${id}/${hurt.name}`
  return c.activeEffects?.includes(state) ? c : { ...c, activeEffects: [...(c.activeEffects ?? []), state] }
}
