// The jukebox in a window of its own, to put on another screen. Where the browser has them it's a picture-in-picture
// window, which stays in front of the others (Chrome, Edge and Firefox), and otherwise a small ordinary one. Both hold
// jukebox.html, a page of this site, as YouTube has to be told which site is asking. This tab still runs it all.

export interface PopOut { /** where the jukebox goes */ root: HTMLElement; close(): void }
type PipWindow = { requestWindow(o: { width: number; height: number }): Promise<Window> }

const SIZE = { width: 340, height: 600 }
/** Has to be called straight from a click. `gone`: the window was closed, by whoever. */
export async function popOut(gone: () => void): Promise<PopOut> {
  const page = new URL('jukebox.html', location.href.split(/[?#]/)[0]).href, pip = (window as { documentPictureInPicture?: PipWindow }).documentPictureInPicture
  let win: Window, inner: Window
  if (pip) {
    win = await pip.requestWindow(SIZE)
    const f = win.document.createElement('iframe')
    f.src = page; f.allow = 'autoplay; encrypted-media; fullscreen'; f.title = 'Jukebox'
    f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0'
    win.document.title = 'Jukebox'; win.document.body.append(f)
    inner = f.contentWindow!
  } else {
    const w = window.open(page, '_blank', `popup,width=${SIZE.width},height=${SIZE.height}`)
    if (!w) throw new Error("Your browser blocked the new window. Allow pop-ups for this site, then try again.")
    win = inner = w
  }
  const root = await found(win, inner)
  if (!root) { win.close(); throw new Error("The new window didn't open.") }
  const looks = dress(inner.document)
  let over = false
  const end = () => { if (over) return; over = true; clearInterval(watch); looks(); window.removeEventListener('pagehide', close); gone() }
  const close = () => { end(); win.close() }
  // it can't go on without this tab, nor once it has been reloaded
  inner.addEventListener('pagehide', close); win.addEventListener('pagehide', close); window.addEventListener('pagehide', close)
  const watch = setInterval(() => { if (win.closed) end() }, 1000)
  return { root, close }
}

/** The page's place for the jukebox, once it has loaded. */
async function found(win: Window, inner: Window): Promise<HTMLElement | null> {
  for (let i = 0; i < 200 && !win.closed; i++) {
    try { const d = inner.document, el = d.getElementById('jukebox'); if (el && d.readyState === 'complete') return el } catch { /* still on its way */ }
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
