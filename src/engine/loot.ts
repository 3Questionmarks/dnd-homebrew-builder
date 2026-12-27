import { parse } from 'yaml'
import { costCp, CURRENCIES, DEFAULT_CURRENCIES, pay, splitCp, walletCp } from './coins'
import { rollStrict, splitTyped } from './dice'
import { resolveItem } from './items'
import { die, unbiased } from './random'
import type { ItemDef, Registry } from './types'
import { refOf, type RealItem } from './unidentified'

// The DM's loot generator: the D&D 2024 treasure tables (content/loot.yaml), and tables the DM made. Magic items come from the
// campaign's own content, so homebrew ones turn up beside the book's, and what's switched off doesn't.

export type Theme = 'arcana' | 'armaments' | 'implements' | 'relics'
export const THEMES: [Theme, string][] = [['arcana', 'Arcana'], ['armaments', 'Armaments'], ['implements', 'Implements'], ['relics', 'Relics']]
export const LOOT_RARITIES = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact']

/** One thing a table can give besides coins and random magic items. */
export interface LootThing { item: RealItem; name: string; /** in 100 */ chance: number; /** a number or dice */ qty: string }
export interface LootTable {
  id: string
  name: string
  /** when it was last changed: the later one wins when two computers changed it */
  saved: number
  /** coin → dice */
  coins: Record<string, string>
  /** for one creature, so it can be for several at once */
  each?: boolean
  /** how much of the coins' worth is gems, art objects and trade bars instead, in 100 */
  valuables?: number
  /** how many magic items: a number or dice */
  magic?: string
  /** by the characters' level when missing */
  rarities?: Record<string, number>
  things?: LootThing[]
}
export interface Found { key: string; kind: 'valuable' | 'magic' | 'thing'; item: RealItem; qty: number; /** what to roll again */ rarity?: string; theme?: Theme; cp?: number; tag?: string }
export interface Loot { coins: Record<string, number>; found: Found[] }

