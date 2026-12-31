import { classText } from '../engine/classes'
import { effectName } from '../engine/effects'
import { useSyncExternalStore } from 'react'
import { compute } from '../engine/compute'
import { requiredRules, type CampaignRules } from '../engine/campaignRules'
import { buildRegistry } from '../engine/loader'
import type { CastWhat } from '../engine/casts'
import type { GiftFrom } from '../engine/giftPrefs'
import type { Gift } from '../engine/gifts'
import type { RestKind } from '../engine/needs'
import { clockFor, type PartyClock } from '../engine/partyTime'
import type { RestPlan } from '../engine/restPlan'
import { deadFor, isDead } from '../engine/restore'
import { settingsOf, viewFor } from '../engine/settings'
import { weaponsOn } from '../engine/itemSpells'
import type { Character, DowntimePlan, Quest, Registry } from '../engine/types'
import { getStored, type LocalFile } from '../state'
import type { CardTag } from './cardTags'
import type { Fight } from './fights'
import type { Tunes } from './music'
import type { Who } from './sections'
import { coinsAt, type Stash } from './stash'
import { cardDraw, type ShownDraw } from './draws'
import { cardAsks } from './timeAsks'
import type { Viewing } from './view'

// What this browser knows about the player's campaigns. It's kept between visits, so a character has its campaign's
// rules and homebrew while offline too. online/party.ts keeps it up to date.

export interface Card { hp: number; max: number; temp: number; ac: number; level: number; what: string; conditions: string[]; effects: string[]; dying?: string; /** seconds dead, by its clock, when that's known, and when it died: on the party's clock with party time on */ deadFor?: number; died?: number
  /** more about each of the conditions, then the effects, in the same order. Missing on older cards */
  tags?: Pick<CardTag, 'id' | 'rounds' | 'on'>[]
  /** missing on cards sent before these were added. `speed` in feet, and the scores in the rules' order */
  speed?: number; passive?: number; /** initiative bonus */ init?: number; scores?: { id: string; score: number; mod: number }[]
  /** the weapons it carries, for spells that go on one. `ids`: what they are */ weapons?: { uid: string; name: string; magic?: true; ids: string[] }[]
  /** the time it asks the party for, and the party's clock at that moment (timeAsks.ts) */
  asks?: { at: number; list: { uid: string; name: string; left: number }[] }
  /** the cards it's drawing from a deck, or has just drawn (draws.ts) */
  draw?: ShownDraw }
export interface Member { character: string; player: string; mine: boolean; name: string; folder: string; version: number; card: Card | null; visibility: Record<string, Who> | null
  /** for the player's own characters: how gifts are taken from each other player (by `folder`), when not as usual */
  gift_from?: Record<string, GiftFrom> | null
  /** party time: what the player's own characters keep to say they follow it, and the step a saved sheet has been through */
  time?: string | null; step?: number | null
  /** the group it has split off with, or null in the main party, and whether party time is further on than its saved sheet */
  group?: string | null; behind?: boolean
  /** null = hidden from this player, and missing while the database doesn't send them yet */
  coins?: Record<string, number> | null
  portrait?: { img: string; file: string } | null }
export interface PartyEvent {
  id: number; character: string | null; who: string; mine: boolean; about_me: boolean; name: string | null; kind: string; text: string
  data: { result?: number; detail?: string; /** what the d20 shows */ natural?: number; /** a roll's dice and how they look (engine/diceShare.ts) */ dice?: unknown } | null; private: boolean; at: string
  /** a private roll: the other players who see it too, by their id */ shown_to?: string[] | null
}
export interface CampaignHomebrew {
  id: string; key: string; kind: string; name: string; author: string; mine: boolean; status: 'waiting' | 'approved' | 'declined'; note: string
  /** what the campaign uses; null until it's been approved once */
  approved: string | null
  /** as last sent in: only for its author and the DM */
  text: string | null
}
/** Something cast on a character: waiting for one of the player's, or put on someone by the player. */
export interface PartyCast {
  id: string; /** shared by everyone it was cast on at once */ group: string
  to: string; /** null = the DM */ from: string | null; by: string; what: CastWhat
  concentration: boolean; status: 'waiting' | 'applied'; /** cast by this player */ mine: boolean
  /** party time's step when it was cast */ step?: number
}
/** Something offered by one character to another, still in the giver's inventory until it's accepted. */
export interface PartyGift extends Gift { id: string; /** online ids. Quest rewards are from nobody */ from: string | null; to: string; name: string
  /** it's the party's, and stays so: the other player is asked to carry it */ carry?: boolean; /** it's party gold, for them to keep */ party?: boolean; /** their share of this quest's rewards */ quest?: string | null }
