// Ammunition: what of the character's a weapon can fire, what's been fired, and getting that back.
import { itemOf } from './compute'
import { fitsIn } from './items'
import { sameThing } from './moveItems'
import { joinStack, withOdd } from './odd'
import { useUp } from './powers'
import { settingsOf } from './settings'
import type { Character, InventoryEntry, ItemDef, Registry } from './types'

export interface Shot { it: ItemDef; e: InventoryEntry }
/** Whether an attack needs a piece of ammunition, and uses it up. Without the rule only magic ones are counted. */
export const ammoCounts = (c: Character, reg: Registry) => settingsOf(c, reg).options.ammunition === true
const special = (it: ItemDef) => !!(it.bonus || it.onHit)
/** More than an ordinary piece, or it may be. */
export const isSpecial = (s: Shot) => special(s.it) || !!s.e.unid
/** Loose, or in something carried that's made to take it from (a Quiver, a Pouch): not in a Backpack or a Bag of Holding. */
export function atHand(c: Character, reg: Registry, { it, e }: Shot): boolean {
  if (!e.in) return true
  const box = c.inventory.find((x) => x.uid === e.in), b = box && itemOf(reg, box)
  return !box || (!box.in && !!b && (!!b.atHand || (!!b.holds && fitsIn(b, it))))
}
const allOf = (c: Character, reg: Registry, kind?: string): Shot[] => (!kind ? [] : c.inventory.flatMap((e) => {
  const it = itemOf(reg, e), plain = e.custom ? undefined : reg.items[e.itemId ?? '']
  return e.qty > 0 && it?.type === 'ammunition' && (it.base === kind || it.name === kind || plain?.name === kind) ? [{ it, e }] : []
}))
/** The ammunition of this kind ("Arrows") that can be fired, ordinary first. Without the rule, only the special ones. */
export function shotsFor(c: Character, reg: Registry, kind?: string): Shot[] {
  const all = allOf(c, reg, kind)
  if (!ammoCounts(c, reg)) return all.filter((s) => !s.e.unid && special(s.it))
  return all.filter((s) => atHand(c, reg, s)).sort((a, b) => +isSpecial(a) - +isSpecial(b))
}
/** Whether it's up to the player which to fire: there are several kinds, or only ones worth saving. */
export const mustPick = (shots: Shot[]) => !!shots.length && (isSpecial(shots[0]) || new Set(shots.map((s) => s.it.name)).size > 1)
/** What stops a weapon that fires this from attacking, or ''. */
export function noAmmo(c: Character, reg: Registry, { ammo: kind, makesAmmo }: { ammo?: string; makesAmmo?: boolean }): string {
  if (!kind || makesAmmo || !ammoCounts(c, reg) || shotsFor(c, reg, kind).length) return ''
  const away = allOf(c, reg, kind), box = c.inventory.find((x) => x.uid === away[0]?.e.in)
  return `no ${kind} at hand${box ? ` (${away.reduce((n, s) => n + s.e.qty, 0)} put away in ${itemOf(reg, box)?.name})` : ''}`
}

/** What's been fired and not picked up yet. `keep`: all of it can be, since it doesn't break. */
export type Spent = InventoryEntry & { keep?: boolean }
export const spentAmmo = (c: Character): Spent[] => c.settings?.spentAmmo ?? []
const setSpent = (c: Character, list: Spent[]): Character => ({ ...c, settings: { ...c.settings, spentAmmo: list.length ? list : undefined } })
const alike = (a: Spent, b: Spent) => !a.keep === !b.keep && (a.in ?? '') === (b.in ?? '') && sameThing({ ...a, keep: undefined } as InventoryEntry, { ...b, keep: undefined } as InventoryEntry)
/** One piece as it lies there, no longer marked as maybe something else (engine/odd.ts), since firing it told: `faded` is without its magic, as the ordinary kind it's made from. */
function piece(reg: Registry, { it, e }: Shot, faded: boolean): Spent {
  const plain = faded ? reg.items[e.baseId ?? ''] ?? Object.values(reg.items).find((x) => x.type === 'ammunition' && x.name === it.base) : undefined
  return { ...(plain ? { uid: e.uid, itemId: plain.id, in: e.in } : { ...withOdd(e, 1, []), equipped: undefined, slot: undefined }), qty: 1, ...(it.unbreakable ? { keep: true } : {}) }
}
const addSpent = (list: Spent[], p: Spent) => (list.some((x) => alike(x, p)) ? list.map((x) => (alike(x, p) ? { ...x, qty: x.qty + 1 } : x)) : [...list, p])

/** Fire one: it leaves the stack, and is counted with what's been spent. */
export const fire = (c: Character, reg: Registry, shot: Shot, faded = false): Character => {
  const next = useUp(c, shot.e.uid)
  return setSpent(next, addSpent(spentAmmo(next), piece(reg, shot, faded)))
}
/** It turns out that a piece just fired lost its magic, or didn't. */
export function setFaded(c: Character, reg: Registry, shot: Shot, faded: boolean): Character {
  const was = piece(reg, shot, !faded), list = spentAmmo(c), at = list.findIndex((x) => alike(x, was))
  if (at < 0) return c
  return setSpent(c, addSpent(list.flatMap((x, i) => (i !== at ? [x] : x.qty > 1 ? [{ ...x, qty: x.qty - 1 }] : [])), piece(reg, shot, faded)))
}
/** How many that can break are found again: half, rounded down. */
export const findable = (list: Spent[]) => Math.floor(list.reduce((n, x) => n + (x.keep ? 0 : x.qty), 0) / 2)
/** How many of each to take back, the magic ones first. */
export function bestOf(c: Character, reg: Registry): number[] {
  const list = spentAmmo(c), out = list.map((x) => (x.keep ? x.qty : 0)), worth = (e: Spent) => { const it = itemOf(reg, e); return +(!!it && isSpecial({ it, e })) }
  let left = findable(list)
  for (const [x, i] of list.map((x, i) => [x, i] as const).filter(([x]) => !x.keep).sort(([a], [b]) => worth(b) - worth(a))) { out[i] = Math.min(left, x.qty); left -= out[i] }
  return out
}
/** Take this many of each back to where they were, and leave the rest. */
export function recover(c: Character, take: number[], newUid: () => string): Character {
  let inv = c.inventory
  spentAmmo(c).forEach(({ keep: _keep, ...x }, i) => {
    const n = Math.min(x.qty, take[i] ?? 0)
    if (n < 1) return
    const e: InventoryEntry = { ...x, qty: n, in: inv.some((y) => y.uid === x.in) ? x.in : undefined }
    const there = inv.find((y) => (y.in ?? undefined) === e.in && sameThing(y, e))
    inv = there ? inv.map((y) => (y === there ? joinStack(y, e) : y)) : [...inv, { ...e, uid: inv.some((y) => y.uid === e.uid) ? newUid() : e.uid }]
  })
  return setSpent({ ...c, inventory: inv }, [])
}
export const leaveSpent = (c: Character): Character => setSpent(c, [])
