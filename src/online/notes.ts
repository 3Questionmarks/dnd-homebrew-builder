import { useEffect, useSyncExternalStore } from 'react'
import { imageIdsIn } from '../engine/images'
import { campaigns, type Campaign } from './campaigns'
import { merge, same } from './merge'
import { sendPictures, storagePictures } from './pictures'

// The DM's notes on a campaign. They're fetched once a page asks for them, and kept in memory: only what isn't online yet
// is kept in this browser. Two devices' changes to the same note are put together, as with quests.

export type LinkKind = 'character' | 'quest' | 'storage' | 'loot' | 'note'
export interface NoteLink { kind: LinkKind; id: string }
export interface DmNote { title: string; folder?: string; html: string; links?: NoteLink[]; /** id → where it's kept */ pictures?: Record<string, string> }
export interface SavedNote extends DmNote { id: string }
type Call = <T>(fn: string, args?: Record<string, unknown>) => Promise<T>
interface Draft { base: DmNote | null; version: number; /** null = remove it */ mine: DmNote | null }
interface Kept { version: number; notes: Map<string, { version: number; data: DmNote }> }

const DRAFTS = 'dndb.notes.unsent'
const kept = new Map<string, Kept>(), wanted = new Set<string>(), errors = new Map<string, string>()
let drafts: Record<string, Record<string, Draft>> = {}
try { drafts = JSON.parse(localStorage.getItem(DRAFTS) ?? '{}') } catch { /* nothing waiting */ }

let tick = 0
const subs = new Set<() => void>()
const tell = () => { tick++; try { if (Object.keys(drafts).length) localStorage.setItem(DRAFTS, JSON.stringify(drafts)); else localStorage.removeItem(DRAFTS) } catch { /* full: they're still sent from here */ } subs.forEach((f) => f()) }
let send: () => void = () => {}, timer: ReturnType<typeof setTimeout> | undefined
/** How to get changes sent; online/party.ts says. */
export const onNotesChanged = (f: () => void) => { send = f }
export const noteError = (campaign: string) => errors.get(campaign) ?? ''
export const notesUnsent = (campaign: string) => Object.keys(drafts[campaign] ?? {}).length > 0

/** The notes, or undefined until they've been fetched. Only the DM's own campaigns have them. */
export function useNotes(c: Campaign | undefined): SavedNote[] | undefined {
  useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => tick)
  const id = c?.is_dm && typeof c.notes === 'number' ? c.id : undefined
  useEffect(() => { if (id && !wanted.has(id)) { wanted.add(id); send() } }, [id])
  return id ? notesOf(id) : undefined
}
export function notesOf(campaign: string): SavedNote[] | undefined {
  const k = kept.get(campaign), d = drafts[campaign] ?? {}
  if (!k) return
  const all = new Map([...k.notes].map(([id, n]) => [id, n.data] as [string, DmNote | null]))
  for (const [id, x] of Object.entries(d)) all.set(id, x.mine)
  return [...all].flatMap(([id, n]) => (n ? [{ ...n, id }] : [])).sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
}
export function saveNote(campaign: string, id: string, note: DmNote | null) {
  const d = (drafts[campaign] ??= {}), had = d[id], on = kept.get(campaign)?.notes.get(id)
  if (!had && on && note && same(on.data, note)) return
  d[id] = had ? { ...had, mine: note } : { base: on?.data ?? null, version: on?.version ?? 0, mine: note }
  errors.delete(campaign)
  clearTimeout(timer); timer = setTimeout(() => send(), 1000)
  tell()
}

export async function fetchNotes(call: Call, c: Pick<Campaign, 'id' | 'notes'>, again = false) {
  const had = kept.get(c.id)
  if (typeof c.notes !== 'number' || (!wanted.has(c.id) && !drafts[c.id]) || (!again && had?.version === c.notes)) return
  const r = await call<{ version: number; notes: { id: string; version: number; data?: DmNote }[] } | null>('get_dm_notes', { p_campaign: c.id, p_have: Object.fromEntries([...had?.notes ?? []].map(([id, n]) => [id, n.version])) })
  if (!r) return
  const notes = new Map(r.notes.flatMap((n) => { const data = n.data ?? had?.notes.get(n.id)?.data; return data ? [[n.id, { version: n.version, data }] as const] : [] }))
  kept.set(c.id, { version: r.version, notes })
  for (const [id, x] of Object.entries(drafts[c.id] ?? {})) {
    const on = notes.get(id)
    if (on && on.version !== x.version) drafts[c.id][id] = { base: on.data, version: on.version, mine: x.mine && merge(x.base ?? undefined, x.mine, on.data, 'here').value }
  }
  tell()
}

export async function sendNotes(call: Call) {
  for (const campaign of Object.keys(drafts)) {
    const c = campaigns().campaigns.find((x) => x.id === campaign)
    if (!c?.is_dm) continue // another account's, or no longer theirs
    try {
      for (const id of Object.keys(drafts[campaign])) {
        for (let tries = 0; ; tries++) {
          const x = drafts[campaign][id], done = (saved?: { version: number; data: DmNote }) => { const k = kept.get(campaign); if (saved) k?.notes.set(id, saved); else k?.notes.delete(id); delete drafts[campaign][id] }
          if (!x) break
          if (!x.mine) { if (x.base) await call('delete_dm_note', { p_campaign: campaign, p_id: id }); done(); break }
          const ids = imageIdsIn(x.mine.html), pictures = ids.length ? await sendPictures(campaign, ids, x.mine.pictures ?? {}, storagePictures(c) + JSON.stringify([...kept.get(campaign)?.notes.values() ?? []].map((n) => n.data.pictures)) + JSON.stringify(Object.values(drafts[campaign]).map((d) => [d.base?.pictures, d.mine?.pictures]))) : undefined
          const { pictures: _was, ...rest } = x.mine, data: DmNote = { ...rest, ...(pictures && { pictures }) }
          void _was
          const r = await call<{ version?: number; conflict?: boolean; gone?: boolean }>('save_dm_note', { p_campaign: campaign, p_id: id, p_base: x.version, p_data: data })
          // taken away on another device while it was being changed here: what was written comes back
          if (r.gone) { drafts[campaign][id] = { base: null, version: 0, mine: drafts[campaign][id].mine }; if (tries > 4) throw new Error('not_found'); continue }
          if (r.conflict) { if (tries > 4) throw new Error('That note keeps changing somewhere else. Try again in a moment.'); await fetchNotes(call, c, true); continue }
          const now = drafts[campaign][id]
          done({ version: r.version!, data })
          if (now && now.mine !== x.mine) drafts[campaign][id] = { base: data, version: r.version!, mine: now.mine && { ...now.mine, ...(pictures && { pictures }) } } // changed again while that was being sent
          if (!drafts[campaign][id]) break
        }
      }
      if (!Object.keys(drafts[campaign]).length) delete drafts[campaign]
      errors.delete(campaign)
    } catch (e) {
      if (/offline|signed_out|fetch/i.test((e as Error).message)) throw e
      errors.set(campaign, (e as Error).message) // what was written stays here, and is tried again after the next change
    } finally { tell() }
  }
}
