import { useSyncExternalStore } from 'react'
import type { CampaignRules } from '../engine/campaignRules'
import type { CastWhat } from '../engine/casts'
import type { RollResult } from '../engine/dice'
import { itemOf } from '../engine/compute'
import { effectDef } from '../engine/effects'
import { drawn } from '../engine/odd'
import type { GiftFrom } from '../engine/giftPrefs'
import type { RestKind } from '../engine/needs'
import type { HomebrewEntry } from '../engine/homebrew'
import { getStandard, onStandard, pick } from '../engine/standard'
import type { Character, DowntimePlan, InventoryEntry, ItemDef, Registry } from '../engine/types'
import { notify } from '../notices'
import type { RealItem } from '../engine/unidentified'
import { getStored } from '../state'
import type { LogEntry } from '../ui/changeLog'
import { campaigns, cardOf, registryFor, setCampaigns, type Campaign, type CampaignHomebrew, type PartyEvent, type PartyRestNow, type RollAsk, type RollCondition, type RollDamage, type SentPlan } from './campaigns'
import { FORMAT } from './config'
import { takeGifts } from './gifts'
import { onIdentified, takeIdentified } from './identify'
import { castLocally, stopLocally, takeCasts, takeBack } from './casts'
import { clearMusic, fetchMusic, type QueueChange, type Repeat } from './music'
import { fetchNotes, onNotesChanged, sendNotes } from './notes'
import { onQuestsChanged, rebase, sendQuests } from './quests'
import { audience, rollToOf, type RollAs, type RollTo } from './rollTo'
import type { Who } from './sections'
import { connection, onlineState, onOnline, syncNow } from './session'
import type { Perm, Place, RoleIcon, Stash, StorageData } from './stash'
import { shareDice } from '../dice3d'
import { catchUpAll, isBehind, takeStarted } from './time'
import { setView, viewOf, type View } from './view'

// Keeps the player's campaigns up to date: fetches what changed, sends their characters' cards and history, and pops up
// what others did. Saving the characters themselves is session.ts's job.

// ---------- this browser's choices ----------

const PREFS = 'dndb.party.prefs'
export interface PartyPrefs { /** kinds of news that don't pop up */ quiet: string[]; /** who rolls are sent to (rollTo.ts) */ rollTo: Record<string, RollTo>; /** players whose dice aren't shown rolling, as diceKey */ noDice: string[] }
let prefs: PartyPrefs = { quiet: [], rollTo: {}, noDice: [] }
try {
  const { shareRolls, ...had } = JSON.parse(localStorage.getItem(PREFS) ?? '{}') as Partial<PartyPrefs> & { shareRolls?: string[] }
  prefs = { ...prefs, ...had }
  // saved before rolls popped up: they were quiet without anyone choosing it, and the DM shared with everyone or nobody
  if (!had.rollTo) prefs = { ...prefs, quiet: prefs.quiet.filter((k) => k !== 'roll'), rollTo: Object.fromEntries((shareRolls ?? []).map((id) => [id, 'all'])) }
} catch { /* the defaults */ }

// ---------- what the pages watch ----------

/** Someone else's roll in a campaign, for showing their dice. */
export interface OthersRoll { campaign: string; who: string; data: NonNullable<PartyEvent['data']> }
/** A player in a campaign, by their `folder`, or its DM without one. */
export const diceKey = (campaign: string, folder?: string) => `${campaign}/${folder ?? 'dm'}`
/** The rolls to show from what's new, oldest first. One kept to some people isn't shown rolling, even to them, and nor is one from a while ago. */
export const rollsToShow = (c: Campaign, fresh: PartyEvent[], noDice: string[], now = Date.now()): OthersRoll[] => fresh.toReversed().flatMap((e) =>
  e.kind === 'roll' && !e.mine && !e.private && e.data && now - Date.parse(e.at) < 60000 && !noDice.includes(diceKey(c.id, c.members.find((m) => m.character === e.character)?.folder)) ? [{ campaign: c.id, who: subject(e), data: e.data }] : [])

export interface PartyState { prefs: PartyPrefs; error: string; /** this Supabase project hasn't got campaigns yet */ missing: boolean }
let state: PartyState = { prefs, error: '', missing: false }
const subs = new Set<() => void>()
const set = (p: Partial<PartyState>) => { state = { ...state, ...p }; subs.forEach((f) => f()) }
export const useParty = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => state)
export function setPrefs(p: Partial<PartyPrefs>) { prefs = { ...prefs, ...p }; localStorage.setItem(PREFS, JSON.stringify(prefs)); set({ prefs }) }

/** History kinds, grouped as the filters and pop-up switches show them. */
export const NEWS: { id: string; name: string; kinds: string[] }[] = [
  { id: 'hp', name: 'Damage & healing', kinds: ['damage', 'heal', 'temp', 'death'] },
  { id: 'cond', name: 'Conditions & effects', kinds: ['add', 'remove', 'cast'] },
  { id: 'items', name: 'Items & gold', kinds: ['item', 'gold', 'base'] },
  { id: 'time', name: 'Party time & rests', kinds: ['time', 'group'] },
  { id: 'quest', name: 'Party quests', kinds: ['quest'] },
  { id: 'dm', name: 'DM changes', kinds: ['dm', 'rules'] },
  { id: 'party', name: 'Joining, roles & homebrew', kinds: ['join', 'leave', 'role', 'homebrew'] },
  { id: 'roll', name: 'Rolls', kinds: ['roll'] },
]
/** Who an entry is about: the character, and the DM too when it was their doing. */
export const subject = (e: PartyEvent) => (e.name ? ((['dm', 'leave', 'role'].includes(e.kind) || e.text.startsWith('Was given')) && !(e.mine && e.about_me) ? `${e.name} (by ${e.who})` : e.name) : e.who)
export const newsOf = (kind: string) => NEWS.find((n) => n.kinds.includes(kind))?.id ?? 'party'
export const unread = (c: Campaign) => c.events.filter((e) => e.id > c.seen && !e.mine && newsOf(e.kind) !== 'roll')
export const markSeen = (id: string) => {
  const c = campaigns().campaigns.find((x) => x.id === id), last = c?.events[0]?.id ?? 0
  if (c && last > c.seen) setCampaigns({ campaigns: campaigns().campaigns.map((x) => (x.id === id ? { ...x, seen: last } : x)) })
}

