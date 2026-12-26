import { useSyncExternalStore } from 'react'
import { endDays } from '../engine/downtime'
import { catchUp, isLate, restToAnswer, type PartyClock } from '../engine/partyTime'
import type { RestKind } from '../engine/needs'
import { restResult } from '../engine/restPlan'
import { settingsOf, viewFor } from '../engine/settings'
import { endNotices } from '../engine/timed'
import { followFight } from '../engine/turns'
import type { Character } from '../engine/types'
import { getStored } from '../state'
import { campaigns, registryFor, restsOf, type Campaign } from './campaigns'
import { change, charsHere } from './casts'
import { turnOf } from './fights'
import { withLock } from './lock'

// Takes the player's characters here through party time they haven't been through yet (engine/partyTime.ts).

const following = () => {
  const { campaigns: cs, byChar, ids } = campaigns()
  return charsHere().flatMap((char) => {
    const c = cs.find((x) => x.id === byChar[char.id]), m = c?.members.find((x) => x.character === ids[char.id])
    const t = c && restsOf(c, m?.character)
    // the clock and the rules that say how long its days are have to be from the same moment
    return c && t && m?.time && (!c.full || c.full.version === c.version) ? [{ char, c, t, m, key: m.time }] : []
  })
}
/** Take a character to where the fight it's in has got to, once it has been through the time before that. */
const follow = (x: Character, c: Campaign, t: PartyClock, online: string, reg: ReturnType<typeof registryFor>) => (c.fights && x.partyTime && !isLate(x, t) ? followFight(x, turnOf(c, online), reg) : x)
/** Whether any of them has time to catch up on, other than a rest its player has to answer first, or a turn to start. */
export const isBehind = () => following().some(({ char, c, t, m, key }) => {
  if (char.partyTime?.in !== key || (isLate(char, t) && !restToAnswer(char, t, registryFor(char.id)))) return true
  const f = c.fights && turnOf(c, m.character)
  return f ? char.fight?.id !== f.id || char.fight.round !== (f.started ? f.round : f.round - 1) : f === null && !!char.fight
})
/** Characters whose turn has just started, for what they gave others until then to end (online/party.ts). */
const started = new Set<string>()
export const takeStarted = () => { const s = [...started]; started.clear(); return s }

/** What happens to a character that isn't on screen isn't said on the one that is. */
function unsaid<T>(fn: () => T): T {
  const was = { gone: [...endNotices.gone], ended: [...endNotices.ended], say: [...endNotices.say] }
  try { return fn() } finally {
    endNotices.gone.clear(); endNotices.ended.clear(); endNotices.say.clear()
    for (const x of was.gone) endNotices.gone.add(x)
    for (const [k, v] of was.ended) endNotices.ended.set(k, v)
    for (const x of was.say) endNotices.say.add(x)
  }
}

// ---------- what a rest gave back ----------

/** By character id in this browser. Only in this tab: it's to read once, and the sheet has it all. */
export interface RestNews { kind: RestKind | 'downtime'; stopped: boolean; lines: string[] }
let news: Record<string, RestNews> = {}
/** what each character was like when an hour-by-hour rest began */
const began = new Map<string, Character>()
const subs = new Set<() => void>()
const setNews = (n: Record<string, RestNews>) => { news = n; subs.forEach((f) => f()) }
export const useRestNews = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => news)
export const dismissNews = (char: string) => { const n = { ...news }; delete n[char]; setNews(n) }
/** The steps a character has just been through may have started or ended a rest it took with the others. */
function noteRests(was: Character, now: Character, t: PartyClock, reg: ReturnType<typeof registryFor>) {
  for (const s of t.steps.filter((s) => s.rest && s.n > (was.partyTime?.step ?? s.n) && s.n <= now.partyTime!.step)) {
    const p = s.rest!.part, key = `${was.id} ${p?.id}`
    if (p && !began.has(key) && (s.answer?.as === 'yes' || s.rest!.kind === 'downtime')) began.set(key, was)
    const before = p ? began.get(key) : s.answer?.as === 'yes' ? was : undefined
    if (!before || (p && !p.stopped && p.to < s.rest!.hours)) continue
    began.delete(key)
    setNews({ ...news, [was.id]: { kind: s.rest!.kind, stopped: !!p?.stopped, lines: restResult(before, now, reg) } })
  }
}

/** Party downtime that was called off, or that the character is no longer part of, ends in its log too. */
function tidyLogs(char: Character, c: Campaign, t: PartyClock): Character {
  if (!c.rests || isLate(char, t)) return char
  return (char.downtimes ?? []).filter((l) => l.party && !l.over && !c.rests!.some((r) => r.id === l.id)).reduce((x, l) => endDays(x, l.id), char)
}

/** Something cast later in party time than the sheet has reached goes on in its turn, so time stops there first. */
const holdAt = (c: Campaign, online: string, char: Character, t: PartyClock) =>
  Math.min(Infinity, ...(c.casts ?? []).filter((x) => x.status === 'waiting' && x.to === online && x.step !== undefined && x.step > (char.partyTime?.step ?? t.step)).map((x) => x.step!))

/** Catch everyone up as far as they can go now. True if anyone moved. */
export const catchUpAll = () => withLock(async () => {
  let moved = false, after: [Character, Character] | undefined
  for (const { char, c, t, m, key } of following()) {
    const reg = registryFor(char.id), go = () => change(char.id, (x) => {
      const view = viewFor(reg, settingsOf(x, reg)), n = follow(tidyLogs(catchUp(x, key, t, m.step ?? null, view, holdAt(c, m.character, x, t)), c, t), c, t, m.character, view)
      if (n.fight?.before && n.fight.round > (x.fight?.round ?? 0)) started.add(x.id)
      if (n !== x) { moved = true; if (n.partyTime?.in === x.partyTime?.in) after = [x, n] }
      return n
    })
    if (getStored<string | null>('active', null) === char.id) go(); else unsaid(go)
    if (after) noteRests(...after, t, reg)
    after = undefined
  }
  return moved
}, 'dndb-casts')
