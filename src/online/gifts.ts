import { useMemo, useSyncExternalStore } from 'react'
import { CURRENCIES } from '../engine/coins'
import { judgeGift } from '../engine/gifts'
import { settingsOf, viewFor } from '../engine/settings'
import type { Character } from '../engine/types'
import { notify } from '../notices'
import { getStored, useStored } from '../state'
import { campaigns, registryFor, useCampaigns, type Campaign, type PartyGift } from './campaigns'
import { FORMAT } from './config'
import { syncNow } from './session'

// Takes the gifts that the player's settings say to take without asking. The database moves each one in one step and
// only once, so it doesn't matter which of the player's browsers gets there first.

type Call = <T>(fn: string, args?: Record<string, unknown>) => Promise<T>

/** Couldn't be taken without asking, such as with no room: the player is asked instead. */
let refused: ReadonlySet<string> = new Set()
const subs = new Set<() => void>()
const useRefused = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => refused)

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

export type Waiting = ReturnType<typeof toAnswer>[number]
/** The same, kept up to date. Working it out means working out the characters, so only when something has changed. */
export function useToAnswer() {
  const { campaigns: cs } = useCampaigns(), no = useRefused(), [chars] = useStored<Character[]>('chars', [])
  return useMemo(() => toAnswer(cs), [cs, no, chars]) // eslint-disable-line react-hooks/exhaustive-deps
}

/** Coins in words, such as "15 GP, 2 SP". */
const coinText = (coins: Record<string, number>) => Object.entries(coins).filter(([, n]) => n > 0).map(([k, n]) => `${n.toLocaleString()} ${CURRENCIES.find((c) => c.id === k)?.short ?? k}`).join(', ')

export async function takeGifts(call: Call) {
  for (const { id } of campaigns().campaigns) {
    for (const g of toMe(campaigns().campaigns.find((c) => c.id === id)!)) {
      const c = campaigns().campaigns.find((x) => x.id === id), j = c && judge(c, g)
      if (!c || !j?.accept) continue
      try {
        const said = await call<string>('answer_gift', { p_gift: g.id, p_answer: 'accept', p_format: FORMAT })
        if (said === 'done') {
          const what = g.coins ? coinText(g.coins) : `${g.items![0].qty > 1 ? `${g.items![0].qty} × ` : ''}${g.name}`
          notify([{ tray: 'party', kind: 'gift', id: `taken-${g.id}`, who: j.by, text: `${g.quest ? `gave ${j.to} a share` : `gave ${j.to}`}: ${what}${g.carry ? ', to carry for the party' : g.party ? ', from the party gold' : ''}` }], 12_000)
        }
      } catch (e) {
        if (/offline|signed_out/.test((e as Error).message)) throw e
        refused = new Set([...refused, g.id]); subs.forEach((f) => f())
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