/** A rest being taken together: asked for, and then hour by hour until it's done. */
export interface PartyRestNow {
  id: string; /** null = the main party */ group: string | null; kind: RestKind | 'downtime'; hours: number
  /** it goes an hour or more at a time */ hourly: boolean; /** food is provided */ fed: boolean
  /** hours so far, and hours added by interruptions */ done: number; extra: number
  /** who started it, and whether that's this player */ by: string; mine: boolean
  /** split groups asked to come back for it */ groups: string[]
  /** seconds left to answer when it was fetched, and when that is by this computer's clock */ left: number; until?: number
  answers: { character: string; state: 'asked' | 'yes' | 'no'; ready: boolean; /** only for the player's own characters */ plan?: SentPlan | DowntimePlan | null
    /** in downtime: the day their food or money runs out, if it does before the end */ lasts?: number | null }[]
}
/** A check or save the DM asks for. Players only get their own characters' answers. */
export interface RollAsk {
  id: string; kind: 'save' | 'check'; /** what can be rolled for it, by roll key ('save.dex', 'skill.stealth') */ what: { key: string; name: string }[]
  note: string; mode: 'normal' | 'advantage' | 'disadvantage'
  /** left out for players while it's hidden */ dc?: number | null; show_dc: boolean
  /** the DM only: what those who fail take, and whether a success takes half */ damage?: RollDamage[] | null; half?: boolean
  /** the DM only: what a failure gives */ conditions?: RollCondition[] | null
  answers: RollAnswer[]
}
export interface RollDamage { amount: number; type?: string; /** from magic: a spell, a magic weapon */ magical?: boolean }
/** `id` without 'condition:' */
export interface RollCondition { id: string; name: string }
export interface RollAnswer {
  character: string; state: 'asked' | 'rolled' | 'skipped'; what: string | null; total: number | null; natural: number | null
  /** once rolled, when the player may know */ passed?: boolean
  /** the damage it brings, before half and the sheet's own reductions, and whether a success halves it */ due?: RollDamage[]; half?: boolean; /** the conditions it brings */ conditions?: RollCondition[]
  /** what they took in the end; null until that's settled */ took: number | null; /** the conditions they got, in words */ got: string | null
}
/** What a player picked, and what the panel needs to show it again. */
export interface SentPlan extends RestPlan { form?: unknown }
/** A party quest as it's saved. Its own tags' colours come with it. */
export interface SharedQuest { version: number; /** this player added it */ mine?: boolean; data: Quest & { tagColors?: Record<string, string> } }
export interface Campaign {
  id: string; name: string; dm: string; is_dm: boolean; version: number; invite: string | null; waiting: number | null
  members: Member[]; events: PartyEvent[]
  /** the rules and homebrew, and the version they're from */
  full?: { version: number; rules: CampaignRules; homebrew: CampaignHomebrew[] }
  /** the database can keep a roll to some of the party. Missing until it has had that update */
  roll_to?: boolean
  /** goes up when the party's things or roles change, and what they are */
  stash?: number
  things?: Stash
  casts?: PartyCast[]
  /** offered to or by the player's characters. Missing while the database hasn't got gifts yet */
  gifts?: PartyGift[]
  /** for each of the player's characters, casts still on it that are over */
  over?: Record<string, string[]>
  /** the party's clock, when it's on */
  time?: PartyClock | null
  /** with party time off: the rests taken together that the player's characters haven't been through yet */
  own?: PartyClock | null
  /** rests being taken together now. Missing while the database hasn't got them yet */
  rests?: PartyRestNow[]
  /** how the campaign runs */
  settings?: { /** seconds to answer a rest request */ restWait?: number
    /** when a round moves on: the DM says so ('dm'), or by itself */ fightRound?: 'dm' | 'auto'
    /** players pass turns on themselves, in fights they started (yes unless said) and those the DM did (no unless said) */ fightPlayers?: boolean; fightDm?: boolean
    /** one player at a time, or together with the same initiative, or with no enemy between them */ fightTurns?: 'each' | 'same' | 'between'
    /** who gets a player's new main and side quests */ questShare?: 'party' | 'own' }
  /** turn-based mode, one for each group that's in it. Missing while the database hasn't got it yet */
  fights?: Fight[]
  /** rolls the DM has asked for. Missing while the database hasn't got them yet */
  checks?: RollAsk[]
  /** goes up when a party quest changes, and what they are */
  quests?: number
  board?: { version: number; quests: SharedQuest[] }
  /** goes up when the jukebox changes, and what's in it. Missing while the database hasn't got it yet */
  music?: number
  tunes?: Tunes
  /** the DM only: goes up when their notes change (online/notes.ts). Missing while the database hasn't got notes yet */
  notes?: number | null
  /** only while the DM is viewing it as a player (online/view.ts); never saved */
  view?: Viewing
  /** the last history entry the player has looked at */
  seen: number
}
export interface CampaignState {
  user: string | null
  campaigns: Campaign[]
  /** character id in this browser → its campaign */
  byChar: Record<string, string>
  /** character id in this browser → its online id, for those in a campaign */
  ids: Record<string, string>
}

