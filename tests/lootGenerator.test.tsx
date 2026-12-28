// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Campaign } from '../src/online/campaigns'
import { NO_STASH } from '../src/online/stash'
import { getStored } from '../src/state'
import type { Loot, LootTable } from '../src/engine/loot'

const sent = vi.hoisted(() => ({ calls: [] as [string, ...unknown[]][], fail: '' }))
vi.mock('../src/online/party', async (old) => ({ ...await old<object>(), ...Object.fromEntries(['saveLoot', 'addLoot', 'setUnidentified'].map((fn) => [fn, async (...a: unknown[]) => { if (sent.fail === fn) throw new Error('Offline'); sent.calls.push([fn, ...a]) }])) }))
// what was rolled last, to check what's sent against it
const rolled = vi.hoisted(() => ({ last: undefined as Loot | undefined }))
vi.mock('../src/engine/loot', async (old) => { const m = await old<typeof import('../src/engine/loot')>(); return { ...m, rollLoot: (...a: Parameters<typeof m.rollLoot>) => (rolled.last = m.rollLoot(...a)) } })
const { LootGenerator } = await import('../src/ui/LootGenerator')

const camp = { id: 'c', name: 'C', is_dm: true, version: 1, members: [{ character: 'a', name: 'Vex', card: { level: 5 } }], events: [], seen: 0,
  full: { version: 1, rules: { values: {}, required: [] }, homebrew: [] }, things: { ...NO_STASH, loot: [{ id: 'l1', name: 'Crypt', items: [], coins: {}, shown: false }], unidentified: {} } } as unknown as Campaign
let root: Root, closed = 0
const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s)!
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === text)!
const click = (b: HTMLElement) => act(async () => b.click())
const type = (el: HTMLInputElement | HTMLSelectElement, v: string) => act(async () => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, v); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })) })
beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true }); localStorage.clear(); sent.calls = []; sent.fail = ''; closed = 0
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<LootGenerator campaign={camp} onClose={() => closed++} />))
})
afterEach(async () => { await act(async () => root.unmount()); document.body.innerHTML = '' })

it("starts at the party's level, and puts what was made in a new hidden list, with magic items unidentified", async () => {
  expect($<HTMLSelectElement>('select').value).toBe('hoard:5-10')
  await click(button('Generate'))
  await click(button('Unidentified'))
  expect(button('Add to loot').disabled).toBe(true)
  await type($('[aria-label="Name of the new list"]'), 'Dragon')
  await click(button('Add to loot'))
  const [first, coins, ...rest] = sent.calls
  expect(first).toEqual(['saveLoot', 'c', expect.any(String), 'Dragon', false]); expect(coins).toEqual(['addLoot', first[2], null, { gp: expect.any(Number) }])
  const real = rest.findIndex(([fn]) => fn === 'setUnidentified'), entry = (rest[real + 1][2] as { itemId: string; unid: { id: string } }[])[0]
  expect(entry).toMatchObject({ itemId: 'unidentified', unid: { id: rest[real][2] } })
  expect(JSON.stringify(entry)).not.toContain((rest[real][3] as { itemId: string }).itemId) // players get the entry, so what it is stays out of it
  expect(closed).toBe(1)
})

it("doesn't add anything twice when it's tried again after a failure", async () => {
  await click(button('Generate'))
  await type([...document.querySelectorAll('select')].find((s) => s.textContent!.includes('Crypt'))!, 'l1')
  await click(button('Unidentified')); sent.fail = 'setUnidentified'
  await click(button('Add to loot'))
  expect([$('[role=alert]').textContent, closed]).toEqual(['Offline', 0])
  sent.fail = ''; await click(button('Add to loot'))
  expect(sent.calls.filter((x) => x[3])).toEqual(expect.arrayContaining([['addLoot', 'l1', null, expect.anything()]]))
  expect(sent.calls.filter(([fn, , items]) => fn === 'addLoot' && !items)).toHaveLength(1)
  // each thing rolled is sent as many times as it came up, though a hoard can have the same thing twice
  type Thing = { itemId: string; variant?: string; qty?: number; unid?: { id: string } }
  const real = new Map(sent.calls.filter(([fn]) => fn === 'setUnidentified').map(([, , id, item]) => [id as string, item as Thing]))
  const total = (list: { item: Thing; qty: number }[]) => list.reduce<Record<string, number>>((n, { item, qty }) => { const k = `${item.itemId}|${item.variant ?? ''}`; n[k] = (n[k] ?? 0) + qty; return n }, {})
  const went = sent.calls.flatMap(([fn, , items]) => (fn === 'addLoot' && Array.isArray(items) ? (items as Thing[]).map((e) => ({ item: e.unid ? real.get(e.unid.id)! : e, qty: e.qty ?? 1 })) : []))
  expect(total(went)).toEqual(total(rolled.last!.found)); expect(closed).toBe(1)
})

it('keeps a table of your own', async () => {
  await click(button('Copy and edit'))
  expect(button('Save table').disabled).toBe(true)
  const field = (label: string) => [...document.querySelectorAll('label')].find((l) => l.textContent!.startsWith(label))!.querySelector('input')!
  await type(field('Name'), 'Goblins'); await type(field('Silver'), '2d')
  expect(button('Save table').disabled).toBe(true)
  await type(field('Silver'), '2d6'); await type(field('Gold'), ''); await type(field('How many'), '0')
  await click(button('Save table'))
  expect(getStored<LootTable[]>('lootTables', [])).toMatchObject([{ name: 'Goblins', coins: { sp: '2d6' }, magic: '0' }])
  expect($<HTMLSelectElement>('select').selectedOptions[0].textContent).toBe('Goblins')
  await click(button('Generate'))
  expect(button('Edit table')).toBeTruthy()
  await click(button('Copy and edit') ?? button('Edit table')); expect(field('Name').value).toBe('Goblins')
})