// ---------- errors in words ----------

const WORDS: [RegExp, string][] = [
  [/bad_invite/, "That invite code isn't right. The DM may have made a new one."],
  [/already_in_campaign/, 'That character is already in a campaign. Take it out of that one first.'],
  [/campaign_full/, 'That campaign is full (20 characters).'],
  [/too_many_campaigns/, 'You can run up to 10 campaigns. Delete one first.'],
  [/too_much_homebrew/, 'This campaign has as much homebrew as it can hold (300 entries).'],
  [/\bgone\b/, 'Someone else just took or moved that.'],
  [/no_permission/, "Your roles in this campaign don't allow that."],
  [/out_of_reach/, "That's out of reach right now."],
  [/not_enough/, "There isn't that much there any more."],
  [/already_offered/, "You've already offered that to someone. Take that offer back first."],
  [/gifts_full/, 'You have 50 offers waiting for an answer. Take some back first.'],
  [/unidentified_full/, "That's as many unidentified items as can be kept (300)."],
  [/loot_full/, "That's as much loot as can be kept (50 lists, with 200 things in each)."],
  [/party_full/, 'The party inventory is full (500 things). Take something out first.'],
  [/too_many\b/, 'You can have up to 20 of these.'],
  [/cant_concentrate/, "You can't concentrate right now, so it wasn't cast."],
  [/casts_full/, 'Too many casts are waiting for people to open their sheets. End some first.'],
  [/not_with_party/, "You've split off, so the main party's clock isn't yours to move."],
  [/main_empty/, 'Someone has to stay in the main party.'],
  [/later_clock/, "Their clock is further on than the one they'd join. Let time pass there first, or bring the whole group back and set the time."],
  [/group_gone/, 'That group is back with the party.'],
  [/time_moved/, 'Party time moved just before you pressed that. Check the clock, and press again if it still needs to move.'],
  [/time_off/, "Party time isn't on."],
  [/\bresting\b/, 'A rest is already being taken there. Finish it or call it off first.'],
  [/\bfighting\b/, 'Turn-based mode is on there. End it first.'],
  [/fight_over/, "Turn-based mode is over, or they're no longer in it."],
  [/fight_full/, 'The tracker is full (80).'],
  [/roll_settled/, "What that roll brought has been dealt with already."],
  [/too_late/, "It's too late to undo that. The DM still can."],
  [/kept_in/, 'The DM put you in, and lets you out.'],
  [/food_gone/, "Someone else took some of the party's food you picked. Pick again."],
  [/rest_going/, 'The rest has already started.'],
  [/rest_over/, 'That rest is over, or was called off.'],
  [/nobody_rests/, 'Nobody has accepted the rest yet.'],
  [/songs_full/, 'A playlist can hold 500 songs.'],
  [/playlists_full/, 'There can be up to 50 playlists. Delete one first.'],
  [/playlist_changed/, 'Someone else just changed that playlist. Look at it again, then make your change.'],
  [/song_over/, 'That song has just ended.'],
  [/queue_full/, 'The queue can hold 100 songs.'],
  [/playlist_empty/, 'That playlist is empty.'],
  [/quests_full/, 'The party has as many quests as it can hold (200). Remove an old one first.'],
  [/notes_full/, "That's as many notes as can be kept (500). Remove one first."],
  [/newer_format/, 'This page is out of date. Refresh it first.'],
  [/not_allowed/, "Part of that is in a section the player keeps to themselves, so it wasn't saved."],
  [/not_found/, "That's no longer there, or isn't yours to change."],
  [/only_looking/, "You're only looking at this as a player. Go back to DM mode to change it."],
  [/offline/, "You're offline. Try again when you're connected."],
]
export const sayError = (e: unknown) => { const m = (e as Error).message; return WORDS.find(([re]) => re.test(m))?.[1] ?? m }

async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const c = await connection()
  if (!c) throw new Error('Sign in first.')
  return c.rpc<T>(fn, args)
}
/** Something the player asked for: errors are shown to them, and the result is fetched straight away. */
export async function act<T>(fn: string, args: Record<string, unknown>, changes?: string): Promise<T> {
  if (looking) throw new Error(sayError(new Error('only_looking')))
  try { const r = await call<T>(fn, args); if (changes) refetch.add(changes); await refresh(); return r } catch (e) {
    void refresh() // it may have been refused because something changed meanwhile
    throw new Error(sayError(e))
  }
}

// ---------- keeping up to date ----------

/** campaigns whose homebrew this player just changed: waiting entries don't change the campaign's version */
const refetch = new Set<string>()
let running: Promise<void> | null = null, again = false
export function refresh(): Promise<void> {
  if (running) { again = true; return running }
  running = (async () => {
    try { do { again = false; await once() } while (again); if (state.error) set({ error: '' }) }
    catch (e) {
      const m = (e as Error).message
      if (/could not find the function|PGRST202/i.test(m)) set({ missing: true })
      else if (!/offline|signed_out/.test(m)) set({ error: m })
    } finally { running = null }
  })()
  return running
}