const KEY = 'dndb.campaigns.v1'
const none: CampaignState = { user: null, campaigns: [], byChar: {}, ids: {} }
const read = (): CampaignState => { try { return { ...none, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return none } }
let state = typeof localStorage === 'undefined' ? none : read()
const subs = new Set<() => void>()
const tell = () => subs.forEach((f) => f())
export const campaigns = () => state
/** Told of every change. */
export const onCampaigns = (f: () => void) => { subs.add(f); return () => { subs.delete(f) } }
export function setCampaigns(p: Partial<CampaignState>) {
  state = { ...state, ...p }
  // the music is fetched again when the app opens: playlists can be long, and what's playing will have moved on
  try { localStorage.setItem(KEY, JSON.stringify(state, (k, v) => (k === 'tunes' ? undefined : v))) } catch { /* full: it's fetched again next time */ }
  tell()
}
export const useCampaigns = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => state)
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY) { const had = state.campaigns; state = read(); state.campaigns = state.campaigns.map((c) => ({ ...c, tunes: had.find((x) => x.id === c.id)?.tunes })); tell() } })

/** Party time as one of its characters (by online id) goes through it. */
export const timeOf = (c: Campaign, character: string | undefined): PartyClock | null | undefined => c.time && clockFor(c.time, character, c.members.find((m) => m.character === character)?.group)

/** The same, or with party time off, just the rests taken together. */
export const restsOf = (c: Campaign, character: string | undefined): PartyClock | null | undefined => (c.time ? timeOf(c, character) : c.own && clockFor({ ...c.own, own: true }, character, null))

export const campaignOf = (localId: string | undefined, s = state) => (localId ? s.campaigns.find((c) => c.id === s.byChar[localId]) : undefined)

// ---------- the content and rules a campaign plays with ----------

const built = new Map<string, { full: Campaign['full']; name: string; time: string; reg: Registry }>()
/** The app's own content with the campaign's approved homebrew and its rules. */
export function campaignRegistry(c: Campaign): Registry {
  const had = built.get(c.id), time = c.time ? JSON.stringify([c.time.id, c.time.start]) : ''
  if (had && had.full === c.full && had.name === c.name && had.time === time) return had.reg
  const files = (c.full?.homebrew ?? []).filter((h) => h.approved).map((h) => ({ name: `${h.name}.yaml`, text: h.approved! }))
  let content: Registry
  try { content = buildRegistry(files) } catch { content = buildRegistry() } // one broken entry mustn't stop the app opening
  const required = c.full ? requiredRules(c.full.rules.required, content) : [] // nothing to go by until its rules have been fetched
  let reg: Registry = { ...content, campaign: { name: c.name, values: c.full?.rules.values ?? {}, required,
    ...(c.time ? { required: [...new Set([...required, 'calendar'])], time: { id: c.time.id, start: c.time.start } } : {}) } }
  // what the DM has switched off for everyone
  if (['books', 'homebrew'].some((r) => reg.campaign!.required.includes(r))) reg = viewFor(reg, settingsOf({ ownRules: true, settings: {} } as Character, reg))
  built.set(c.id, { full: c.full, name: c.name, time, reg })
  return reg
}

