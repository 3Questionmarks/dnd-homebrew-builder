import type { FightTurn } from '../engine/turns'
import type { Campaign } from './campaigns'

// Turn-based mode together, as the database has it (private.fights). What a turn does to a sheet is engine/turns.ts.

export interface FightEntry {
  id: string; /** online id, or null for an enemy or someone else the DM plays */ character: string | null; /** the party's own vehicle or animal, by its storage */ base?: string | null; name: string | null; init: number | null
  state: 'waiting' | 'acting' | 'holding' | 'done'
  /** put in by the DM, who lets them out */ locked?: boolean; /** only the DM sees it, and it has no turns yet */ hidden?: boolean
  /** used something since its turn started */ used?: boolean; /** this player can have their turn back */ undo?: boolean
  /** only for whoever runs the tracker */ hp?: number | null; max?: number | null; ac?: number | null
}
export interface Fight {
  id: string; /** null = the main party */ group: string | null; round: number
  /** false until initiative is settled: everyone acts together */ ordered: boolean
  /** goes up with every change */ moves: number; by_dm: boolean
  /** this player runs the tracker, and whether there's something they can undo */ runs: boolean; undo: boolean
  /** players pass the turn on themselves */ can: boolean
  /** in order */ entries: FightEntry[]
}

export const fightIn = (c: Campaign, group: string | null | undefined) => c.fights?.find((f) => f.group === (group ?? null))
export const entryOf = (c: Campaign | undefined, character: string | undefined) => {
  for (const f of c?.fights ?? []) { const e = character && f.entries.find((x) => x.character === character); if (e) return { f, e } }
}
/** The other side, or someone the DM plays. */
export const isFoe = (e: FightEntry) => !e.character && !e.base
export const entryName = (c: Campaign, e: FightEntry) => e.name ?? c.members.find((m) => m.character === e.character)?.name ?? '?'
/** Where a character stands, for its sheet to follow. */
export const turnOf = (c: Campaign, character: string): FightTurn | null => {
  const x = entryOf(c, character)
  return x ? { id: x.f.id, round: x.f.round, started: x.e.state !== 'waiting' } : null
}
/** What the fight is waiting for: turns being taken, the next to start, those still holding, or the next round. */
export function fightAt(f: Fight): { at: 'acting' | 'next' | 'holding' | 'round'; who: FightEntry[] } {
  const seen = f.entries.filter((e) => !e.hidden), of = (s: FightEntry['state']) => seen.filter((e) => e.state === s)
  if (of('acting').length) return { at: 'acting', who: of('acting') }
  if (of('waiting').length) return { at: 'next', who: of('waiting').slice(0, f.ordered ? 1 : undefined) }
  return of('holding').length ? { at: 'holding', who: of('holding') } : { at: 'round', who: [] }
}
