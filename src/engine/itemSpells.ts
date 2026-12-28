// Spells on a weapon rather than a creature. Whoever carries it has the effect, "on:<item>:magic_weapon@3", so its time
// runs out and its caster ends it as with any other. "on:?:…" came from someone who can't see what they carry: it goes on
// what they hold. The item keeps a copy of what's on it (`spells`), so that goes along when it changes hands.
import { itemOf, type Computed } from './compute'
import { weaponIds } from './items'
import { effectOn } from './powers'
import type { Character, EffectDef, InventoryEntry, ItemDef, Registry, SpellDef } from './types'

const WEAPONS = ['weapon', 'rod', 'staff', 'wand']
interface OnItem { uid: string; def: SpellDef; level: number; type?: string; ability?: string; charLevel: number }
/** `by`: whose spellcasting ability and level it goes by, for spells where that matters. */
export const itemSpellId = (d: SpellDef, uid: string, level: number, type?: string, by?: { ability: string; level: number }) =>
  `on:${uid}:${d.id}@${level}${type && type === d.onWeapon?.type ? `~${type}` : ''}${by?.ability && d.onWeapon?.ability ? `!${by.ability}${by.level}` : ''}`
export function itemSpell(reg: Registry, id: string): OnItem | undefined {
  const m = id.match(/^on:([^:]+):([^~@!]+)@(\d+)(?:~([a-z]+))?(?:!([a-z]+)(\d+))?$/), def = m && Object.hasOwn(reg.spells, m[2]) ? reg.spells[m[2]] : undefined
  return m && def?.onWeapon ? { uid: m[1], def, level: +m[3], type: m[4], ability: m[5], charLevel: +(m[6] ?? 1) } : undefined
}
/** The last of these that has been reached: { 3: 2, 6: 3 }. */
const reached = <T,>(steps: Record<number, T> | undefined, n: number): T | undefined => Object.entries(steps ?? {}).filter(([k]) => +k <= n).sort((a, b) => +b[0] - +a[0])[0]?.[1]

/** The effect, for whoever carries the weapon. */
export function itemSpellEffect(reg: Registry, id: string): EffectDef | undefined {
  const x = itemSpell(reg, id)
  return x && { id, name: x.def.name, description: x.def.description, link: x.def.link, page: x.def.page, duration: x.def.rounds, cast: { name: x.def.name, concentration: x.def.concentration } }
}
/** "Magic Weapon (Longsword)", or nothing for any other effect. */
export function itemSpellName(c: Pick<Character, 'inventory'>, reg: Registry, id: string): string | undefined {
  const x = id.startsWith('on:') ? itemSpell(reg, id) : undefined, e = x && c.inventory.find((i) => i.uid === x.uid), it = e && itemOf(reg, e)
  return x && it ? `${x.def.name} (${it.name})` : undefined
}
/** The names of the spells on an item. */
export const spellsOnItem = (c: Pick<Character, 'activeEffects'>, reg: Registry, uid: string): string[] => (c.activeEffects ?? []).filter((id) => id.startsWith(`on:${uid}:`)).flatMap((id) => itemSpell(reg, id)?.def.name ?? [])

/** Whether a weapon is magical by itself. */
export const isMagic = (it: ItemDef) => !!(it.rarity || it.bonus || it.tags?.includes('magic'))
export const isWeapon = (it: ItemDef | undefined): it is ItemDef => !!it?.damage && WEAPONS.includes(it.type)
/** Whether the spell can go on it. */
export const fitsKind = (d: SpellDef, w: { magic?: boolean; ids: string[] }) => !(d.onWeapon?.nonmagical && w.magic) && (!d.onWeapon?.only || w.ids.some((id) => d.onWeapon!.only!.includes(id)))
export const spellFits = (d: SpellDef, it: ItemDef | undefined): boolean => isWeapon(it) && fitsKind(d, { magic: isMagic(it), ids: weaponIds(it) })
const inHand = (comp: Pick<Computed, 'gear'>, e: InventoryEntry) => !!e.equipped && (!comp.gear || (comp.gear.hands.includes(e.uid) && !comp.gear.sheathed.includes(e.uid)))
/** What it can go on of what's carried, what's in hand first. */
export const weaponsFor = (c: Character, comp: Pick<Computed, 'gear'>, reg: Registry, d: SpellDef): { uid: string; name: string }[] =>
  c.inventory.flatMap((e) => { const it = itemOf(reg, e), held = inHand(comp, e); return spellFits(d, it) && (held || !d.onWeapon?.held) ? [{ uid: e.uid, name: it!.name, held }] : [] }).sort((a, b) => +b.held - +a.held).map(({ uid, name }) => ({ uid, name }))

/** The weapons others can see it carries, for its card. */
export const weaponsOn = (c: Character, comp: Pick<Computed, 'gear'>, reg: Registry) =>
  c.inventory.flatMap((e) => { const it = itemOf(reg, e); return isWeapon(it) ? [{ uid: e.uid, name: it.name.slice(0, 60), ...(isMagic(it) ? { magic: true as const } : {}), ids: weaponIds(it), held: inHand(comp, e) }] : [] }).sort((a, b) => +b.held - +a.held).slice(0, 20).map(({ held: _held, ...w }) => { void _held; return w })

