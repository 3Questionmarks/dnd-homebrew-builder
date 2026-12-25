import { useSyncExternalStore } from 'react'
import { parseRoute } from '../route'
import { connection, hash, onOnline, onlineState } from './session'

// Bug reports and suggestions: sending one, and reading them for the site's owner (private.set_site_owner).

export type ReportKind = 'bug' | 'idea'
export interface ReportInfo { page?: string; title?: string; browser?: string; window?: string; build?: string; /** when the player opened the form */ at?: string; errors?: string[] }
export interface Report { id: string; from: string; kind: ReportKind; text: string; info: ReportInfo; pictures: string[]; seen: boolean; done: boolean; created_at: string }

export const MAX_PICTURES = 4, MAX_TEXT = 5000

// ---------- what goes with a report ----------

const errors: string[] = []
/** Keeps the last few errors, so a report can include them. Called once, when the app opens. */
export function watchErrors() {
  const add = (e: unknown) => {
    const x = e instanceof Error ? e.stack || e.message : String(e)
    errors.push(`${new Date().toISOString().slice(11, 19)} ${x}`.slice(0, 600))
    if (errors.length > 5) errors.shift()
  }
  window.addEventListener('error', (e) => add(e.error ?? e.message))
  window.addEventListener('unhandledrejection', (e) => add(e.reason))
}
/** The page the player is on, and what they're using. A join code in the address is left out. */
export const reportInfo = (): ReportInfo => ({
  page: parseRoute(location.hash) ? location.hash.slice(0, 200) : '', title: document.title.slice(0, 200), browser: navigator.userAgent.slice(0, 300),
  window: `${innerWidth} × ${innerHeight}, ${devicePixelRatio}x`, build: import.meta.env.VITE_BUILD?.slice(0, 7), at: new Date().toISOString(), errors: [...errors],
})

// ---------- calls ----------

const WORDS: [RegExp, string][] = [
  [/could not find the function|PGRST202/i, "The site's database hasn't had the update this needs yet."],
  [/too_many_reports/, "That's as many reports as you can send for now. Try again tomorrow."],
  [/not_owner/, "Only the site's owner can read reports."],
  [/offline/, "You're offline. Try again when you're connected."],
  [/signed_out|not_signed_in/, 'Sign in again first.'],
]
const inWords = (e: unknown) => { const m = (e as Error).message; return new Error(WORDS.find(([re]) => re.test(m))?.[1] ?? m) }
type Net = NonNullable<Awaited<ReturnType<typeof connection>>>
async function online<T>(fn: (c: Net) => Promise<T>): Promise<T> {
  try {
    const c = await connection()
    if (!c) throw new Error('not_signed_in')
    return await fn(c)
  } catch (e) { throw inWords(e) }
}

/** `id` stays the same when it's tried again, so it's never sent twice. `pictures` are data URLs. */
export const sendReport = (id: string, r: { kind: ReportKind; text: string; info: ReportInfo; pictures: string[] }) => online(async (c) => {
  const names: string[] = []
  for (const url of r.pictures) {
    const name = `${onlineState().user!.id}/reports/${id}-${await hash(url)}`
    if (!await c.upload(name, url)) throw new Error("There's no room for more pictures from you until older reports are cleared. You can still send it without.")
    names.push(name)
  }
  await c.rpc('send_report', { p_id: id, p_kind: r.kind, p_text: r.text, p_info: r.info, p_pictures: names })
  void refreshNew()
})
export const listReports = () => online((c) => c.rpc<Report[]>('list_reports'))
export const markReport = (id: string, p: { seen?: boolean; done?: boolean }) => online((c) => c.rpc<void>('mark_report', { p_id: id, p_seen: p.seen ?? null, p_done: p.done ?? null }))
export const deleteReport = (r: Report) => online(async (c) => {
  if (r.pictures.length) await c.remove(r.pictures)
  await c.rpc('delete_report', { p_id: r.id })
})
export const reportPicture = (path: string) => online((c) => c.download(path))

// ---------- how many are new ----------

/** Null for anyone but the site's owner. */
let fresh: number | null = null, user: string | undefined
const subs = new Set<() => void>()
const set = (n: number | null) => { if (n !== fresh) { fresh = n; subs.forEach((f) => f()) } }
export async function refreshNew() {
  const who = onlineState().user?.id
  if (!who) return
  // a failure keeps what's shown; a database without this update has no owner
  try { const n = await (await connection())?.rpc<number | null>('new_reports'); if (n !== undefined && onlineState().user?.id === who) set(n) } catch { /* tried again later */ }
}
export const useNewReports = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => fresh)

/** Called once, when the app opens. */
export function startReports() {
  watchErrors()
  onOnline(() => {
    const now = onlineState().user?.id
    if (now === user) return
    user = now
    set(null)
    void refreshNew()
  })
  setInterval(() => { if (!document.hidden && fresh !== null) void refreshNew() }, 5 * 60_000)
  window.addEventListener('focus', () => { if (fresh !== null) void refreshNew() })
}
