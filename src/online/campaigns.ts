import { useSyncExternalStore } from 'react'
import { compute } from '../engine/compute'
import type { CampaignRules } from '../engine/campaignRules'
import { buildRegistry } from '../engine/loader'
import { settingsOf, viewFor } from '../engine/settings'
import type { Character, Registry } from '../engine/types'
import { getStored, type LocalFile } from '../state'
import type { Who } from './sections'

// What this browser knows about the player's campaigns. It's kept between visits, so a character has its campaign's
// rules and homebrew while offline too. online/party.ts keeps it up to date.

export interface Card { hp: number; max: number; temp: number; ac: number; level: number; what: string; conditions: string[]; effects: string[]; dying?: string }
export interface Member { character: string; player: string; mine: boolean; name: string; folder: string; version: number; card: Card | null; visibility: Record<string, Who> | null }
export interface PartyEvent {
  id: number; character: string | null; who: string; mine: boolean; about_me: boolean; name: string | null; kind: string; text: string
  data: { result?: number; detail?: string } | null; private: boolean; at: string
}
export interface CampaignHomebrew {
  id: string; key: string; kind: string; name: string; author: string; mine: boolean; status: 'waiting' | 'approved' | 'declined'; note: string
  /** what the campaign uses; null until it's been approved once */
  approved: string | null
  /** as last sent in: only for its author and the DM */
  text: string | null
}
export interface Campaign {
  id: string; name: string; dm: string; is_dm: boolean; version: number; invite: string | null; waiting: number | null
  members: Member[]; events: PartyEvent[]
  /** the rules and homebrew, and the version they're from */
  full?: { version: number; rules: CampaignRules; homebrew: CampaignHomebrew[] }
  /** the last history entry the player has looked at */
  seen: number
}
export interface CampaignState {
  user: string | null
  campaigns: Campaign[]
  /** character id in this browser → its campaign */
  byChar: Record<string, string>
}

const KEY = 'dndb.campaigns.v1'
const none: CampaignState = { user: null, campaigns: [], byChar: {} }
const read = (): CampaignState => { try { return { ...none, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return none } }
let state = typeof localStorage === 'undefined' ? none : read()
const subs = new Set<() => void>()
const tell = () => subs.forEach((f) => f())
export const campaigns = () => state
export function setCampaigns(p: Partial<CampaignState>) {
  state = { ...state, ...p }
  try { localStorage.setItem(KEY, JSON.stringify(state)) } catch { /* full: it's fetched again next time */ }
  tell()
}
export const useCampaigns = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => state)
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY) { state = read(); tell() } })

export const campaignOf = (localId: string | undefined, s = state) => (localId ? s.campaigns.find((c) => c.id === s.byChar[localId]) : undefined)

// ---------- the content and rules a campaign plays with ----------

const built = new Map<string, { full: Campaign['full']; name: string; reg: Registry }>()
/** The app's own content with the campaign's approved homebrew and its rules. */
export function campaignRegistry(c: Campaign): Registry {
  const had = built.get(c.id)
  if (had && had.full === c.full && had.name === c.name) return had.reg
  const files = (c.full?.homebrew ?? []).filter((h) => h.approved).map((h) => ({ name: `${h.name}.yaml`, text: h.approved! }))
  let content: Registry
  try { content = buildRegistry(files) } catch { content = buildRegistry() } // one broken entry mustn't stop the app opening
  const reg: Registry = { ...content, campaign: { name: c.name, values: c.full?.rules.values ?? {}, required: c.full?.rules.required ?? [] } }
  built.set(c.id, { full: c.full, name: c.name, reg })
  return reg
}

let own: { files: LocalFile[]; reg: Registry } | undefined
/** The content a character uses: its campaign's, or this browser's own homebrew. */
export function registryFor(localId: string): Registry {
  const c = campaignOf(localId)
  if (c?.full) return campaignRegistry(c)
  const files = getStored<LocalFile[]>('homebrew', [])
  if (own?.files !== files) own = { files, reg: buildRegistry(files) }
  return own.reg
}

/** What the rest of the party sees at a glance. */
export function cardOf(char: Character, full: Registry): Card {
  const reg = viewFor(full, settingsOf(char, full)), comp = compute(char, reg), max = comp.stat('hp'), hp = char.hp.current ?? max
  const ds = char.deathSaves ?? { success: 0, fail: 0 }
  return {
    hp, max, temp: char.hp.temp ?? 0, ac: comp.stat('ac'), level: char.level,
    what: [char.speciesId && reg.species[char.speciesId]?.name, char.classId && reg.classes[char.classId]?.name].filter(Boolean).join(' '),
    conditions: comp.conditions.map((c) => `${reg.glossary[`condition:${c.id}`]?.name ?? c.id}${c.id === 'exhaustion' && char.exhaustion ? ` ${char.exhaustion}` : ''}`).slice(0, 30),
    effects: comp.activeEffects.map((id) => reg.rules.effects?.find((e) => e.id === id)?.name ?? id).slice(0, 30),
    ...(hp <= 0 ? { dying: ds.fail >= 3 ? 'Dead' : ds.success >= 3 ? 'Stable' : 'Dying' } : {}),
  }
}
