import { useSyncExternalStore } from 'react'
import { judgeGift } from '../engine/gifts'
import { settingsOf, viewFor } from '../engine/settings'
import type { Character } from '../engine/types'
import { getStored } from '../state'
import { campaigns, registryFor, type Campaign, type PartyGift } from './campaigns'
import { FORMAT } from './config'
import { syncNow } from './session'

// Takes the gifts that the player's settings say to take without asking. The database moves each one in one step and
// only once, so it doesn't matter which of the player's browsers gets there first.

type Call = <T>(fn: string, args?: Record<string, unknown>) => Promise<T>
export interface TakenGift { gift: PartyGift; by: string; to: string }

/** Just taken without asking, to say so. */
let taken: TakenGift[] = []
/** Couldn't be taken without asking, such as with no room: the player is asked instead. */
const refused = new Set<string>()
const subs = new Set<() => void>(), set = (t: TakenGift[]) => { taken = t; subs.forEach((f) => f()) }
export const useTaken = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => taken)
export const dismissTaken = (id: string) => set(taken.filter((t) => t.gift.id !== id))

const nameIn = (c: Campaign, character: string) => c.members.find((m) => m.character === character)?.name ?? 'Someone'

/** A gift to one of the player's characters in this browser, and whether to take it without asking. */
export function judge(c: Campaign, g: PartyGift) {
  const local = Object.entries(campaigns().ids).find(([, id]) => id === g.to)?.[0], char = getStored<Character[]>('chars', []).find((x) => x.id === local)
  if (!char) return null
  const giver = c.members.find((m) => m.character === g.from), me = c.members.find((m) => m.character === g.to)
  const full = registryFor(char.id), reg = viewFor(full, settingsOf(char, full))
  // from another character of the player's own, there's nobody to be asked about
  const own = !!giver?.mine, { accept, why } = own ? { accept: true, why: [] } : judgeGift(g, char, reg, giver && me?.gift_from?.[giver.folder])
  return { accept: accept && !refused.has(g.id), why, reg, char, by: g.quest ?? (g.from ? nameIn(c, g.from) : 'The party'), to: nameIn(c, g.to) }
}
const toMe = (c: Campaign) => (c.gifts ?? []).filter((g) => c.members.some((m) => m.mine && m.character === g.to))
/** Gifts the player has to answer. */
export const toAnswer = (cs: Campaign[]) => cs.flatMap((c) => toMe(c).flatMap((g) => { const j = judge(c, g); return j && !j.accept ? [{ gift: g, ...j }] : [] }))

export async function takeGifts(call: Call) {
  for (const { id } of campaigns().campaigns) {
    for (const g of toMe(campaigns().campaigns.find((c) => c.id === id)!)) {
      const c = campaigns().campaigns.find((x) => x.id === id), j = c && judge(c, g)
      if (!c || !j?.accept) continue
      try {
        const said = await call<string>('answer_gift', { p_gift: g.id, p_answer: 'accept', p_format: FORMAT })
        if (said === 'done') {
          set([{ gift: g, by: j.by, to: j.to }, ...taken].slice(0, 5))
          setTimeout(() => dismissTaken(g.id), 12_000)
        }
      } catch (e) {
        if (/offline|signed_out/.test((e as Error).message)) throw e
        refused.add(g.id); set([...taken])
        continue
      }
      await syncNow() // the next one is judged with this one carried
    }
  }
}

/** How much of an item, or of each coin, a character has offered from its own things: still there until it's accepted. */
export function outOnOffer(gifts: PartyGift[] | undefined, character: string) {
  const items: Record<string, { qty: number; to: string[] }> = {}, coins: typeof items = {}
  const add = (all: typeof items, k: string, qty: number, to: string) => { const x = all[k] ??= { qty: 0, to: [] }; x.qty += qty; if (!x.to.includes(to)) x.to.push(to) }
  for (const g of gifts ?? []) {
    if (g.from !== character || g.carry || g.party) continue // those are the party's
    for (const i of g.items ?? []) add(items, i.uid, i.qty, g.to)
    for (const [k, n] of Object.entries(g.coins ?? {})) if (n > 0) add(coins, k, n, g.to)
  }
  return { items, coins }
}
