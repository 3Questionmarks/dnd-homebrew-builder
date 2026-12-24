import { linksOf } from './questLinks'
import type { Character, Quest } from './types'

// Main and side quests are the party's and personal ones are a character's own, in a campaign that shares its quests.

export const PARTY_TAGS = ['Main', 'Side']
export const BASE_TAGS = [{ name: 'Main', color: '#e0a84a' }, { name: 'Side', color: '#4a90d9' }, { name: 'Personal', color: '#a66bd6' }]
/** Whose a list of quests is: which of the three tags its quests may have. */
export type QuestKind = 'party' | 'personal'

export const isPartys = (q: Quest) => !!q.tags?.some((t) => PARTY_TAGS.includes(t))
const others = (q: Quest) => (q.tags ?? []).filter((t) => !BASE_TAGS.some((b) => b.name === t))
/** Its tags once it's one of these. `tag` = Main or Side, for the party's. */
export const tagsAs = (q: Quest, kind: QuestKind, tag?: string): string[] => [kind === 'personal' ? 'Personal' : tag ?? q.tags?.find((t) => PARTY_TAGS.includes(t)) ?? 'Main', ...others(q)]

/** Take a character's main and side quests off it, and the links to them. */
export function withoutPartys(c: Character): Character {
  const gone = new Set((c.quests ?? []).filter(isPartys).map((q) => q.id))
  if (!gone.size) return c
  return { ...c, quests: c.quests!.filter((q) => !gone.has(q.id)).map((q) => (linksOf(q).some((l) => gone.has(l.id)) ? { ...q, parent: undefined, ledFrom: undefined, links: linksOf(q).filter((l) => !gone.has(l.id)) } : q)) }
}
/** Keep them as the character's own. */
export const partysToPersonal = (c: Character): Character => ({ ...c, quests: c.quests?.map((q) => (isPartys(q) ? { ...q, tags: tagsAs(q, 'personal') } : q)) })
