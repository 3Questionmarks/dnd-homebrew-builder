import { describe, expect, it } from 'vitest'
import { COIN_CP, costCp, setCurrencies, walletCp } from '../src/engine/coins'
import { itemOf } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { badDice, bookTables, levelsAt, LOOT_RARITIES, raritiesAt, rollAgain, rollLoot, THEMES, type LootTable } from '../src/engine/loot'
import { parse } from 'yaml'
import { readFileSync } from 'node:fs'
import { mergeTemplates } from '../src/engine/templates'

const reg = buildRegistry(), brew = (text: string, off: string[] = []) => buildRegistry([{ name: 'h.yaml', text }], off)
const at = (id: string) => bookTables().find((t) => t.id === id)!
const own = (t: Partial<LootTable>): LootTable => ({ id: 'x', name: 'X', saved: 1, coins: {}, ...t })
const many = (n: number, t: LootTable, r = reg, ask = {}) => Array.from({ length: n }, () => rollLoot(t, r, { levels: 1, ...ask }))
const nameOf = (item: object, r = reg) => itemOf(r, item as never)?.name

describe("the book's tables", () => {
  const book = parse(readFileSync('content/loot.yaml', 'utf8'))
  it('add up to 100 and only name items of the right rarity', () => {
    for (const r of book.rarities) expect(Object.values(r).filter((x) => typeof x === 'number').reduce((a: number, b) => a + (b as number), 0)).toBe(100)
    for (const [theme] of THEMES) for (const rarity of LOOT_RARITIES.slice(0, 5)) {
      const rows = (book.themes[theme][rarity] as string[]).map((r) => r.split(' '))
      expect(rows.reduce((n, r) => n + +r[0], 0), `${theme} ${rarity}`).toBe(100)
      for (const id of rows.flatMap((r) => r.slice(1))) {
        const fam = reg.items[id] ?? reg.items[reg.itemAlias[id]?.itemId]
        expect(fam, id).toBeTruthy()
        const has = [reg.items[id] ? fam.rarity : fam.variants!.find((v) => v.id === id)!.rarity ?? fam.rarity, ...(reg.items[id] ? (fam.variants ?? []).map((v) => v.rarity) : [])]
        expect(has, id).toContain(rarity)
      }
    }
  })
  it('go by the level the party is', () => expect([1, 4, 5, 10, 11, 17, 20].map(levelsAt)).toEqual([0, 0, 1, 1, 2, 3, 3]))
})

