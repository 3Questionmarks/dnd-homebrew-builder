import { CURRENCIES, walletCp } from './coins'
import type { Quest, QuestRewards } from './types'

// Dividing what a quest pays. Items and coins are put in each part by hand; whatever nobody has been given is the
// party's. Coins are only ever handed over whole, as the coins the quest pays: they're never changed for smaller ones.

export const PARTY = 'party'
type Coins = Record<string, number>
export interface Share {
  /** 'party' or a character */ id: string
  /** how many shares it counts for when the coins are evened out */ n: number
  /** the rewards' items in it, by id */ items: string[]
  coins: Coins
  /** in copper */ worth: number
}

/** How many shares each has: one per character and none for the party, or only one for whoever the quest is for. */
export const shareOf = (q: Pick<Quest, 'for' | 'rewards'>, id: string) => q.rewards?.shares?.[id] ?? (q.for ? (id === q.for ? 1 : 0) : id === PARTY ? 0 : 1)
const sum = (l: number[]) => l.reduce((a, b) => a + b, 0)
const itemsOf = (r: QuestRewards, characters: string[], id: string) => (r.items ?? []).filter((i) => (i.to && characters.includes(i.to) ? i.to : PARTY) === id).map((i) => i.id)

/** Each character's part and then the party's, which has what's left. `worth`: an item's value in copper, by its id in the rewards. */
export function rewardParts(q: Pick<Quest, 'for' | 'rewards'>, characters: string[], worth: (item: string) => number): Share[] {
  const r: QuestRewards = q.rewards ?? {}, left: Coins = { ...r.coins }
  // until it's been divided, a personal quest pays whoever it's for
  const split = r.split ?? (q.for ? { [q.for]: r.coins ?? {} } : {})
  const part = (id: string, coins: Coins): Share => { const items = itemsOf(r, characters, id); return { id, n: Math.max(0, shareOf(q, id)), items, coins, worth: walletCp(coins) + sum(items.map(worth)) } }
  const theirs = characters.map((id) => {
    const got: Coins = {}
    // never more than the quest pays, if that's gone down since
    for (const [k, n] of Object.entries(split[id] ?? {})) { const m = Math.min(n, left[k] ?? 0); if (m > 0) { got[k] = m; left[k] -= m } }
    return part(id, got)
  })
  return [...theirs, part(PARTY, Object.fromEntries(Object.entries(left).filter(([, n]) => n > 0)))]
}

/** The coins for each character that bring everyone's part, items included, as near as whole coins can to their number of shares. What won't divide is left to the party. */
export function evenCoins(q: Pick<Quest, 'for' | 'rewards'>, characters: string[], worth: (item: string) => number): Record<string, Coins> {
  const r: QuestRewards = q.rewards ?? {}, money = walletCp(r.coins ?? {})
  let paid = [...characters, PARTY].map((id) => ({ id, n: Math.max(0, shareOf(q, id)), value: sum(itemsOf(r, characters, id).map(worth)) })).filter((s) => s.n > 0), each = 0
  // someone whose items are worth more than their part gets no coins, and the others divide the rest
  for (;;) {
    each = (money + sum(paid.map((s) => s.value))) / (sum(paid.map((s) => s.n)) || 1)
    const left = paid.filter((s) => s.value <= s.n * each + 1e-6)
    if (left.length === paid.length) break
    paid = left
  }
  const all = paid.map((s) => ({ id: s.id, need: s.n * each - s.value, coins: {} as Coins }))
  for (const { id, cp } of [...CURRENCIES].sort((a, b) => b.cp - a.cp)) {
    const have = r.coins?.[id] ?? 0
    if (!have || !cp) continue
    const fits = all.map((s) => Math.max(0, Math.floor(s.need / cp + 1e-6))), want = sum(fits)
    const gets = [...fits]
    if (want > have) { // too few for everyone: those furthest from their part first, until all are as far from it. Smaller coins make up the rest
      let lo = 0, hi = Math.max(...all.map((s) => s.need))
      const above = (level: number) => all.map((s, i) => Math.min(fits[i], Math.max(0, Math.floor((s.need - level) / cp + 1e-6))))
      for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (sum(above(mid)) > have) lo = mid; else hi = mid }
      gets.splice(0, gets.length, ...above(hi))
    }
    let spare = want <= have ? 0 : have - sum(gets)
    while (spare-- > 0) { // to whoever is furthest from their part
      let to = -1
      all.forEach((s, i) => { if (gets[i] < fits[i] && (to < 0 || s.need - gets[i] * cp > all[to].need - gets[to] * cp + 1e-6)) to = i })
      if (to < 0) break
      gets[to]++
    }
    all.forEach((s, i) => { if (gets[i]) { s.coins[id] = gets[i]; s.need -= gets[i] * cp } })
  }
  return Object.fromEntries(all.filter((s) => s.id !== PARTY && Object.keys(s.coins).length).map((s) => [s.id, s.coins]))
}
