import { useSyncExternalStore } from 'react'
import { linksOf } from '../engine/questLinks'
import type { Character, Quest } from '../engine/types'
import { campaigns, setCampaigns, type Campaign, type SharedQuest } from './campaigns'
import { merge, same } from './merge'

// The party's shared quests. What the player changes shows at once and is sent a moment later. If someone else changed
// the same quest meanwhile, the two are put together field by field and sent again.

type Call = <T>(fn: string, args?: Record<string, unknown>) => Promise<T>
type Data = SharedQuest['data']
interface Draft { /** as last seen online; null for a new quest */ base: Data | null; version: number; /** null = remove it */ mine: Data | null }

const drafts = new Map<string, Map<string, Draft>>(), errors = new Map<string, string>()
let tick = 0
const subs = new Set<() => void>(), tell = () => { tick++; subs.forEach((f) => f()) }
export const useQuestDrafts = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => tick)
export const questError = (campaign: string) => errors.get(campaign) ?? ''
export const questsUnsent = (campaign: string) => (drafts.get(campaign)?.size ?? 0) > 0

// pins are each player's own, kept in this browser
const PINS = 'dndb.quests.pins'
const pins = (): string[] => { try { return JSON.parse(localStorage.getItem(PINS) ?? '[]') } catch { return [] } }

/** What's shared of a quest. Links from older saves become today's. */
function shared(q: Quest, colors: Record<string, string>): Data {
  const { pinned: _p, overdueNoted: _o, parent: _a, ledFrom: _l, links: _k, ...rest } = q
  void [_p, _o, _a, _l, _k]
  const links = linksOf(q), mine = Object.fromEntries((q.tags ?? []).filter((t) => colors[t]).map((t) => [t, colors[t]]))
  return JSON.parse(JSON.stringify({ ...rest, ...(links.length ? { links } : {}), tagColors: Object.keys(mine).length ? mine : undefined }))
}

/** Hidden quests are the DM's until they're shown, and personal ones are for one character. */
export const seesQuest = (c: Campaign, q: Pick<Quest, 'hidden' | 'for'>) => c.is_dm || (!q.hidden && (!q.for || c.members.some((m) => m.mine && m.character === q.for)))
/** Main and side quests are the party's, and a character's own are only personal. The DM can switch it off. */
export const questsShared = (c: Campaign) => c.settings?.questShare !== 'own'
const board = (c: Campaign) => c.board?.quests ?? []
/** The party's quests with what the player has just changed, newest first. */
export const partyQuests = (c: Campaign): Data[] => everyQuest(c).filter((q) => seesQuest(c, q))
function everyQuest(c: Campaign): Data[] {
  const d = drafts.get(c.id)
  if (!d?.size) return board(c).map((q) => q.data)
  const fresh = [...d.values()].filter((x) => x.mine && !board(c).some((q) => q.data.id === x.mine!.id)).map((x) => x.mine!).reverse()
  return [...fresh, ...board(c).flatMap((q) => { const x = d.get(q.data.id); return x ? (x.mine ? [x.mine] : []) : [q.data] })]
}
/** The quests as a character's own, for the pages that show those: pinned by this player, with the party's own tags. */
export function questsFor(c: Campaign): Pick<Character, 'quests' | 'questTags'> {
  const list = partyQuests(c), up = pins()
  const tags = Object.entries(Object.assign({}, ...list.map((q) => q.tagColors ?? {})) as Record<string, string>).map(([name, color]) => ({ name, color }))
  return { quests: list.map(({ tagColors: _t, ...q }) => { void _t; return up.includes(`${c.id}/${q.id}`) ? { ...q, pinned: true } : q }), questTags: tags }
}

let timer: ReturnType<typeof setTimeout> | undefined, send: () => void = () => {}
/** How to get changes sent; online/party.ts says. */
export const onQuestsChanged = (f: () => void) => { send = f }