async function once() {
  const user = onlineState().user?.id
  if (!user || !(await connection())) return
  if (campaigns().user !== user) setCampaigns({ user, campaigns: [], byChar: {}, ids: {} })
  const had = campaigns().campaigns
  const rows = await call<Campaign[]>('party_state', { p_since: Object.fromEntries(had.map((c) => [c.id, c.events[0]?.id ?? 0])) })
  const news: PartyEvent[] = [], next: Campaign[] = [], rolls: OthersRoll[] = []
  for (const r of rows) {
    const old = had.find((c) => c.id === r.id)
    let full = old?.full
    if (!full || refetch.delete(r.id) || full.version !== r.version || r.waiting || full.homebrew.some((h) => h.mine && h.status === 'waiting')) {
      const f = await call<{ rules: CampaignRules; homebrew: CampaignHomebrew[]; version: number } | null>('get_campaign', { p_id: r.id })
      if (!f) continue // removed from it a moment ago
      const fresh = { version: f.version, rules: f.rules, homebrew: f.homebrew }
      if (!full || JSON.stringify(full) !== JSON.stringify(fresh)) full = fresh
    }
    let things = old?.things
    if (r.stash !== undefined && things?.version !== r.stash) things = (await call<Stash | null>('get_party_stash', { p_campaign: r.id })) ?? undefined
    let board = old?.board
    if (r.quests !== undefined && board?.version !== r.quests) { board = (await call<Campaign['board'] | null>('get_party_quests', { p_campaign: r.id })) ?? undefined; if (board) rebase(r.id, board) }
    const tunes = r.music === undefined ? undefined : await fetchMusic(call, { ...r, things }, old?.tunes)
    if (old) {
      const fresh = r.events.filter((e) => !e.mine)
      news.push(...fresh)
      rolls.push(...rollsToShow(r, fresh, prefs.noDice))
    }
    const events = [...r.events, ...(old?.events ?? [])].slice(0, 300)
    // someone who has just joined starts from now
    // the time left to answer a rest is by this computer's clock from when it was first seen
    const rests = r.rests?.map(({ left, ...x }): PartyRestNow => ({ ...x, left: 0, until: old?.rests?.find((o) => o.id === x.id)?.until ?? Date.now() + left * 1000 }))
    next.push({ ...r, ...(rests ? { rests } : {}), full, things, board, tunes, events, seen: old?.seen ?? events[0]?.id ?? 0 })
  }
  if (onlineState().user?.id !== user) return
  const links = onlineState().links?.chars ?? {}, byChar: Record<string, string> = {}, ids: Record<string, string> = {}
  for (const c of next) for (const m of c.members) if (m.mine) { const local = Object.keys(links).find((k) => links[k].id === m.character); if (local) { byChar[local] = c.id; ids[local] = m.character } }
  const now = campaigns()
  // what was looked at while this was being fetched stays looked at
  for (const c of next) c.seen = Math.max(c.seen, now.campaigns.find((x) => x.id === c.id)?.seen ?? 0)
  if (JSON.stringify([next, byChar, ids]) !== JSON.stringify([now.campaigns, now.byChar, now.ids])) setCampaigns({ user, campaigns: next, byChar, ids })
  if (rolls.length) window.dispatchEvent(new CustomEvent('dnd-others-roll', { detail: rolls }))
  const show = news.filter((e) => !prefs.quiet.includes(newsOf(e.kind)))
  notify(show.map((e) => { const kind = newsOf(e.kind), who = subject(e); return { id: `e${e.id}`, tray: 'party', kind, who, text: e.text, result: e.data?.result, event: e, group: kind === 'roll' ? `roll:${who}` : kind } }))
  // someone changed the player's character: fetch it now rather than at the next save
  if (news.some((e) => ['dm', 'item', 'gold'].includes(e.kind) && e.about_me)) void syncNow()
  listenTo(next.map((c) => c.id))
  await refreshViews(next)
  // another of the player's devices may have caught the character up already
  await goOnRests(next)
  if (isBehind()) await syncNow()
  do await takeCasts(call); while (await catchUpAll())
  // not waited for: they look for news themselves, which comes after this
  for (const char of takeStarted()) void turnStarted(char, registryFor(char))
  await takeGifts(call)
  await takeIdentified(call)
  await sendQuests(call)
  for (const c of next) if (c.is_dm) await fetchNotes(call, c)
  await sendNotes(call)
  await publishCards()
  await sendHistory()
}

const listening = new Map<string, () => void>(), live = new Set<string>()
async function listenTo(ids: string[]) {
  const c = await connection()
  for (const [id, stop] of listening) if (!c || !ids.includes(id)) { stop(); listening.delete(id); live.delete(id) }
  if (c) for (const id of ids) if (!listening.has(id)) listening.set(id, c.listen(id, () => soon(250), (on) => { if (on) live.add(id); else live.delete(id) }))
}

/** Once everyone who rests is ready, and the time to answer is up for anyone who hasn't, a rest is taken without anyone pressing. */
async function goOnRests(list: Campaign[]) {
  for (const c of list) for (const r of c.rests ?? []) {
    const mine = r.mine || c.is_dm || r.answers.some((a) => c.members.some((m) => m.mine && m.character === a.character))
    if (!mine || r.hourly || r.done || !r.answers.some((a) => a.state === 'yes') || r.answers.some((a) => a.state === 'yes' && !a.ready)) continue
    const wait = r.answers.some((a) => a.state === 'asked') ? r.until! - Date.now() : 0
    if (wait > 0) { soon(wait + 700); continue }
    try { await call('go_on_rest', { p_rest: r.id, p_from: 0, p_hours: null, p_auto: true }); again = true } catch { /* it's tried again at the next look */ }
  }
}

const published = new Map<string, string>()
/** Send each of the player's campaign characters' cards, once the save it's worked out from is online. */
async function publishCards() {
  const { links } = onlineState(), { byChar, campaigns: cs } = campaigns(), std = getStandard()
  for (const [local, campaign] of Object.entries(byChar)) {
    const l = links?.chars[local], char = getStored<Character[]>('chars', []).find((c) => c.id === local), full = cs.find((c) => c.id === campaign)?.full
    if (!l?.version || !char || !full) continue
    const rules = std && !char.ownRules ? pick(std, 'rules') : null
    let card
    try { card = cardOf(char, registryFor(local)) } catch { continue } // a sheet that can't be worked out has no card
    // the others are told to look again when the card is sent, so also when only what's beside it has changed
    const text = JSON.stringify([card, rules, char.currency, char.portrait])
    if (published.get(l.id) === text) continue
    await call('publish_card', { p_character: l.id, p_version: l.version, p_card: card, p_rules: rules })
    published.set(l.id, text)
  }
}