type Row = { weight: number; ids: string[] }
interface Book {
  individual: { cr: string; coins: Record<string, string> }[]
  hoard: { cr: string; coins: Record<string, string>; magic: string }[]
  rarities: ({ levels: string } & Record<string, number | string>)[]
  found: Record<string, number>
  themes: Record<Theme, Record<string, string[]>>
}
const file = import.meta.glob('/content/loot.yaml', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
let read: Book | undefined
const book = () => (read ??= parse(Object.values(file)[0]) as Book)
const rowsOf = (theme: Theme, rarity: string): Row[] => (book().themes[theme][rarity] ?? []).map((r) => { const [w, ...ids] = r.split(' '); return { weight: +w, ids } })

/** Half of a hoard's worth is valuables: the book leaves how much of it is coins to the DM. */
const HOARD_VALUABLES = 50
export const bookTables = (): LootTable[] => [
  ...book().individual.map((t) => ({ id: `individual:${t.cr}`, name: `Creatures, CR ${t.cr.replace('-', '–')}`, saved: 0, coins: t.coins, each: true })),
  ...book().hoard.map((t) => ({ id: `hoard:${t.cr}`, name: `Hoard, CR ${t.cr.replace('-', '–')}`, saved: 0, coins: t.coins, magic: t.magic, valuables: HOARD_VALUABLES })),
]
export const LEVELS = () => book().rarities.map((r) => r.levels)
export const levelsAt = (level: number) => Math.max(0, book().rarities.findIndex((r) => level <= +r.levels.split('-')[1]))
export const raritiesAt = (levels: number): Record<string, number> => Object.fromEntries(Object.entries(book().rarities[levels]).filter((x): x is [string, number] => typeof x[1] === 'number'))

/** Why a number of something can't be rolled, or nothing when it can. Empty is none. */
export function badDice(expr: string): string | undefined {
  if (!expr.trim()) return
  if (splitTyped(expr)) return "Can't have a damage type"
  try { unbiased(() => rollStrict(expr)) } catch (e) { return (e as Error).message }
}
const MOST = 1_000_000_000
const count = (expr: string | undefined, most: number) => { try { return expr?.trim() ? Math.min(most, Math.max(0, Math.floor(rollStrict(expr).total))) : 0 } catch { return 0 } }

function weighted<T>(list: [T, number][]): T | undefined {
  // chances may have decimals
  const all = list.map(([x, w]) => [x, Math.round(Math.max(0, w) * 100)] as const), sum = all.reduce((n, [, w]) => n + w, 0)
  if (!sum) return
  let at = die(sum)
  for (const [x, w] of all) if ((at -= w) <= 0) return x
}
const oneOf = <T>(list: T[]): T | undefined => (list.length ? list[die(list.length) - 1] : undefined)

const usable = (it?: ItemDef) => !!it && !it.switchedOff && !it.tags?.includes('generic')
const isHomebrew = (it: ItemDef) => !!it.source?.startsWith('Homebrew') || it.book === 'Homebrew'
/** From a book whose items the DMG's tables don't have. */
const otherBook = (it: ItemDef) => !!it.book && !/^(Player's Handbook|Dungeon Master's Guide)/.test(it.book) && it.book !== 'Core Rules'
/** The versions of an item that have this rarity, or the item itself. */
const versions = (reg: Registry, it: ItemDef, rarity: string): ItemDef[] =>
  (it.variants?.length ? it.variants.map((v) => resolveItem(reg, it.id, { variant: v.id })) : [resolveItem(reg, it.id)]).filter((x): x is ItemDef => x?.rarity?.toLowerCase() === rarity)

/** A theme's table for a rarity, with the homebrew and other books' items of that rarity in it, as likely as the book's items are on average. A deck's cards are left to the DM to hand out. */
function magicRows(reg: Registry, theme: Theme, rarity: string): [ItemDef[], number][] {
  const seen = new Set<string>(), family = (id: string) => (reg.items[id] ? id : reg.itemAlias[id]?.itemId)
  const rows = rowsOf(theme, rarity).flatMap(({ weight, ids }): [ItemDef[], number][] => {
    const its = ids.flatMap((id) => {
      const fam = family(id), it = fam ? reg.items[fam] : undefined
      if (!it || !usable(it)) return []
      seen.add(it.id)
      return fam === id ? versions(reg, it, rarity) : [resolveItem(reg, id)].filter((x): x is ItemDef => x?.rarity?.toLowerCase() === rarity)
    })
    return its.length ? [[its, weight]] : []
  })
  const mean = rows.length ? rows.reduce((n, [, w]) => n + w, 0) / rows.length : 1
  const others = Object.values(reg.items).filter((it) => usable(it) && !it.card && !seen.has(it.id) && (isHomebrew(it) || otherBook(it) || !rows.length))
  return [...rows, ...others.flatMap((it): [ItemDef[], number][] => { const v = versions(reg, it, rarity); return v.length ? [[v, mean]] : [] })]
}

let made = 0
const key = () => `f${++made}`

function magicItem(reg: Registry, rarity: string, theme?: Theme): Found | undefined {
  const from = theme ?? THEMES[die(4) - 1][0], it = oneOf(weighted(magicRows(reg, from, rarity)) ?? [])
  if (!it) return
  const base = it.baseOptions && it.baseOptions.length > 1 ? oneOf(it.baseOptions.filter((b) => usable(reg.items[b]))) : it.baseId
  return { key: key(), kind: 'magic', item: { ...refOf(it), ...(base && it.familyId && { baseId: base }) }, qty: book().found[it.familyId ?? it.id] ?? 1, rarity, theme }
}

/** What goes with each theme in D&D 2024. */
const VALUABLES: Record<Theme | 'any', string[]> = { arcana: ['gem'], armaments: ['bar'], implements: ['bar'], relics: ['art'], any: ['gem', 'art'] }
const valuablesIn = (reg: Registry, tag: string) => Object.values(reg.items).flatMap((it): [ItemDef, number][] => {
  const cp = usable(it) && it.tags?.includes('treasure') && it.tags.includes(tag) ? costCp(it.cost) ?? 0 : 0
  return cp > 0 ? [[it, cp]] : []
})
const PILES = 8
/** Gems and the like worth up to this much. */
function valuables(reg: Registry, budget: number, theme?: Theme): Found[] {
  const out: Found[] = []
  let left = budget
  for (let n = PILES; n > 0; n--) {
    const tag = oneOf(VALUABLES[theme ?? 'any'])!, all = valuablesIn(reg, tag).filter(([, cp]) => cp <= left)
    const cp = oneOf([...new Set(all.map(([, v]) => v))].sort((a, b) => b - a).slice(0, 3))
    if (!cp) continue
    const it = oneOf(all.filter(([, v]) => v === cp))![0]
    // art is found one at a time, and the rest in piles
    const qty = tag === 'art' ? 1 : Math.min(Math.floor(left / cp), die(Math.max(1, Math.round((2 * left) / cp / n))))
    left -= qty * cp
    const had = out.find((f) => f.item.itemId === it.id)
    if (had) had.qty += qty
    else out.push({ key: key(), kind: 'valuable', item: { itemId: it.id }, qty, cp, tag })
  }
  return out
}

/** Coins the campaign doesn't have are given as ones it does. */
function known(coins: Record<string, number>) {
  const out: Record<string, number> = {}
  for (const [id, n] of Object.entries(coins)) {
    if (!n) continue
    if (CURRENCIES.some((c) => c.id === id)) out[id] = (out[id] ?? 0) + n
    else for (const { coin, n: k } of splitCp(n * (DEFAULT_CURRENCIES.find((c) => c.id === id)?.cp ?? 0))) out[coin.id] = (out[coin.id] ?? 0) + k
  }
  return out
}
const purse = (t: LootTable, creatures: number) => known(Object.fromEntries(Object.entries(t.coins).map(([id, d]) => [id, Math.min(MOST, count(d, MOST) * (t.each ? creatures : 1))])))

export interface LootAsk { /** index in LEVELS */ levels: number; theme?: Theme; creatures?: number }
const THINGS = 100

export function rollLoot(t: LootTable, reg: Registry, { levels, theme, creatures = 1 }: LootAsk): Loot {
  return unbiased(() => {
    let coins = purse(t, creatures)
    const found = valuables(reg, Math.floor((walletCp(coins) * Math.min(100, Math.max(0, t.valuables ?? 0))) / 100), theme)
    coins = pay(coins, found.reduce((n, f) => n + f.cp! * f.qty, 0)) ?? coins
    const chances = Object.entries(t.rarities ?? raritiesAt(levels))
    for (let n = 0; n < (t.each ? creatures : 1); n++) {
      for (let m = count(t.magic, 50); m > 0 && found.length < THINGS; m--) {
        const rarity = weighted(chances), it = rarity && magicItem(reg, rarity, theme)
        if (it) found.push(it)
      }
      for (const x of t.things ?? []) {
        const qty = die(100) <= x.chance ? count(x.qty, 1000) : 0, had = found.find((f) => f.kind === 'thing' && JSON.stringify(f.item) === JSON.stringify(x.item))
        if (!qty) continue
        if (had) had.qty = Math.min(1000, had.qty + qty)
        else if (found.length < THINGS) found.push({ key: key(), kind: 'thing', item: x.item, qty })
      }
    }
    return { coins: Object.fromEntries(Object.entries(coins).filter(([, n]) => n > 0)), found }
  })
}

/** Another of the same: a magic item of its rarity, or something else worth as much. Things from the DM's own list stay. */
export function rollAgain(f: Found, reg: Registry): Found {
  return unbiased(() => {
    const other = (pick: () => Found | undefined) => {
      for (let n = 0; n < 20; n++) { const x = pick(); if (x && JSON.stringify(x.item) !== JSON.stringify(f.item)) return { ...x, key: f.key } }
      return f
    }
    if (f.kind === 'magic') return other(() => magicItem(reg, f.rarity!, f.theme))
    if (f.kind === 'valuable') return other(() => { const it = oneOf(valuablesIn(reg, f.tag!).filter(([, cp]) => cp === f.cp)); return it && { ...f, item: { itemId: it[0].id } } })
    return f
  })
}