/** The weapon while these are on it, and what its bonus is from. `mod`: an ability's modifier. */
export function withItemSpells(it: ItemDef, on: OnItem[], mod: (ability: string) => number): { it: ItemDef; from?: string } {
  let out = it, from: string | undefined
  for (const { def, level, type, ability, charLevel } of on) {
    const w = def.onWeapon!, bonus = reached(w.bonusAt, level) ?? w.bonus, die = reached(w.dieAt, charLevel) ?? w.die, extra = reached(w.extraAt, charLevel)
    if (bonus) { out = { ...out, bonus: (out.bonus ?? 0) + bonus }; from = def.name }
    // a choice, unless the spell is the attack itself
    if (ability && (w.strike || mod(ability) > mod(out.attackAbility ?? 'str'))) out = { ...out, attackAbility: ability }
    if (die) out = { ...out, damage: die, versatile: undefined }
    if (type) out = { ...out, damageType: type }
    if (extra) out = { ...out, extraDamage: [...(out.extraDamage ?? []), { dice: extra, type: w.type ?? '', from: def.name }] }
  }
  return { it: out, from }
}

/** The spells on one of what's carried, with what each changes about it: "+1 to attack and damage rolls". */
export function spellsOnWeapon(c: Pick<Character, 'activeEffects' | 'effectRounds'>, reg: Registry, uid: string, it: ItemDef, mod: (ability: string) => number, abilityName: (id: string) => string) {
  return (c.activeEffects ?? []).flatMap((id) => {
    const x = id.startsWith(`on:${uid}:`) ? itemSpell(reg, id) : undefined
    if (!x) return []
    const now = withItemSpells(it, [x], mod).it, does: string[] = []
    if ((now.bonus ?? 0) !== (it.bonus ?? 0)) does.push(`+${(now.bonus ?? 0) - (it.bonus ?? 0)} to attack and damage rolls`)
    if (now.damage !== it.damage || now.damageType !== it.damageType) does.push(`${now.damage !== it.damage ? `${now.damage} ` : ''}${now.damageType !== it.damageType ? `${now.damageType} ` : ''}damage`)
    if (now.attackAbility !== it.attackAbility && now.attackAbility) does.push(`uses ${abilityName(now.attackAbility)}`)
    for (const d of (now.extraDamage ?? []).slice(it.extraDamage?.length ?? 0)) does.push(`+${d.dice} ${d.type} damage`.trim())
    return [{ id, def: x.def, level: x.level, left: c.effectRounds?.[id] ?? -1, does }]
  })
}

// ---------- keeping them right ----------

/** Those that are over though nobody ended them: effect id → why. */
export function overItemSpells(c: Character, comp: Computed, reg: Registry): Map<string, string> {
  const out = new Map<string, string>()
  for (const id of c.activeEffects ?? []) {
    const x = id.startsWith('on:') ? itemSpell(reg, id) : undefined, e = x && c.inventory.find((i) => i.uid === x.uid)
    if (!x) continue
    if (x.uid === '?') { if (!weaponsFor(c, comp, reg, x.def).length) out.set(id, 'ended: you have no weapon it works on') }
    else if (!e) out.set(id, "ended: you don't have the weapon any more")
    else if (x.def.onWeapon!.held && !inHand(comp, e)) out.set(id, 'ended: you let go of the weapon')
  }
  return out
}
const renamed = (c: Character, was: string, id: string): Character => {
  const { [was]: left, ...rounds } = c.effectRounds ?? {}
  return { ...c, activeEffects: [...new Set((c.activeEffects ?? []).map((x) => (x === was ? id : x)))], effectRounds: left === undefined ? rounds : { ...rounds, [id]: left },
    ...(c.effectFrom ? { effectFrom: c.effectFrom.map((f) => (f.on === `e:${was}` ? { ...f, on: `e:${id}` } : f)) } : {}) }
}
/** Find a weapon for one that came without, take one out of a stack, and bring along what's on an item that has just
 *  come from someone else. The same character if there's nothing to do. */
export function settleItemSpells(c0: Character, comp: Computed, reg: Registry): Character {
  let c = c0
  for (const id of c0.activeEffects ?? []) {
    const x = id.startsWith('on:?:') ? itemSpell(reg, id) : undefined, w = x && weaponsFor(c, comp, reg, x.def)[0]
    if (w) c = renamed(c, id, id.replace('?', w.uid))
  }
  for (const e of c.inventory) {
    if (e.spells && e.spells.uid !== e.uid) for (const { id, left } of e.spells.on) c = effectOn(c, `on:${e.uid}:${id}`, left)
  }
  const inventory = c.inventory.flatMap((e): InventoryEntry[] => {
    const pre = `on:${e.uid}:`, on = (c.activeEffects ?? []).filter((id) => id.startsWith(pre)).map((id) => ({ id: id.slice(pre.length), left: c.effectRounds?.[id] ?? itemSpell(reg, id)?.def.rounds ?? -1 }))
    if (!on.length) { if (!e.spells) return [e]; const { spells: _was, ...rest } = e; void _was; return [rest] }
    const spells = { uid: e.uid, on }, split = e.qty > 1
    if (!split && JSON.stringify(e.spells) === JSON.stringify(spells)) return [e]
    let rest = `${e.uid}-`
    while (c.inventory.some((i) => i.uid === rest)) rest += '-'
    const { spells: _was, equipped: _on, slot: _slot, ...plain } = e
    void _was; void _on; void _slot
    return [{ ...e, qty: 1, spells }, ...(split ? [{ ...plain, uid: rest, qty: e.qty - 1 }] : [])]
  })
  return inventory.some((e, i) => e !== c.inventory[i]) || inventory.length !== c.inventory.length ? { ...c, inventory } : c
}
/** Your last cast of it is over: those on your own weapons, and what tracks one on someone else's. */
export const endItemSpell = (c: Character, d: SpellDef): Character => {
  const mine = c.settings?.casting ?? {}
  return { ...c, activeEffects: (c.activeEffects ?? []).filter((id) => !(mine[id] && (id.match(/^on:[^:]+:([^~@!]+)@/)?.[1] ?? id.match(/^caster:([^~@#]+)/)?.[1]) === d.id)) }
}