// ---------- the party's history ----------

interface Queued { campaign: string; /** null = the DM's own */ character: string | null; entry: Pick<LogEntry, 'kind' | 'text' | 'time' | 'result' | 'detail'> & { natural?: number; /** the dice and their look (engine/diceShare.ts) */ dice?: unknown; /** only these players, and the DM */ to?: string[] } }
const QUEUE = 'dndb.party.queue'
const queue = (): Queued[] => { try { return JSON.parse(localStorage.getItem(QUEUE) ?? '[]') } catch { return [] } }
const setQueue = (q: Queued[]) => { if (q.length) localStorage.setItem(QUEUE, JSON.stringify(q.slice(-200))); else localStorage.removeItem(QUEUE) }
const brief = ({ kind, text, time, result, detail }: LogEntry): Queued['entry'] => ({ kind, text, time, result, detail })

function record(items: Queued[], wait = 1200) { if (items.length) { setQueue([...queue(), ...items]); soon(wait) } }

async function sendHistory() {
  for (;;) {
    const q = queue(), first = q[0]
    if (!first) return
    const batch = q.filter((x) => x.campaign === first.campaign && x.character === first.character).slice(0, 50)
    try { await call('add_events', { p_campaign: first.campaign, p_character: first.character, p_events: batch.map((x) => x.entry) }) }
    catch (e) { if (/offline|signed_out/.test((e as Error).message)) throw e } // refused, such as after leaving: let it go
    const sent = new Set(batch.map((x) => JSON.stringify(x)))
    setQueue(queue().filter((x) => !sent.has(JSON.stringify(x))))
  }
}

/** Who rolls made on the page that's open are sent as. */
let rollAs: RollAs | null = null
export const setRollAs = (as: RollAs | null) => { rollAs = as }

/** Whether the page on screen is a campaign the DM is viewing as another player: nothing is changed from there. */
let looking = false
export const setLooking = (on: boolean) => { looking = on }

const visibility = (campaign: string) => call<View['sees']>('party_visibility', { p_campaign: campaign })
/** DM only: see the campaign as one of its players (by a member's `folder`), or as the DM again with null. */
export async function viewAs(campaign: string, player: string | null) {
  if (!player) { setView(campaign, null); return }
  try { setView(campaign, { player, sees: await visibility(campaign) }) } catch (e) {
    throw new Error(/could not find the function|PGRST202/i.test((e as Error).message) ? "The site's database hasn't had the update this needs yet." : sayError(e))
  }
}
/** Players can change what others see while the DM is viewing as one of them. */
async function refreshViews(list: Campaign[]) {
  for (const c of list) {
    const v = viewOf(c.id)
    if (!v) continue
    if (!c.is_dm || !c.members.some((m) => m.folder === v.player)) { setView(c.id, null); continue }
    try {
      const sees = await visibility(c.id)
      if (viewOf(c.id) === v && JSON.stringify(sees) !== JSON.stringify(v.sees)) setView(c.id, { ...v, sees })
    } catch { /* it's asked for again next time */ }
  }
}

let timer: ReturnType<typeof setTimeout> | undefined, due = 0
function soon(ms: number) {
  const at = Date.now() + ms
  if (due && due <= at) return
  clearTimeout(timer); due = at
  timer = setTimeout(() => { due = 0; void refresh() }, ms)
}

/** Called once, when the app opens. */
export function startParty() {
  onQuestsChanged(() => soon(0))
  onNotesChanged(() => soon(0))
  onIdentified(() => soon(500))
  let last = ''
  onOnline(() => {
    const o = onlineState(), key = `${o.phase}|${o.user?.id}|${JSON.stringify(o.links?.chars ?? {})}`
    if (key === last) return
    last = key
    if (o.phase === 'in') soon(100)
    else if (o.phase === 'out') void listenTo([])
  })
  onStandard(() => soon(2500))
  window.addEventListener('dnd-history-entry', (e) => {
    const { id, entries } = (e as CustomEvent<{ id: string; entries: LogEntry[] }>).detail
    const { byChar } = campaigns(), l = onlineState().links?.chars[id]
    // rolls go on their own, below, to whoever they're for
    if (byChar[id] && l) record(entries.filter((x) => x.kind !== 'roll').map((x) => ({ campaign: byChar[id], character: l.id, entry: brief(x) })).reverse())
  })
  window.addEventListener('dnd-roll', (e) => {
    const as = rollAs, c = as && campaigns().campaigns.find((x) => x.id === as.campaign), to = c && audience(c, rollToOf(prefs.rollTo, as!))
    if (!as || !to) return
    const r = (e as CustomEvent<RollResult>).detail
    record([{ ...as, entry: { kind: 'roll', text: r.label || r.expr, time: Date.now(), result: r.total, detail: `${r.expr}\n${r.detail}`, natural: r.natural, dice: 'to' in to ? undefined : shareDice(r), ...to } }], 200)
  })
  window.addEventListener('focus', () => soon(0))
  window.addEventListener('online', () => soon(500))
  // live updates say when to look; without them, look often
  let ticks = 0
  setInterval(() => { ticks++; if (!document.hidden && onlineState().phase === 'in' && campaigns().campaigns.length && (ticks % 4 === 0 || campaigns().campaigns.some((c) => !live.has(c.id)))) soon(0) }, 15_000)
}

// ---------- what the pages do ----------