/** Keep what changed between two sets of quests. `may` is false for someone who can only look, and pin. */
export function changeQuests(c: Campaign, from: Pick<Character, 'quests' | 'questTags'>, to: Pick<Character, 'quests' | 'questTags'>, may: boolean) {
  const was = from.quests ?? [], now = to.quests ?? []
  const up = now.filter((q) => q.pinned).map((q) => `${c.id}/${q.id}`), rest = pins().filter((k) => !was.some((q) => k === `${c.id}/${q.id}`))
  localStorage.setItem(PINS, JSON.stringify([...rest, ...up]))
  if (may) {
    const colors = Object.fromEntries((to.questTags ?? []).map((t) => [t.name, t.color])), old = Object.fromEntries((from.questTags ?? []).map((t) => [t.name, t.color]))
    const d = drafts.get(c.id) ?? new Map<string, Draft>(), at = new Map(board(c).map((q) => [q.data.id, q]))
    const put = (id: string, mine: Data | null) => { const had = d.get(id), on = at.get(id); d.set(id, had ? { ...had, mine } : { base: on?.data ?? null, version: on?.version ?? 0, mine }) }
    for (const q of now) { const o = was.find((x) => x.id === q.id), s = shared(q, colors); if (!o || !same(shared(o, old), s)) put(q.id, s) }
    for (const q of was) if (!now.some((x) => x.id === q.id)) put(q.id, null)
    if (d.size) { drafts.set(c.id, d); errors.delete(c.id); clearTimeout(timer); timer = setTimeout(() => send(), 800) }
  }
  tell()
}

/** Send what's waiting. Quests somebody else changed since are put together with their copy first. */
export async function sendQuests(call: Call) {
  for (const [campaign, d] of drafts) {
    try {
      for (const id of [...d.keys()]) {
        for (let tries = 0; ; tries++) {
          const x = d.get(id), c = campaigns().campaigns.find((k) => k.id === campaign)
          if (!x || !c) { d.delete(id); break }
          const mine = x.mine
          if (!mine) { if (x.base) await call('delete_quest', { p_campaign: campaign, p_id: id }); d.delete(id); drop(campaign, id); break }
          const r = await call<{ version?: number; conflict?: boolean; gone?: boolean }>('save_quest', { p_campaign: campaign, p_id: id, p_base: x.version, p_data: mine })
          if (r.gone) { d.delete(id); drop(campaign, id); errors.set(campaign, `${mine.name || 'That quest'} was removed by someone else.`); break }
          if (r.conflict) { if (tries > 4) throw new Error('Someone else keeps changing that quest. Try again in a moment.'); await fetchBoard(call, campaign); continue }
          keep(campaign, { version: r.version!, data: mine })
          const now = d.get(id)
          if (!now || now.mine === mine) { d.delete(id); break }
          d.set(id, { base: mine, version: r.version!, mine: now.mine }) // changed again while that was being sent
        }
      }
      if (!d.size) drafts.delete(campaign)
    } catch (e) {
      const m = (e as Error).message
      if (/offline|signed_out|fetch/i.test(m)) throw e // kept, and sent when there's a connection again
      drafts.delete(campaign) // refused: show what's really there
      errors.set(campaign, m)
    } finally { tell() }
  }
}

const setBoard = (campaign: string, fn: (b: NonNullable<Campaign['board']>) => NonNullable<Campaign['board']>) =>
  setCampaigns({ campaigns: campaigns().campaigns.map((c) => (c.id === campaign ? { ...c, board: fn(c.board ?? { version: -1, quests: [] }) } : c)) })
const keep = (campaign: string, q: SharedQuest) => setBoard(campaign, (b) => ({ ...b, quests: b.quests.some((x) => x.data.id === q.data.id) ? b.quests.map((x) => (x.data.id === q.data.id ? q : x)) : [q, ...b.quests] }))
const drop = (campaign: string, id: string) => setBoard(campaign, (b) => ({ ...b, quests: b.quests.filter((x) => x.data.id !== id) }))

async function fetchBoard(call: Call, campaign: string) {
  const b = await call<Campaign['board'] | null>('get_party_quests', { p_campaign: campaign })
  if (b) { rebase(campaign, b); setBoard(campaign, () => b) }
}
/** The quests have changed online: put the player's unsent changes on top of the new copies. */
export function rebase(campaign: string, b: NonNullable<Campaign['board']>) {
  for (const [id, x] of drafts.get(campaign) ?? []) {
    const on = b.quests.find((q) => q.data.id === id)
    if (!on || on.version === x.version) continue
    drafts.get(campaign)!.set(id, { base: on.data, version: on.version, mine: x.mine && merge(x.base ?? undefined, x.mine, on.data, 'here').value })
  }
}
