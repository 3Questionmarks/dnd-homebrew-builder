import { cardOf, DRAW_WITHIN } from '../engine/deck'
import { nowOf } from '../engine/clock'
import type { CardDef, Character, Registry } from '../engine/types'
import type { Campaign, Member } from './campaigns'

// Cards being drawn, for the rest of the party to watch. They travel on the character's card, as the time it asks for does.

/** `n`: all drawn so far. `cards`: the last of them. `said`: what came of it. */
export interface ShownDraw { id: string; when: number; name: string; single?: boolean; declared: number; left: number; may: number; over?: boolean; n: number
  cards: { id: string; title: string; text?: string; done?: boolean; said?: string; flew?: boolean }[] }
/** The most cards sent along, and the longest a made-up one's text gets. */
const SENT = 12, LONG = 600

export function cardDraw(c: Character, reg: Registry): ShownDraw | undefined {
  const d = c.draw
  if (!d || (d.over && nowOf(c) - d.last >= DRAW_WITHIN)) return undefined
  return { id: d.id, when: d.when, name: d.name.slice(0, 80), ...(d.single ? { single: true } : {}), declared: d.declared, left: d.left, may: d.may, ...(d.over ? { over: true } : {}), n: d.drawn.length,
    cards: d.drawn.slice(-SENT).map((x) => ({ id: x.id, title: cardOf(reg, x).title.slice(0, 60), ...(x.own ? { text: x.own.text.slice(0, LONG) } : {}), ...(x.done ? { done: true } : {}), ...(x.said ? { said: x.said.slice(0, 160) } : {}), ...(x.flew ? { flew: true } : {}) })) }
}
/** The card as it looks here. One from homebrew this player doesn't have only has its name. */
export const shownCard = (reg: Registry, x: ShownDraw['cards'][number]): CardDef => reg.items[x.id]?.card && x.text === undefined ? reg.items[x.id].card! : cardOf(reg, { id: x.id, own: { title: x.title, text: x.text ?? '' } })

/** What other players are drawing, or drew last. */
export const othersDraws = (c: Campaign): { m: Member; d: ShownDraw }[] => c.members.flatMap((m) => (!m.mine && m.card?.draw ? [{ m, d: m.card.draw }] : []))