export const createCampaign = async (name: string) => {
  const id = await act<string>('create_campaign', { p_name: name })
  return id
}
export const saveCampaign = (id: string, name: string, rules: CampaignRules) => act<void>('update_campaign', { p_id: id, p_name: name, p_rules: rules })
export const newInvite = (id: string) => act<string>('new_invite', { p_id: id })
export const deleteCampaign = async (id: string) => { if (!looking) await clearMusic(id); await act<void>('delete_campaign', { p_id: id }) }
export const findCampaign = async (code: string) => {
  let r: { id: string; name: string; dm: string; mine: boolean; /** main and side quests are the party's only */ party_quests?: boolean } | null
  try { r = await call('find_campaign', { p_code: code }) } catch (e) { throw new Error(sayError(e)) }
  if (!r) throw new Error(sayError(new Error('bad_invite')))
  return r
}
/** `online`: the character's online id. */
export const joinCampaign = (code: string, online: string) => act<string>('join_campaign', { p_code: code, p_character: online })
export const leaveCampaign = (online: string) => act<void>('leave_campaign', { p_character: online })
export const setVisibility = (online: string, v: Record<string, Who>) => act<void>('set_visibility', { p_character: online, p_visibility: v })
export const submitHomebrew = (campaign: string, e: HomebrewEntry) => act<void>('submit_homebrew', { p_campaign: campaign, p_key: e.key, p_kind: e.kind, p_name: e.name, p_text: e.text }, campaign)
/** Several at once, such as a template's. Those before one that's refused are still added. */
export async function submitAll(campaign: string, entries: Omit<HomebrewEntry, 'file'>[]) {
  if (looking) throw new Error(sayError(new Error('only_looking')))
  try { for (const e of entries) await call<void>('submit_homebrew', { p_campaign: campaign, p_key: e.key, p_kind: e.kind, p_name: e.name, p_text: e.text }) }
  catch (e) { throw new Error(sayError(e)) }
  finally { refetch.add(campaign); await refresh() }
}
export const decideHomebrew = (campaign: string, id: string, ok: boolean, note = '') => act<void>('decide_homebrew', { p_id: id, p_ok: ok, p_note: note }, campaign)
export const removeHomebrew = (campaign: string, id: string) => act<void>('remove_homebrew', { p_id: id }, campaign)

// ---------- the party's things ----------

/** A step that changes the player's own character too: it's saved first, and fetched again after. */
async function withSheet(fn: () => Promise<void>) {
  await syncNow()
  await fn()
  await syncNow()
}
/** `name` is for the history, and `stack` puts it with others exactly like it. */
export interface Thing { name: string; stack: boolean }
export const addPartyItems = (campaign: string, items: InventoryEntry[], to: Place, t: Thing) => act<void>('party_add', { p_campaign: campaign, p_items: items, p_to: to, p_name: t.name, p_stack: t.stack })
/** `qty` null: all of it. `character`: its online id. */
export const giveItem = (character: string, uid: string, qty: number | null, to: Place, t: Thing) =>
  withSheet(() => act<void>('party_give', { p_character: character, p_uid: uid, p_qty: qty, p_to: to, p_name: t.name, p_stack: t.stack, p_format: FORMAT }))
export const takeItem = (item: string, character: string, qty: number | null, t: Thing) =>
  withSheet(() => act<void>('party_take', { p_item: item, p_character: character, p_qty: qty, p_name: t.name, p_stack: t.stack, p_format: FORMAT }))
export const moveItem = (item: string, qty: number | null, to: Place, t: Thing) => act<void>('party_move', { p_item: item, p_qty: qty, p_to: to, p_name: t.name, p_stack: t.stack })
export const removeItem = (item: string, qty: number | null, name: string) => act<void>('party_remove', { p_item: item, p_qty: qty, p_name: name })

type Coins = Record<string, number>
export type GoldFrom = Place | { new: true } | { character: string }
export type GoldTo = { coins: Coins } & (Place | { character: string } | { spent: true })
export const moveGold = (campaign: string, from: GoldFrom, to: GoldTo[]) => withSheet(() => act<void>('party_gold', { p_campaign: campaign, p_from: from, p_to: to, p_format: FORMAT }))

/** The offer being sent, so pressing again after a lost reply doesn't offer it twice. */
let offering: { what: string; id: string } | null = null
/** Offer something to another character in the campaign. Both by online id. It stays here until they accept. */
export async function offerGift(character: string, to: string, what: { uid: string; qty: number | null } | { coins: Coins }, t: Thing) {
  const key = JSON.stringify([character, to, what])
  if (offering?.what !== key) offering = { what: key, id: crypto.randomUUID() }
  await syncNow()
  await act<void>('send_gift', { p_id: offering.id, p_character: character, p_to: to, p_uid: 'uid' in what ? what.uid : null, p_qty: 'uid' in what ? what.qty : null,
    p_coins: 'coins' in what ? what.coins : null, p_name: t.name, p_stack: t.stack, p_format: FORMAT })
  offering = null
}
/** False if there was nothing to take: the giver withdrew it, or no longer has it as it was offered. */
export async function acceptGift(id: string) {
  let said = ''
  await withSheet(async () => { said = await act<string>('answer_gift', { p_gift: id, p_answer: 'accept', p_format: FORMAT }) })
  return said === 'done'
}
export const declineGift = (id: string) => act<string>('answer_gift', { p_gift: id, p_answer: 'decline', p_format: FORMAT })
export const withdrawGift = (id: string) => act<string>('answer_gift', { p_gift: id, p_answer: 'withdraw', p_format: FORMAT })
export const setGiftFrom = (character: string, from: Record<string, GiftFrom>) => act<void>('set_gift_from', { p_character: character, p_from: from })

export const saveBase = (campaign: string, id: string | null, name: string, reachable: boolean, data?: Omit<StorageData, 'pic' | 'sheet'> & { [K in 'pic' | 'sheet']?: StorageData[K] | null }) => act<void>('save_base', { p_campaign: campaign, p_id: id, p_name: name, p_reachable: reachable, ...(data && { p_data: data }) })
export const setBaseHp = (campaign: string, id: string, hp: number) => act<void>('set_base_hp', { p_campaign: campaign, p_id: id, p_hp: hp })
export const deleteBase = (campaign: string, id: string) => act<void>('delete_base', { p_campaign: campaign, p_id: id })

/** Hand out a completed quest's rewards, each share at once. False if someone else just changed the quest, or did it. */
export interface RewardGive { /** nobody: the party's share */ character?: string; coins?: Coins; items?: ({ items: InventoryEntry[] } & Thing)[] }
export async function giveRewards(campaign: string, quest: string, version: number, gives: RewardGive[], to: Place) {
  let said = ''
  await withSheet(async () => { said = await act<string>('give_rewards', { p_campaign: campaign, p_quest: quest, p_base: version, p_gives: gives, p_to: to, p_format: FORMAT }) })
  return said === 'done'
}

