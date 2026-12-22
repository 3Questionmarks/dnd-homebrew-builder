/**
 * The sign-up code in a link: …/?join=code, or the older …/#join=code. The ? form is the one to share, as some apps
 * turn the # into %23 when passing a link on, which makes it a page that doesn't exist (see public/404.html).
 */
export function codeIn(search: string, hash: string): string {
  const raw = /[?&]join=([^&]+)/i.exec(search)?.[1] ?? /^#\/?join=(.+)$/i.exec(hash)?.[1] ?? ''
  try { return decodeURIComponent(raw).trim() } catch { return raw.trim() }
}
export const joinCode = () => codeIn(location.search, location.hash)
/** Used: take it out of the address, so a bookmark or reload doesn't bring it back. */
export const clearJoinCode = () => { if (joinCode()) history.replaceState(null, '', location.pathname + (/^#\/?join=/i.test(location.hash) ? '' : location.hash)) }
