import { useSyncExternalStore } from 'react'
import { useCampaigns, type Campaign, type CampaignHomebrew, type CampaignState } from './campaigns'
import type { PartySheet } from './party'
import { SECTIONS, sectionOf, type Who } from './sections'

// The DM's "View as": a campaign as one of its players would get it. The pages are given a campaign with the DM's side
// taken out and that player's characters marked as `mine`, so everything that asks `is_dm`, `may` or `mine` follows by
// itself. The database still knows it's the DM, so this shows what the pages do, not what the database would refuse.

export interface View {
  /** the player's id (a member's `folder`) */ player: string
  /** who may see each section of each character, by its online id */ sees: Record<string, Record<string, Who>>
}
/** On a campaign seen as a player. `own`: the DM's own characters, which they can play as usual. Otherwise they only look. */
export interface Viewing { player: string; name: string; own: boolean }

// kept for this browser tab only, so another tab can stay in DM mode beside it
const KEY = 'dndb.view'
const read = (): Record<string, View> => { try { return JSON.parse(sessionStorage.getItem(KEY) ?? '{}') } catch { return {} } }
let views = typeof sessionStorage === 'undefined' ? {} : read()
const subs = new Set<() => void>()
export const viewOf = (campaign: string): View | undefined => views[campaign]
export function setView(campaign: string, v: View | null) {
  const { [campaign]: _old, ...rest } = views
  void _old
  views = v ? { ...rest, [campaign]: v } : rest
  try { sessionStorage.setItem(KEY, JSON.stringify(views)) } catch { /* it lasts until the page is reloaded */ }
  subs.forEach((f) => f())
}
const useViews = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => views)

/** The campaign's players, the DM's own characters first. */
export function playersOf(c: Campaign) {
  const list = [...new Set(c.members.map((m) => m.folder))].map((id) => {
    const its = c.members.filter((m) => m.folder === id)
    return { id, name: its[0].player, own: its[0].mine, characters: its.map((m) => m.name).join(', ') }
  })
  return [...list.filter((p) => p.own), ...list.filter((p) => !p.own)]
}

const whoSees = (v: View, character: string, section: string): Who => v.sees[character]?.[section] ?? SECTIONS.find((s) => s.id === section)?.start ?? 'me'

/** The campaign as the player gets it. As it was if it isn't the DM's, or the player has no character in it any more. */
export function seenBy(c: Campaign, v: View): Campaign {
  const first = c.members.find((m) => m.folder === v.player)
  if (!c.is_dm || !first) return c
  const own = first.mine, name = first.player, theirs = new Set(c.members.filter((m) => m.folder === v.player).map((m) => m.character))
  const events = c.events.map((e) => (own ? e : { ...e, mine: e.who === name, about_me: !!e.character && theirs.has(e.character) })).filter((e) => !e.private || e.mine || e.about_me || e.shown_to?.includes(v.player))
  return {
    ...c, is_dm: false, invite: null, waiting: null, view: { player: v.player, name, own },
    members: c.members.map((m) => {
      const mine = m.folder === v.player
      return { ...m, mine, visibility: mine ? m.visibility ?? v.sees[m.character] ?? null : null, gift_from: mine ? m.gift_from : null,
        coins: mine || m.coins === undefined || whoSees(v, m.character, 'coins') === 'all' ? m.coins : null }
    }),
    events, things: c.things && { ...c.things, loot: c.things.loot?.filter((l) => l.shown), unidentified: undefined },
    notes: undefined,
    // which playlists a player keeps to themselves isn't known here, and the DM's own aren't theirs to see
    tunes: own || !c.tunes ? c.tunes : { ...c.tunes, now: c.tunes.now && { ...c.tunes.now, ...(c.tunes.now.vote === undefined ? {} : { vote: null }) }, held: c.tunes.held && [...c.tunes.held, ...c.tunes.lists?.filter((l) => l.hidden).flatMap((l) => l.songs.map((s) => s.ref)) ?? []], lists: c.tunes.lists?.filter((l) => !l.hidden).map((l) => ({ ...l, pinned: false, mine: false })) },
    fights: c.fights?.map((f) => ({ ...f, runs: false, undo: false, entries: f.entries.filter((e) => !e.hidden).map(({ hp: _h, max: _m, ac: _a, undo, ...e }) => ({ ...e, ...(own && undo ? { undo } : {}) })) })),
    // what waits for another player is theirs to know, and what they've looked at isn't known here
    casts: own ? c.casts?.filter((x) => !x.mine || x.from) : undefined, gifts: own ? c.gifts : undefined, over: own ? c.over : undefined,
    checks: own ? c.checks?.flatMap(({ damage: _d, half: _h, conditions: _c, dc, ...k }) => {
      const answers = k.answers.filter((a) => theirs.has(a.character))
      return answers.length ? [{ ...k, ...(k.show_dc ? { dc } : {}), answers }] : []
    }) : undefined,
    seen: own ? c.seen : events[0]?.id ?? 0,
  }
}

// the same campaign gives the same answer, so the pages only work things out again when something has changed
const made = new WeakMap<Campaign, { v: View; seen: Campaign }>()
function seen(c: Campaign, v: View | undefined): Campaign {
  if (!v) return c
  const had = made.get(c)
  if (had?.v === v) return had.seen
  const s = seenBy(c, v)
  made.set(c, { v, seen: s })
  return s
}
/** For the campaign's own pages. */
export function useSeen(c: Campaign | undefined) { const all = useViews(); return c && seen(c, all[c.id]) }
/** For the pages of the player's own characters: those follow the view only while the DM is viewing as themselves. */
export function useOwnCampaigns(): CampaignState {
  const s = useCampaigns(), all = useViews()
  return { ...s, campaigns: s.campaigns.map((c) => { const x = seen(c, all[c.id]); return x.view?.own ? x : c }) }
}

/** The campaign's homebrew as this player gets it: what's in use, and what they sent in themselves. */
export function homebrewSeen(c: Campaign): CampaignHomebrew[] {
  const list = c.full?.homebrew ?? [], v = c.view
  if (!v) return list
  return list.map((h) => { const mine = v.own ? h.mine : h.author === v.name; return { ...h, mine, text: mine ? h.text : null } }).filter((h) => h.mine || h.approved)
}

/** A sheet as the player gets it. Parts of their own sheet that they keep from the DM stay hidden. */
export function sheetSeen(s: PartySheet, character: string, c: Campaign): PartySheet {
  const v = c.view && viewOf(c.id)
  return v ? redactSheet(s, character, v) : s
}
export function redactSheet(s: PartySheet, character: string, v: View): PartySheet {
  if (s.owner === v.player) return { ...s, can_edit: false }
  const hidden = SECTIONS.map((x) => x.id).filter((id) => s.hidden.includes(id) || whoSees(v, character, id) !== 'all')
  const shown = (path: string) => { const x = sectionOf(path); return x === null || !hidden.includes(x) }
  const data = Object.fromEntries(Object.entries(s.data).filter(([k]) => shown(k))) as PartySheet['data']
  if (data.details) data.details = Object.fromEntries(Object.entries(data.details).filter(([k]) => shown(`details.${k}`)))
  // as private.redact does: private death saves show only once they've failed
  if (data.settings?.deathSavesHidden && data.deathSaves && data.deathSaves.fail < 3) data.deathSaves = { success: 0, fail: 0 }
  const text = JSON.stringify(data)
  return { ...s, data, hidden, can_edit: false, pictures: Object.fromEntries(Object.entries(s.pictures).filter(([id]) => text.includes(id))) }
}