// ---------- loot and custom items ----------

/** `id` is made up here, for a new list. */
export const saveLoot = (campaign: string, id: string, name: string, shown: boolean) => act<void>('save_loot', { p_campaign: campaign, p_id: id, p_name: name, p_shown: shown })
export const deleteLoot = (id: string) => act<void>('delete_loot', { p_id: id })
export const addLoot = (id: string, items: InventoryEntry[] | null, coins: Coins | null, stack = false) => act<void>('loot_add', { p_id: id, p_items: items, p_coins: coins, p_stack: stack })
export const removeLoot = (id: string, uid: string | null, qty: number | null, coins: Coins | null) => act<void>('loot_remove', { p_id: id, p_uid: uid, p_qty: qty, p_coins: coins })
/** One thing, or coins, to a character (by online id) or into the party inventory. */
export const giveLoot = (id: string, what: { uid: string; qty: number | null } | { coins: Coins }, to: Place | { character: string }, t: Thing) =>
  withSheet(() => act<void>('loot_give', { p_id: id, p_uid: 'uid' in what ? what.uid : null, p_qty: 'uid' in what ? what.qty : null, p_coins: 'coins' in what ? what.coins : null, p_to: to, p_name: t.name, p_stack: t.stack, p_format: FORMAT }))
export const giveAllLoot = (id: string, to: Place) => act<void>('loot_give_all', { p_id: id, p_to: to })
/** Change a custom item, or swap it for a proper one, wherever it's kept. */
export const editCustom = (campaign: string, custom: string, to: { custom: ItemDef } | { itemId: string; variant?: string; baseId?: string }) =>
  withSheet(() => act<void>('edit_custom', { p_campaign: campaign, p_custom: custom, p_new: to, p_format: FORMAT }))
export interface CustomKept { custom: ItemDef; /** who has it, or the loot list it's in */ places: string[] }
export const listCustoms = async (campaign: string) => { try { return await call<CustomKept[]>('list_customs', { p_campaign: campaign }) } catch (e) { throw new Error(sayError(e)) } }

/** The DM only: what an unidentified item (by its `unid.id`) really is. Null leaves it open. */
export const setUnidentified = (campaign: string, id: string, real: RealItem | null, name = '') => act<void>('set_unidentified', { p_campaign: campaign, p_id: id, p_item: real, p_name: name })
/** The DM only: turn it into what it is, at once. `character` by its online id, or null for the party's things and loot. */
export const identifyItem = (campaign: string, character: string | null, uid: string, name: string) =>
  withSheet(() => act<void>('identify_item', { p_campaign: campaign, p_character: character, p_uid: uid, p_name: name, p_format: FORMAT }))

