import type { Campaign } from './campaigns'

// Who this player's rolls are sent to: chosen in the roll panel, for each character and for the DM in each campaign.

/** 'dm' = only the DM, 'none' = nobody (the DM's own rolls), or some players by their id (a member's `folder`), and always the DM. */
export type RollTo = 'all' | 'dm' | 'none' | string[]
/** Who is rolling: a character by its online id, or the DM with null. */
export interface RollAs { campaign: string; character: string | null }

export const rollKey = (as: RollAs) => as.character ?? as.campaign

/** The choice for whoever is rolling. A player's rolls go to everyone unless they say otherwise, the DM's to nobody. */
export const rollToOf = (saved: Record<string, RollTo>, as: RollAs): RollTo => saved[rollKey(as)] ?? (as.character ? 'all' : 'none')

/** The other players in the campaign, by the names of their characters. */
export function othersIn(c: Campaign): { id: string; name: string }[] {
  const others = c.members.filter((m) => !m.mine)
  return [...new Set(others.map((m) => m.folder))].map((id) => ({ id, name: others.filter((m) => m.folder === id).map((m) => m.name).join(', ') }))
}

/** What to send with a roll: nothing for everyone, or a list of players. Null when it isn't to be sent. */
export function audience(c: Campaign, to: RollTo): { to?: string[] } | null {
  if (to === 'all') return {}
  // a database that hasn't had the update would show it to everyone
  if (to === 'none' || !c.roll_to) return null
  const there = othersIn(c).map((o) => o.id)
  return { to: to === 'dm' ? [] : to.filter((id) => there.includes(id)) }
}

/** Who a character or campaign page rolls as. `last`: the online id of the character opened last. */
export function rollerOn(c: Campaign | undefined, character?: string, last?: string): RollAs | null {
  if (!c || (c.view && !c.view.own)) return null // the DM is only looking
  if (character) return { campaign: c.id, character }
  if (c.is_dm) return { campaign: c.id, character: null }
  const mine = c.members.filter((m) => m.mine), m = mine.find((x) => x.character === last) ?? mine[0]
  return m ? { campaign: c.id, character: m.character } : null
}
