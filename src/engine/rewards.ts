import { CURRENCIES, splitCp, walletCp } from './coins'
import type { Quest, QuestRewards } from './types'

// Sharing out what a quest pays. An item goes whole to one share and counts at its value, and the money evens out the
// rest. Something worth more than a share takes its share out: the others divide what's left.

export const PARTY = 'party'
export interface Share {
  /** 'party' or a character */ id: string
  /** how many shares it has */ n: number
  /** the rewards' items in it, by id */ items: string[]
  coins: Record<string, number>
  /** in copper: all of it, and how far that is from an even share */ worth: number; over: number
}

/** How many shares each has: one per character and none for the party, or only one for whoever the quest is for. */
export const shareOf = (q: Pick<Quest, 'for' | 'rewards'>, id: string) => q.rewards?.shares?.[id] ?? (q.for ? (id === q.for ? 1 : 0) : id === PARTY ? 0 : 1)

/** `worth`: an item's value in copper, by its id in the rewards. `characters`: everyone who can have a share. */
export function splitRewards(q: Pick<Quest, 'for' | 'rewards'>, characters: string[], worth: (item: string) => number): Share[] {
  const r: QuestRewards = q.rewards ?? {}, money = walletCp(r.coins ?? {}), ids = [...characters, PARTY], sum = (l: number[]) => l.reduce((a, b) => a + b, 0)
  const all = ids.map((id) => {
    const items = (r.items ?? []).filter((i) => (i.to && characters.includes(i.to) ? i.to : PARTY) === id).map((i) => i.id)
    return { id, n: Math.max(0, shareOf(q, id)), items, value: sum(items.map(worth)) }
  })
  const total = money + sum(all.map((s) => s.value)), shares = sum(all.map((s) => s.n)) || 1
  let paid = all.filter((s) => s.n > 0), each = 0
  for (;;) {
    each = (money + sum(paid.map((s) => s.value))) / (sum(paid.map((s) => s.n)) || 1)
    const left = paid.filter((s) => s.value <= s.n * each + 1e-6)
    if (left.length === paid.length) break
    paid = left
  }
  const low = CURRENCIES.at(-1)?.cp ?? 1, cp = new Map(paid.map((s) => [s.id, Math.floor((s.n * each - s.value) / low + 1e-6) * low]))
  // what can't be split goes to the party
  cp.set(PARTY, (cp.get(PARTY) ?? 0) + money - sum([...cp.values()]))
  return all.map(({ id, n, items, value }) => {
    const got = cp.get(id) ?? 0, coins = got === money ? { ...r.coins } : Object.fromEntries(splitCp(got).map((p) => [p.coin.id, p.n]))
    return { id, n, items, coins, worth: value + got, over: value + got - (total * n) / shares }
  })
}
