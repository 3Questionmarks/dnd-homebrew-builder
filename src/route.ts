import { useSyncExternalStore } from 'react'
import { joinCode } from './online/join'

// Which page is open is kept after the # in the address (…/#/characters/abc/sheet), so Back, Forward, reload and
// bookmarks work on a static site. Join links (#join=code, ?join=code) open the profile page.

export const PAGES = ['home', 'characters', 'campaigns', 'rules', 'homebrew', 'settings', 'profile', 'host', 'reports', 'music'] as const
export type Page = (typeof PAGES)[number]
export interface Route { page: Page; /** what follows the page: a character's id and tab, a campaign's id and part… */ parts: string[] }

const decode = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }
/** The page an address asks for. Null when the # part isn't one of ours. */
export function parseRoute(hash: string): Route | null {
  if (!/^#\//.test(hash) || /^#\/join=/i.test(hash)) return null
  const [page, ...parts] = hash.slice(2).split('/').filter(Boolean).map(decode)
  if (!page) return { page: 'home', parts: [] }
  return (PAGES as readonly string[]).includes(page) ? { page: page as Page, parts } : null
}
export const hrefOf = (page: Page, ...parts: (string | undefined)[]) =>
  `#/${[page === 'home' ? '' : page, ...parts.filter((p): p is string => !!p).map(encodeURIComponent)].join('/')}`

const HOME: Route = { page: 'home', parts: [] }
const read = (): Route => (typeof location === 'undefined' ? HOME : parseRoute(location.hash) ?? (joinCode() ? { page: 'profile', parts: [] } : HOME))
let now = read()
const subs = new Set<() => void>()
const show = (r: Route) => { if (hrefOf(r.page, ...r.parts) !== hrefOf(now.page, ...now.parts)) { now = r; subs.forEach((f) => f()) } }
if (typeof window !== 'undefined') window.addEventListener('popstate', () => show(read()))

/** Open a page. It starts at the top, unless it's another part of the thing already open. */
export function go(page: Page, ...parts: (string | undefined)[]) {
  const href = hrefOf(page, ...parts), was = now
  if (location.hash !== href) history.pushState(null, '', href)
  show(parseRoute(href)!)
  if (was.page !== now.page || was.parts[0] !== now.parts[0]) window.scrollTo(0, 0)
}
export const useRoute = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => now)
