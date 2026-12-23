// Coin maths. Values are in copper pieces. The table of coins can be changed: Rules set each coin's value
// (and add new coins), Settings set how each one is named, shortened and coloured. computeCharacter calls
// setCurrencies() so every helper here follows the active character's choices.

export interface CurrencyDef {
  id: string
  /** worth in copper pieces */
  cp: number
  /** paid out as change and used when writing prices (gold, silver, copper by default) */
  change?: boolean
}
export interface CurrencyLook { name?: string; short?: string; color?: string }
export interface Currency extends Required<CurrencyDef> { name: string; short: string; color: string }

export const DEFAULT_CURRENCIES: CurrencyDef[] = [
  { id: 'cp', cp: 1, change: true },
  { id: 'sp', cp: 10, change: true },
  { id: 'ep', cp: 50, change: false },
  { id: 'gp', cp: 100, change: true },
  { id: 'pp', cp: 1000, change: false },
]
export const DEFAULT_LOOK: Record<string, Required<CurrencyLook>> = {
  cp: { name: 'Copper', short: 'CP', color: '#c47a45' },
  sp: { name: 'Silver', short: 'SP', color: '#c0c6cf' },
  ep: { name: 'Electrum', short: 'EP', color: '#7fb0a8' },
  gp: { name: 'Gold', short: 'GP', color: '#e3c43c' },
  pp: { name: 'Platinum', short: 'PP', color: '#b9c7e8' },
}

/** coin id → worth in copper (kept up to date by setCurrencies) */
export const COIN_CP: Record<string, number> = {}
/** every coin, highest value first */
export let CURRENCIES: Currency[] = []

export function setCurrencies(defs?: CurrencyDef[], look?: Record<string, CurrencyLook>) {
  const list = (defs?.length ? defs : DEFAULT_CURRENCIES).filter((d) => d.id && d.cp > 0)
  CURRENCIES = list.map((d) => {
    const base = DEFAULT_LOOK[d.id] ?? { name: d.id.toUpperCase(), short: d.id.toUpperCase(), color: '#c9c9c9' }
    const l = look?.[d.id] ?? {}
    return { id: d.id, cp: d.cp, change: d.change ?? !(d.id === 'ep' || d.id === 'pp'), name: l.name || base.name, short: l.short || base.short, color: l.color || base.color }
  }).sort((a, b) => b.cp - a.cp)
  for (const k of Object.keys(COIN_CP)) delete COIN_CP[k]
  for (const c of CURRENCIES) COIN_CP[c.id] = c.cp
}
setCurrencies()

export const coinOf = (id: string) => CURRENCIES.find((c) => c.id === id)
/** the coins prices and change are given in, highest first (always ending in the cheapest coin) */
const changeCoins = () => {
  const l = CURRENCIES.filter((c) => c.change)
  const low = CURRENCIES[CURRENCIES.length - 1]
  return l.length && l[l.length - 1].cp === low.cp ? l : [...l, low]
}

/** "5 gp" / "1,500 gp" / "2 sp" (or a custom coin's id or shorthand) -> copper, or undefined when there is no usable price. */
export function costCp(cost?: string): number | undefined {
  if (!cost) return undefined
  const m = cost.replace(/,/g, '').match(/^\s*(\d+(?:\.\d+)?)\s*([a-z]+)\.?\s*$/i)
  if (!m) return undefined
  const u = m[2].toLowerCase()
  const c = CURRENCIES.find((x) => x.id.toLowerCase() === u || x.short.toLowerCase() === u)
    ?? (DEFAULT_CURRENCIES.find((x) => x.id === u) as Currency | undefined)
  return c ? Math.round(+m[1] * c.cp) : undefined
}

export const walletCp = (cur: Record<string, number>) =>
  Object.entries(cur).reduce((n, [k, v]) => n + (v ?? 0) * (COIN_CP[k] ?? 0), 0)

/** copper → coins, highest first: [{ coin, n }] */
export function splitCp(cp: number) {
  const out: { coin: Currency; n: number }[] = []
  let left = Math.round(cp)
  for (const c of changeCoins()) {
    const n = Math.floor(left / c.cp)
    if (n > 0) { out.push({ coin: c, n }); left -= n * c.cp }
  }
  return out
}

export function formatCp(cp: number) {
  const parts = splitCp(cp)
  return parts.map((p) => `${p.n.toLocaleString()} ${p.coin.short}`).join(' ') || `0 ${changeCoins()[0]?.short ?? 'GP'}`
}

/** Pay `cp` from a purse, cheapest coins first, with change back in the change coins. null when it can't be afforded. */
export function pay(cur: Record<string, number>, cp: number): Record<string, number> | null {
  if (walletCp(cur) < cp) return null
  const next = { ...cur }
  let need = cp
  for (const c of [...CURRENCIES].reverse()) {
    if (need <= 0) break
    const have = next[c.id] ?? 0
    const use = Math.min(have, Math.ceil(need / c.cp))
    next[c.id] = have - use
    need -= use * c.cp
  }
  return receive(next, -need)
}

/** Coins out of a purse that come to `cp`, or as little over it as can be. null when it hasn't got that much. */
export function coinsFor(cur: Record<string, number>, cp: number): Record<string, number> | null {
  if (walletCp(cur) < cp) return null
  const out: Record<string, number> = {}
  let left = cp
  for (const c of CURRENCIES) { const n = Math.min(cur[c.id] ?? 0, Math.floor(left / c.cp)); if (n > 0) { out[c.id] = n; left -= n * c.cp } }
  // no change is given: one more of the smallest coin that covers the rest
  if (left > 0) { const c = [...CURRENCIES].reverse().find((x) => x.cp >= left && (cur[x.id] ?? 0) > (out[x.id] ?? 0)); if (!c) return null; out[c.id] = (out[c.id] ?? 0) + 1 }
  return out
}

/** Add `cp` to a purse in the change coins (gold, silver, copper by default). */
export function receive(cur: Record<string, number>, cp: number): Record<string, number> {
  const next = { ...cur }
  for (const { coin, n } of splitCp(cp)) next[coin.id] = (next[coin.id] ?? 0) + n
  return next
}
