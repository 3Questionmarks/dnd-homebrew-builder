import { useSyncExternalStore } from 'react'
import { applyCast, asksFirst, dropCasts, dropHeld, tidyCasts, undoCast, type Cast, type CastUndo, type CastWhat } from '../engine/casts'
import { settingsOf } from '../engine/settings'
import { isPast } from '../engine/partyTime'
import { tempModeOf } from '../engine/temphp'
import type { Character } from '../engine/types'
import { getStored, setStored } from '../state'
import { campaigns, maxHpOf, registryFor, timeOf, type PartyCast } from './campaigns'
import { withLock } from './lock'

// Puts what others cast on the player's characters here, once each. The database lets one browser apply each cast;
// this one notes it before asking, so if the page closes before the answer arrives it asks again next time.

type Call = <T>(fn: string, args?: Record<string, unknown>) => Promise<T>
export interface Received { cast: Cast; /** the character's id in this browser */ char: string; at: number; undo: CastUndo; /** no longer shown */ seen?: boolean }
interface State { asking: { cast: Cast; char: string }[]; got: Received[] }

const KEY = 'dndb.casts.v1', DEVICE = 'dndb.device'
const read = (): State => { try { return { asking: [], got: [], ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return { asking: [], got: [] } } }
let state = typeof localStorage === 'undefined' ? { asking: [], got: [] } : read()
const subs = new Set<() => void>(), tell = () => subs.forEach((f) => f())
const save = (p: Partial<State>) => { state = { ...read(), ...p }; localStorage.setItem(KEY, JSON.stringify(state)); tell() }
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === KEY) { state = read(); tell() } })
export const useReceived = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => state).got
export const dismissCast = (id: string) => save({ got: read().got.map((g) => (g.cast.id === id ? { ...g, seen: true } : g)) })

const device = () => { let d = localStorage.getItem(DEVICE); if (!d) localStorage.setItem(DEVICE, d = crypto.randomUUID()); return d }
export const charsHere = () => getStored<Character[]>('chars', [])
/** Change a character here. Throws if the browser couldn't save it. */
export function change(id: string, fn: (c: Character) => Character) {
  if (!setStored<Character[]>('chars', (cs) => { const n = cs.map((c) => (c.id === id ? fn(c) : c)); return n.some((c, i) => c !== cs[i]) ? n : cs }, [])) throw new Error("This browser's storage is full.")
}
const rulesFor = (c: Character) => { const reg = registryFor(c.id); return { reg, max: maxHpOf(c, reg), mode: tempModeOf(settingsOf(c, reg).options) } }
export const localOf = (online: string) => Object.entries(campaigns().ids).find(([, id]) => id === online)?.[0]

/** With party time, a cast waits until the sheet has caught up to when it was made. */
export const reached = (c: Character, x: PartyCast) => { const k = campaigns().campaigns.find((k) => k.id === campaigns().byChar[c.id]), t = k && timeOf(k, x.to); return !t || (!!c.partyTime?.in.startsWith(`${t.id}:`) && isPast(c, t, x.step ?? 0)) }

/** Given by the DM. One whose giver has left has no character either, but keeps its name. */
export const fromDm = (x: Pick<PartyCast, 'from' | 'by'>) => !x.from && x.by === 'The DM'

/** Casts the player has to say yes to first. */
export const toAnswer = (casts: PartyCast[] | undefined) => (casts ?? []).flatMap((x) => {
  const char = x.status === 'waiting' ? charsHere().find((c) => c.id === localOf(x.to)) : undefined
  return char && reached(char, x) && asksFirst(x.what, char, registryFor(char.id), fromDm(x)) ? [{ ...x, char }] : []
})