/** What the pieces of this with this mark really are (engine/odd.ts), and the entry they are now. Null when they're what they look like. */
export async function revealItem(campaign: string, character: string | null, uid: string, mark: string, one: boolean, name: string): Promise<InventoryEntry | null> {
  let now: InventoryEntry | null = null
  await withSheet(async () => { now = await act<InventoryEntry | null>('reveal_item', { p_campaign: campaign, p_character: character, p_uid: uid, p_tag: mark, p_one: one, p_name: name, p_format: FORMAT }) })
  return now
}
/** Before a piece of something on a sheet is used: whether the one that comes to hand is really something else. `reg` is the sheet's. */
export async function findOut(reg: Registry, e: InventoryEntry): Promise<InventoryEntry | null> {
  const at = reg.party, mark = drawn(e), c = at && campaigns().campaigns.find((x) => x.id === at.campaign)
  // a database without the update has nothing to say
  return mark && c?.things ? revealItem(c.id, at!.character, e.uid, mark, true, itemOf(reg, e)?.name ?? '').catch((err: Error) => { if (/hasn't had the update|could not find the function|PGRST202/i.test(err.message)) return null; throw err }) : null
}

export const saveRole = (campaign: string, id: string | null, name: string, perms: Perm[]) => act<void>('save_role', { p_campaign: campaign, p_id: id, p_name: name, p_perms: perms })
export const setRoleIcon = (campaign: string, id: string, icon: RoleIcon | null) => act<void>('set_role_icon', { p_campaign: campaign, p_id: id, p_icon: icon })
export const deleteRole = (campaign: string, id: string) => act<void>('delete_role', { p_campaign: campaign, p_id: id })
export const assignRole = (role: string, character: string, on: boolean) => act<void>('assign_role', { p_role: role, p_character: character, p_on: on })
/** Everyone and the starting roles allow again what they do in a new campaign. */
export const resetRoles = (campaign: string) => act<void>('reset_roles', { p_campaign: campaign })

// ---------- party time and quests ----------

/** DM only. Starting it: what the clock says, and the adventure's first day. While it's on, only that day changes. */
export const savePartyTime = (campaign: string, on: boolean, clock: number, start: { year: number; month: number; day: number } | null) =>
  act<void>('save_party_time', { p_campaign: campaign, p_on: on, p_clock: clock, p_start: start })

/** The move being tried, so pressing again after a lost connection doesn't move time twice. */
let trying: { what: string; id: string } | null = null
/** Let `seconds` pass, or `set` the clock to them, for a group or the main party (null). */
export async function moveTime(campaign: string, group: string | null, kind: 'pass' | 'set', seconds: number) {
  const from = campaigns().campaigns.find((c) => c.id === campaign)?.time?.step ?? 0, what = JSON.stringify([campaign, group, from, kind, seconds])
  if (trying?.what !== what) trying = { what, id: crypto.randomUUID() }
  await act<void>('move_party_time', { p_campaign: campaign, p_id: trying.id, p_from: from, p_kind: kind, p_seconds: Math.round(seconds), p_rest: null, ...(group ? { p_group: group } : {}) })
  trying = null
}
/** Start a group. Players bring their own characters and `ask` the others; the DM picks anyone. All by online id. */
export const splitOff = (campaign: string, characters: string[], name: string, ask: string[]) => act<string>('split_off', { p_campaign: campaign, p_characters: characters, p_name: name, p_ask: ask })
/** Ask others to go along with a group. The DM moves them there straight away, or to the main party (null). */
export const askAlong = (campaign: string, group: string | null, characters: string[]) => act<void>('ask_along', { p_campaign: campaign, p_group: group, p_characters: characters })
export const answerAlong = (ask: string, yes: boolean) => act<void>('answer_along', { p_ask: ask, p_yes: yes })
/** Ask to rejoin the main party, or stop asking. With both clocks the same, the group is back at once. */
export const askRejoin = (campaign: string, group: string, on: boolean) => act<void>('ask_rejoin', { p_campaign: campaign, p_group: group, p_on: on })
/** Bring a group back and set the clock for everyone. `count`: the time in between goes by for whoever that puts forward. `from`: the step the clocks shown were from. */
export const rejoinParty = (campaign: string, group: string, from: number, clock: number, count: boolean) =>
  act<void>('rejoin_party', { p_campaign: campaign, p_group: group, p_from: from, p_clock: Math.round(clock), p_count: count })
export interface RestAsk { kind: RestKind | 'downtime'; hours: number; /** an hour or more at a time */ hourly: boolean; /** food is provided */ fed: boolean
  /** split groups to bring back for it, the time it is then, and whether the time between goes by */ groups?: string[]; clock?: number; count?: boolean }
/** Ask a group, or the main party (null), to rest. */
export async function startRest(campaign: string, group: string | null, r: RestAsk) {
  const from = campaigns().campaigns.find((c) => c.id === campaign)?.time?.step ?? 0, what = JSON.stringify([campaign, group, from, r])
  if (trying?.what !== what) trying = { what, id: crypto.randomUUID() }
  const back = r.groups?.length ? { p_groups: r.groups, p_from: from, p_clock: Math.round(r.clock ?? 0), p_count: r.count ?? true } : {}
  await act<void>('start_rest', { p_campaign: campaign, p_id: trying.id, p_group: group, p_kind: r.kind, p_hours: r.hours, p_hourly: r.hourly, p_fed: r.fed, ...back })
  trying = null
}
export const answerRest = (rest: string, character: string, yes: boolean) => act<void>('answer_rest', { p_rest: rest, p_character: character, p_yes: yes })
/** Ready, with what they picked and the party food they eat; or with null, not ready after all. */
export const readyRest = (rest: string, character: string, plan: SentPlan | DowntimePlan | null, food: { item: string; uid: string; n: number }[] = []) =>
  act<void>('ready_rest', { p_rest: rest, p_character: character, p_ready: !!plan, p_plan: plan, p_food: food.length ? food : null })
/** Take the rest, or `hours` more of it when it goes hour by hour (null = to its end). `from`: how far it was. */
export const goOnRest = (rest: string, from: number, hours: number | null) => act<void>('go_on_rest', { p_rest: rest, p_from: from, p_hours: hours })
export const extendRest = (rest: string, extra: number) => act<void>('extend_rest', { p_rest: rest, p_extra: extra })
/** Call it off, or once hours have gone by, break it off there. */
export const stopRest = (rest: string) => act<void>('stop_rest', { p_rest: rest })
export const saveCampaignSettings = (campaign: string, settings: NonNullable<Campaign['settings']>) => act<void>('save_campaign_settings', { p_campaign: campaign, p_settings: settings })
/** After a player answers a party rest: the time after it goes on. */
export const carryOn = async () => { await catchUpAll(); await refresh() }

// ---------- casting on each other ----------

/** Cast something on characters in the campaign (by their online ids). `caster` is the player's character here, or null
 * for the DM. `id` is the same when trying again, so something that did get through isn't cast twice. */
export async function castOn(campaign: string, caster: string | null, to: string[], what: CastWhat, concentration: boolean, id: string) {
  const group = concentration ? crypto.randomUUID() : id, back = caster && concentration ? castLocally(caster, group, what) : undefined
  try {
    // the database checks the saved sheet is concentrating on this, and ends it when it no longer is
    if (back) await syncNow()
    await act<void>('send_casts', { p_campaign: campaign, p_caster: caster && campaigns().ids[caster], p_group: group, p_to: to, p_what: what, p_concentration: concentration, p_format: FORMAT })
  } catch (e) { back?.(); throw e }
}
/** End a cast on one character (its online id) or everyone. */
export async function endCast(group: string, target: string | null = null) {
  const others = target && campaigns().campaigns.some((c) => c.casts?.some((x) => x.group === group && x.to !== target))
  await act<void>('end_casts', { p_group: group, p_target: target })
  if (!others) stopLocally(group)
}
/** A character's turn starts: what it gave others until then (Help) ends. By its id in this browser. */
export async function turnStarted(char: string, reg: Registry) {
  const me = campaigns().ids[char], c = campaigns().campaigns.find((x) => x.id === campaigns().byChar[char])
  const over = (c?.casts ?? []).filter((x) => x.mine && x.from === me && x.what.effect && effectDef(reg, x.what.effect)?.untilCasterTurn)
  // if this doesn't get through, its rounds run out on their sheet
  for (const g of new Set(over.map((x) => x.group))) try { await endCast(g) } catch { /* as above */ }
}
export const acceptCast = async (cast: string) => { try { await takeCasts(call, cast) } catch (e) { throw new Error(sayError(e)) } }
export const declineCast = (cast: string) => act<boolean>('answer_cast', { p_cast: cast, p_answer: 'decline', p_device: null })
export async function undoCastOn(cast: string) {
  takeBack(cast)
  // if this doesn't get through, the database finds out when the sheet is saved without it
  try { await call('answer_cast', { p_cast: cast, p_answer: 'undo', p_device: null }) } catch { /* as above */ }
}

// ---------- rolls the DM asks for ----------

/** Ask characters (by online id) to roll. `id` is the same when trying again, so they're asked once. */
export const askRoll = (campaign: string, id: string, ask: Required<Pick<RollAsk, 'kind' | 'what' | 'note' | 'mode' | 'show_dc' | 'half'>> & { dc: number | null; damage: RollDamage[] | null; conditions: RollCondition[] | null }, to: string[]) =>
  act<void>('ask_roll', { p_campaign: campaign, p_id: id, p_ask: ask, p_to: to })
export const answerRoll = (ask: string, character: string, a: { state: 'skipped' } | { state: 'rolled'; what: string; total: number; natural?: number; /** whatever the total */ fails?: boolean }) =>
  act<void>('answer_roll', { p_ask: ask, p_character: character, p_answer: a })
/** The player has dealt with what it brings. `got`: the conditions, in words. False if that was done already, such as on another device. */
export const settleRoll = (ask: string, character: string, took: number, got = '') => act<boolean>('settle_roll', { p_ask: ask, p_character: character, p_took: took, p_got: got })
export const clearRoll = (ask: string) => act<void>('clear_roll', { p_ask: ask })

// ---------- the jukebox ----------

/** For a player's own playlists, which aren't part of any campaign (music/own.ts). */
export const askMusic = <T,>(fn: string, args: Record<string, unknown> = {}) => call<T>(fn, args)
/** Without a song: from its first one, or any when shuffled. */
export const playMusic = (campaign: string, list: string, song?: string) => act<void>('play_music', { p_campaign: campaign, p_list: list, p_song: song ?? null })
/** `play`: the song it's about, so pressing just as it changes doesn't skip another. False if it had changed. */
export const stepMusic = (campaign: string, play: number, what: 'next' | 'prev') => act<boolean>('step_music', { p_campaign: campaign, p_play: play, p_do: what, p_secs: null })
/** It has played to its end here. Every listener's page says so, even one that's only looking, and the first to is believed. */
export async function songEnded(campaign: string, play: number, secs?: number) {
  // false when someone else said so first, and then there's a new song to fetch as well
  try { await call<boolean>('step_music', { p_campaign: campaign, p_play: play, p_do: 'ended', p_secs: secs ?? null }); await refresh() } catch { /* it's said again soon */ }
}
export const queueMusic = (campaign: string, q: QueueChange) => act<void>('queue_music', { p_campaign: campaign, p_do: q })
export const voteSong = (campaign: string, play: number, up: boolean | null) => act<void>('vote_song', { p_campaign: campaign, p_play: play, p_up: up })
export const setMusic = (campaign: string, play: number, set: { paused?: boolean; at?: number; stop?: true; repeat?: Repeat; shuffle?: boolean }) => act<void>('set_music', { p_campaign: campaign, p_play: play, p_set: set })

// ---------- turn-based mode together ----------

/** A character (by its online id) goes into turn-based mode, with those who are in it already. */
export const joinFight = (character: string) => act<void>('join_fight', { p_character: character, p_id: crypto.randomUUID() })
export const leaveFight = (entry: string) => act<void>('leave_fight', { p_entry: entry })
/** Put characters in, and start it if it isn't on. */
export const startFight = (campaign: string, group: string | null, characters: string[]) => act<void>('start_fight', { p_campaign: campaign, p_group: group, p_id: crypto.randomUUID(), p_characters: characters })
export const endFight = (fight: string) => act<void>('end_fight', { p_fight: fight })
export const addCreatures = (fight: string, list: ({ name: string; init: number | null; hp: number | null; ac: number | null; hidden: boolean } | { /** the party's own, by its storage */ base: string; init: number | null })[]) => act<void>('add_creatures', { p_fight: fight, p_creatures: list })
export const editEntry = (entry: string, set: Partial<{ name: string; init: number | null; hp: number | null; max: number | null; ac: number | null; hidden: boolean; used: boolean }>) => act<void>('edit_entry', { p_entry: entry, p_set: set })
/** `order`: everyone from first to last, after `entry` was moved. */
export const orderFight = (fight: string, entry: string, order: string[]) => act<void>('order_fight', { p_fight: fight, p_entry: entry, p_order: order })
export const beginOrder = (fight: string) => act<void>('begin_order', { p_fight: fight })
export const takeTurn = (entry: string, what: 'end' | 'hold' | 'in' | 'undo') => act<void>('take_turn', { p_entry: entry, p_do: what })
export const nextTurn = (f: { id: string; moves: number }) => act<void>('next_turn', { p_fight: f.id, p_moves: f.moves })
export const undoTurn = (f: { id: string; moves: number }) => act<void>('undo_turn', { p_fight: f.id, p_moves: f.moves })

// ---------- someone else's sheet ----------

export interface PartySheet {
  data: Omit<Character, 'id'>; version: number; format: number; rules: Record<string, unknown> | null; campaign: string
  player: string; owner: string; can_edit: boolean; hidden: string[]; pictures: Record<string, string>
}
export const getPartySheet = async (character: string) => { try { return await call<PartySheet | null>('get_party_sheet', { p_character: character }) } catch (e) { throw new Error(sayError(e)) } }
/** Undefined if it's not there any more. It fails while there's no connection, as there isn't for a moment after the page opens. */
export async function getPartyPicture(path: string) {
  const c = await connection()
  if (!c) throw new Error('offline')
  return c.download(path)
}
/** The pictures this campaign's cards have. */
export interface SentCards { credit: string; link?: string; pics: Record<string, { img: string; file: string }> | null }
export const getCardPictures = (campaign: string) => call<SentCards | null>('get_card_pictures', { p_campaign: campaign })
export const editPartySheet = (character: string, base: number, change: { set: Record<string, unknown>; unset: string[] }, summary: string, format: number) =>
  call<{ version?: number; conflict?: boolean; newer_format?: boolean }>('edit_party_sheet', { p_character: character, p_base: base, p_set: change.set, p_unset: change.unset, p_summary: summary, p_format: format })
export const publishDmCard = (character: string, version: number, card: unknown) => call<void>('publish_card', { p_character: character, p_version: version, p_card: card, p_rules: null })
