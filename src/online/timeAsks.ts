import { queueOf } from '../engine/attunement'
import { askText } from '../engine/busy'
import { nowOf } from '../engine/clock'
import type { Character } from '../engine/types'
import type { Campaign, Card, Member } from './campaigns'
import { fightIn } from './fights'
import { mayTime } from './stash'

// The time each character is asking the party for. It travels on the character's card, so it needs nothing of its own in
// the database: when party time moves, each sheet counts its own down as it catches up, and sends a new card.

export interface TimeAsk { uid: string; name: string; /** seconds */ left: number }
export interface MemberAsks { m: Member; asks: TimeAsk[]; /** all of it, one after the other */ total: number }

/** For the card (campaigns.ts). `at`: the party's clock when it was worked out. */
export function cardAsks(c: Character): Card['asks'] {
  const list = c.partyTime ? queueOf(c) : []
  return list.length ? { at: nowOf(c), list: list.slice(0, 20).map((a) => ({ uid: a.uid, name: askText(a).slice(0, 80), left: a.need - a.done })) } : undefined
}
const clockOf = (c: Campaign, m: Member) => c.time?.groups?.find((g) => g.id === m.group)?.clock ?? c.time!.clock
/** What a member still needs. A player who's away hasn't counted down what has gone by since, so that's taken off here. `own`: their sheet, when it's in this browser. */
export function asksOf(c: Campaign, m: Member, own?: Character): TimeAsk[] {
  const k = c.time && (own ? cardAsks(own) : m.card?.asks)
  let gone = k ? Math.max(0, clockOf(c, m) - k.at) : 0
  return (k?.list ?? []).flatMap((a) => { const by = Math.min(gone, a.left); gone -= by; return a.left > by ? [{ ...a, left: a.left - by }] : [] })
}
/** Everyone who's asking. `sheet`: finds the player's own characters by online id. */
export const allAsks = (c: Campaign, sheet?: (character: string) => Character | undefined): MemberAsks[] => c.members.flatMap((m) => {
  const asks = asksOf(c, m, m.mine ? sheet?.(m.character) : undefined)
  return asks.length ? [{ m, asks, total: asks.reduce((n, a) => n + a.left, 0) }] : []
})
/** What waits for this player to let time pass: others' requests, where they move the clock and nothing else has it. */
export const asksToPass = (c: Campaign): MemberAsks[] => allAsks(c).filter(({ m }) => { const g = m.group ?? null; return !m.mine && mayTime(c, g, 'time_pass') && !fightIn(c, g) && !c.rests?.some((r) => r.group === g) })
