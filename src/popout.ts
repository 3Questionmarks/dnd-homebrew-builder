// Part of the site in a window of its own, to put on another screen: the jukebox or the hotbar. It holds popout.html, a
// page of this site, as YouTube has to be told which site is asking. This tab still runs it all.
//
// It's an ordinary window, and pinning keeps it in front of the others with a picture-in-picture window (Chrome, Edge
// and Firefox). A browser allows one of those at a time, and closes the last when another opens. So the ordinary window
// stays behind with nothing in it: what was pinned has somewhere to go back to, without asking for a new window. The
// hotbar starts out in front (`widget`), without the ordinary window. The strip with the site's name and the solid
// background are the browser's own, and can't be taken away.

export interface Popped {
  /** where its contents go. Another one after it's pinned or unpinned */ root: HTMLElement
  pinned: boolean
  /** keep it in front. Has to be called straight from a click in it; missing where the browser can't */ pin?: () => Promise<void>
  unpin: () => void
  close: () => void
}
export interface PopKind { title: string; width: number; height: number; /** in front from the start, in as bare a window as the browser has */ widget?: boolean }
type PipWindow = { requestWindow(o: { width: number; height: number; disallowReturnToOpener?: boolean }): Promise<Window> }
const pipOf = (w: Window) => (w as { documentPictureInPicture?: PipWindow }).documentPictureInPicture

const setups = new Set<(w: Window) => void>()
/** Something each of these windows needs as well as this one, such as tooltips. */
export const inEachWindow = (f: (w: Window) => void) => { setups.add(f); f(window) }

/** Has to be called straight from a click. `put` gets it each time it changes, and null once it's closed, by whoever. */
export async function popOut(kind: PopKind, put: (p: Popped | null) => void): Promise<void> {
  if (kind.widget && pipOf(window)) return widget(kind, put)
  const win = openWindow(window, kind)
  if (!win) throw new Error('Your browser blocked the new window. Allow pop-ups for this site, then try again.')
  await hold(win, kind, put)
}
const pageUrl = () => new URL('popout.html', location.href.split(/[?#]/)[0]).href
const openWindow = (from: Window, { width, height }: PopKind) => from.open(pageUrl(), '_blank', `popup,width=${width},height=${height}`)

/** Straight into a window in front, with no ordinary one behind it. Closed, or put behind by another one pinned, it's gone. */
async function widget(kind: PopKind, put: (p: Popped | null) => void) {
  const win = await pipOf(window)!.requestWindow({ width: kind.width, height: kind.height, disallowReturnToOpener: true }), root = win.document.createElement('div')
  root.id = 'popout'; win.document.body.className = 'popout-window'; win.document.title = kind.title; win.document.body.append(root)
  const looks = dress(win.document)
  setups.forEach((f) => f(win))
  let over = false
  const end = (gone: boolean) => { if (over) return; over = true; clearInterval(watch); looks(); if (gone) put(null) }
  const close = () => { end(true); win.close() }
  // an ordinary window is asked for from this one, as that's where the click was
  const unpin = () => { const next = openWindow(win, kind); if (!next) return; void hold(next, kind, (p) => { if (p) end(false); if (p || over) put(p); if (p && !win.closed) win.close() }) }
  win.addEventListener('pagehide', () => end(true))
  const watch = setInterval(() => { if (win.closed) end(true) }, 1000)
  put({ root, pinned: true, unpin, close })
}

async function hold(win: Window, { title }: PopKind, put: (p: Popped | null) => void): Promise<void> {
  const page = pageUrl()
  const root = await found(win, win)
  if (!root) { win.close(); throw new Error("The new window didn't open.") }
  const looks = [dress(win.document)]
  win.document.title = title
  setups.forEach((f) => f(win))
  // said beside its place, which is the page's to empty
  const say = win.document.createElement('p')
  let over = false, pip: Window | null = null
  const back = () => { if (!pip) return; const w = pip; pip = null; looks.pop()!(); if (!w.closed) w.close(); say.remove(); if (!over) show() }
  const end = () => { if (over) return; over = true; clearInterval(watch); back(); looks.forEach((f) => f()); window.removeEventListener('pagehide', close); put(null) }
  const close = () => { end(); win.close() }
  const pin = async () => {
    const w = await pipOf(win)!.requestWindow({ width: win.innerWidth, height: win.innerHeight, disallowReturnToOpener: true })
    const f = w.document.createElement('iframe')
    f.src = page; f.allow = 'autoplay; encrypted-media; fullscreen'; f.title = title
    f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
    w.document.title = title; w.document.body.append(f)
    const inner = f.contentWindow!, there = await found(w, inner)
    if (!there || over) { w.close(); if (!there) throw new Error("It couldn't be kept in front."); return }
    pip = w
    looks.push(dress(inner.document)); setups.forEach((g) => g(inner))
    w.addEventListener('pagehide', back)
    put({ root: there, pinned: true, unpin: back, close })
    const but = win.document.createElement('button')
    say.className = 'popout-left'; say.textContent = `${title} is in the window in front. Keep this one open: closing it closes both.`
    but.textContent = 'Put it back here'; but.onclick = back
    say.append(but); root.before(say)
  }
  const show = () => put({ root, pinned: false, ...(pipOf(win) ? { pin } : {}), unpin: () => {}, close })
  // it can't go on without this tab, nor once it has been reloaded
  win.addEventListener('pagehide', close); window.addEventListener('pagehide', close)
  const watch = setInterval(() => { if (win.closed) end(); else if (pip?.closed) back() }, 1000)
  show()
}

/** The page's place for what goes in it, once it has loaded. */
async function found(win: Window, inner: Window): Promise<HTMLElement | null> {
  for (let i = 0; i < 200 && !win.closed; i++) {
    try { const d = inner.document, el = d.getElementById('popout'); if (el && d.readyState === 'complete') return el } catch { /* still on its way */ }
    await new Promise((r) => setTimeout(r, 50))
  }
  return null
}

/** Give it this page's styles and theme, and keep the theme the same. */
function dress(doc: Document): () => void {
  for (const el of document.querySelectorAll<HTMLElement>('head style, head link[rel=stylesheet]')) {
    const copy = doc.importNode(el, true)
    if (el instanceof HTMLLinkElement) (copy as HTMLLinkElement).href = el.href
    doc.head.append(copy)
  }
  const from = document.documentElement, to = doc.documentElement
  const same = () => { to.style.cssText = from.style.cssText; to.toggleAttribute('data-light', from.hasAttribute('data-light')) }
  same()
  const see = new MutationObserver(same)
  see.observe(from, { attributes: true, attributeFilter: ['style', 'data-light'] })
  return () => see.disconnect()
}