describe('rolling', () => {
  it('gives a creature coins, times how many there are', () => {
    for (const l of many(100, at('individual:0-4'), reg, { creatures: 4 })) { expect(l.found).toEqual([]); expect(l.coins.gp % 4).toBe(0); expect(l.coins.gp).toBeGreaterThanOrEqual(12); expect(l.coins.gp).toBeLessThanOrEqual(72) }
  })
  it.each([['hoard:0-4', 200, 800, 0, 3], ['hoard:5-10', 800, 8000, 1, 3], ['hoard:11-16', 8000, 64000, 1, 4], ['hoard:17+', 60000, 600000, 1, 6]])('gives a hoard its worth and magic items: %s', (id, low, high, few, most) => {
    let valuable = false
    for (const theme of [undefined, ...THEMES.map(([t]) => t)]) for (const l of many(20, at(id), reg, { theme, levels: 3 })) {
      const magic = l.found.filter((f) => f.kind === 'magic'), rest = l.found.filter((f) => f.kind === 'valuable')
      const worth = (walletCp(l.coins) + rest.reduce((n, f) => n + costCp(itemOf(reg, f.item as never)!.cost)! * f.qty, 0)) / 100
      expect(worth).toBeGreaterThanOrEqual(low); expect(worth).toBeLessThanOrEqual(high); expect(walletCp(l.coins) / 100).toBeGreaterThanOrEqual(worth / 2 - 1)
      expect(magic.length).toBeGreaterThanOrEqual(few); expect(magic.length).toBeLessThanOrEqual(most)
      for (const f of magic) expect(itemOf(reg, f.item as never)!.rarity).toBe(f.rarity)
      valuable ||= rest.length > 0
    }
    expect(valuable).toBe(true)
  })
  it('settles what a magic weapon or armor is made from', () => {
    for (const l of many(100, own({ magic: '3', rarities: { rare: 1 } }), reg, { theme: 'armaments' })) for (const f of l.found) {
      const it = itemOf(reg, f.item as never)!
      if (it.baseOptions?.length) expect(it.baseId, it.name).toBeTruthy()
      if (it.familyId === 'ammunition_1_2_or_3') expect(f.qty).toBe(10)
    }
  })
  it('has homebrew magic items in it, and not what is switched off', () => {
    const text = 'kind: item\nname: Moon Cheese\ntype: wondrous\nrarity: legendary\n', t = own({ magic: '20', rarities: { legendary: 1 } })
    const names = (r: typeof reg) => new Set(many(40, t, r).flatMap((l) => l.found.map((f) => nameOf(f.item, r))))
    expect(names(brew(text))).toContain('Moon Cheese')
    expect(names(brew(text, ['item:moon_cheese']))).not.toContain('Moon Cheese')
    const without = brew('', ["@Dungeon Master's Guide (2024)/item", '@The Book of Many Things/item'])
    expect(many(5, t, without).flatMap((l) => l.found)).toEqual([])
  })
  it('gives any artifact there is, as the book has no table for them', () => {
    const r = brew('kind: item\nname: The One\ntype: ring\nrarity: artifact\n'), found = many(150, own({ magic: '1', rarities: { artifact: 5 } }), r).flatMap((l) => l.found)
    expect(found).toHaveLength(150); expect(new Set(found.map((f) => itemOf(r, f.item as never)!.rarity))).toEqual(new Set(['artifact']))
    expect(found.some((f) => nameOf(f.item, r) === 'The One')).toBe(true)
  })
  it('gives particular items by their chance, together when several creatures have them', () => {
    const things = [{ item: { itemId: 'torch' }, name: 'Torch', chance: 100, qty: '2' }, { item: { itemId: 'acid' }, name: 'Acid', chance: 0, qty: '1' }]
    const l = rollLoot(own({ each: true, coins: { sp: '1' }, things }), reg, { levels: 0, creatures: 3 })
    expect(l).toMatchObject({ coins: { sp: 3 }, found: [{ item: { itemId: 'torch' }, qty: 6 }] }); expect(l.found).toHaveLength(1)
    const half = many(400, own({ things: [{ ...things[0], chance: 50 }] })).filter((x) => x.found.length).length
    expect(half).toBeGreaterThan(130); expect(half).toBeLessThan(270)
  })
  it('rolls something again as much alike', () => {
    const l = rollLoot(at('hoard:11-16'), reg, { levels: 2, theme: 'relics' }), item = (f: (typeof l.found)[number]) => itemOf(reg, f.item as never)!
    for (const f of l.found) { const x = rollAgain(f, reg); expect(x.key).toBe(f.key); expect(x.item).not.toEqual(f.item); if (f.kind === 'magic') expect(item(x).rarity).toBe(item(f).rarity); else expect([item(x).cost, x.qty]).toEqual([item(f).cost, f.qty]) }
  })
  it("gives coins the campaign has", () => {
    setCurrencies([{ id: 'cp', cp: 1, change: true }, { id: 'gp', cp: 100, change: true }])
    try { for (const l of many(20, at('individual:11-16'))) { expect(Object.keys(l.coins)).toEqual(['gp']); expect(l.coins.gp).toBeGreaterThanOrEqual(200) } } finally { setCurrencies() }
    expect(COIN_CP.pp).toBe(1000)
  })
})

it('says when dice make no sense', () => {
  expect(['', '3', '2d6 * 10', '1d4 - 1'].map(badDice)).toEqual([undefined, undefined, undefined, undefined])
  expect(['2d', 'lots', '1d6 fire'].map((x) => !!badDice(x))).toEqual([true, true, true])
})
it('starts with chances that can be changed', () => expect(raritiesAt(0)).toEqual({ common: 54, uncommon: 37, rare: 9 }))
it('keeps tables an older app saved nothing about', () => expect(mergeTemplates([own({})], [own({})], undefined)).toHaveLength(1))