const loaded = new Map<string, { base: Registry; things: Stash; reg: Registry }>()
/** The campaign's content, with what this character (by its online id) carries for the party. */
export function sheetRegistry(c: Campaign, character: string | undefined): Registry {
  const base = campaignRegistry(c)
  if (!character || !c.things) return base
  const had = loaded.get(character)
  if (had && had.base === base && had.things === c.things) return had.reg
  const reg: Registry = { ...base, party: { campaign: c.id, character, items: c.things.items.filter((i) => i.carrier === character).flatMap((i) => i.items), coins: coinsAt(c.things, { carrier: character }) } }
  loaded.set(character, { base, things: c.things, reg })
  return reg
}

let own: { files: LocalFile[]; reg: Registry } | undefined
/** The content a character uses: its campaign's, or this browser's own homebrew. */
export function registryFor(localId: string): Registry {
  const c = campaignOf(localId)
  if (c?.full) return sheetRegistry(c, state.ids[localId])
  const files = getStored<LocalFile[]>('homebrew', [])
  if (own?.files !== files) own = { files, reg: buildRegistry(files) }
  return own.reg
}

/** Hit point maximum, as the sheet works it out. */
export const maxHpOf = (char: Character, full: Registry) => compute(char, viewFor(full, settingsOf(char, full))).stat('hp')

/** What the rest of the party sees at a glance. */
export function cardOf(char: Character, full: Registry): Card {
  const reg = viewFor(full, settingsOf(char, full)), comp = compute(char, reg), max = comp.stat('hp'), hp = char.hp.current ?? max
  const ds = char.deathSaves ?? { success: 0, fail: 0 }
  // with private death saves, Stable looks like Dying to the others
  const hide = settingsOf(char, full).options.privateDeathSaves === true
  const asks = cardAsks(char), draw = cardDraw(char, full), conds = comp.conditions.filter((c) => !hide || c.id !== 'stable').slice(0, 30), effs = comp.activeEffects.filter((id) => !hide || id !== 'stable').slice(0, 30)
  return {
    hp, max, temp: char.hp.temp ?? 0, ac: comp.stat('ac'), level: char.level,
    speed: comp.stat('speed'), passive: comp.stat('passive.perception'), init: comp.stat('initiative'), scores: reg.rules.abilities.map((a) => ({ id: a.id, score: comp.stat(`score.${a.id}`), mod: comp.stat(a.id) })),
    what: [char.speciesId && reg.species[char.speciesId]?.name, classText(char, reg)].filter(Boolean).join(' '),
    conditions: conds.map((c) => `${reg.glossary[`condition:${c.id}`]?.name ?? c.id}${c.id === 'exhaustion' && char.exhaustion ? ` ${char.exhaustion}` : ''}`),
    effects: effs.map((id) => effectName(reg, id)),
    tags: [...conds.map((c) => ({ id: `c:${c.id}` })), ...effs.map((id) => ({ id: `e:${id}`,
      ...((char.effectRounds?.[id] ?? 0) > 0 ? { rounds: char.effectRounds![id] } : {}),
      ...(id === 'concentrating' && char.concentratingOn ? { on: char.concentratingOn.name } : {}) }))],
    ...(isDead(char, reg) ? { dying: 'Dead', ...(deadFor(char, reg) !== undefined ? { deadFor: deadFor(char, reg), died: char.settings!.diedAt } : {}) } : hp <= 0 ? { dying: ds.success >= 3 && !hide ? 'Stable' : 'Dying' } : {}),
    weapons: weaponsOn(char, comp, reg),
    ...(asks ? { asks } : {}), ...(draw ? { draw } : {}),
  }
}