/** Apply what's waiting and take off what's over. `yes`: a cast the player has just accepted. */
export const takeCasts = (call: Call, yes?: string) => withLock(async () => {
  const { campaigns: cs, byChar } = campaigns(), all = cs.flatMap((c) => c.casts ?? [])
  const ask = new Set(toAnswer(all).map((x) => x.id))
  const fresh = all.flatMap((x) => {
    const char = x.status === 'waiting' && (!ask.has(x.id) || x.id === yes) && !read().got.some((g) => g.cast.id === x.id) ? localOf(x.to) : undefined
    return char && charsHere().some((c) => c.id === char && reached(c, x)) ? [{ cast: { id: x.id, by: x.by, what: x.what }, char }] : []
  })
  const before = read().asking
  for (const t of [...before, ...fresh.filter((f) => !before.some((b) => b.cast.id === f.cast.id))]) {
    if (!read().asking.some((a) => a.cast.id === t.cast.id)) save({ asking: [...read().asking, t] })
    const mine = await call<boolean>('answer_cast', { p_cast: t.cast.id, p_answer: 'apply', p_device: device() })
    const done = () => ({ asking: read().asking.filter((a) => a.cast.id !== t.cast.id) })
    const c = charsHere().find((x) => x.id === t.char)
    if (!mine || !c || read().got.some((g) => g.cast.id === t.cast.id)) { save(done()); continue }
    const { reg, max, mode } = rulesFor(c)
    let undo: CastUndo = {}
    change(t.char, (x) => { const r = applyCast(x, t.cast, reg, max, mode); undo = r.undo; return r.char })
    save({ ...done(), got: [{ cast: t.cast, char: t.char, at: Date.now(), undo }, ...read().got].slice(0, 100) })
  }
  for (const c of cs) for (const [online, ids] of Object.entries(c.over ?? {})) {
    const char = localOf(online)
    // only the sheet on screen has a history to say it in now; others note it when they're opened
    if (char) change(char, (x) => dropCasts(x, ids, registryFor(char), getStored<string | null>('active', null) === char ? (by) => `ended: it came from ${by}, and is over` : undefined))
  }
  for (const char of Object.keys(byChar)) change(char, tidyCasts)
}, 'dndb-casts')

/** Take a cast back off. */
export function takeBack(id: string) {
  const g = read().got.find((x) => x.cast.id === id), c = g && charsHere().find((x) => x.id === g.char)
  if (g && c) { const { reg, max, mode } = rulesFor(c); change(g.char, (x) => undoCast(x, g.cast, g.undo, reg, max, mode)) }
  dismissCast(id)
}

/** The caster starts concentrating on a cast. Returns how to put things back if it can't be sent. */
export function castLocally(char: string, group: string, what: CastWhat): () => void {
  const was = charsHere().find((c) => c.id === char), on = !!was?.activeEffects?.includes('concentrating')
  change(char, (c0) => { const c = dropHeld(c0); return { ...c, activeEffects: [...new Set([...(c.activeEffects ?? []), 'concentrating'])], effectsOff: (c.effectsOff ?? []).filter((x) => x !== 'concentrating'),
    concentratingOn: { id: group, name: what.name }, effectRounds: { ...c.effectRounds, concentrating: what.rounds ?? -1 } } })
  return () => change(char, (c) => (c.concentratingOn?.id !== group ? c : {
    ...c, concentratingOn: was?.concentratingOn, activeEffects: on ? [...new Set([...c.activeEffects!, ...(was?.concentratingOn?.holds ?? []).filter((id) => was!.activeEffects!.includes(id))])] : c.activeEffects!.filter((x) => x !== 'concentrating'),
    effectRounds: { ...c.effectRounds, concentrating: was?.effectRounds?.concentrating ?? -1 },
  }))
}
/** Stop concentrating on a cast that was ended by hand. */
export function stopLocally(group: string) {
  for (const c of charsHere()) if (c.concentratingOn?.id === group) change(c.id, (x) => tidyCasts({ ...x, activeEffects: x.activeEffects?.filter((e) => e !== 'concentrating') }))
}
