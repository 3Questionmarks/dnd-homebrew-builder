import { createContext, useContext, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

/** The page that menus over everything open on: this one's, or that of the window part of the site was popped out to. */
export const BodyCtx = createContext<HTMLElement | null>(null)
function InBody({ children }: { children: ReactNode }) { return createPortal(children, useContext(BodyCtx) ?? document.body) }
/** Show something over the whole page. */
export const inBody = (children: ReactNode) => <InBody>{children}</InBody>

// the window last clicked or typed in, where a question about it is asked
let last: Document | undefined
export const watchFocus = (w: Window) => { for (const e of ['pointerdown', 'keydown']) w.addEventListener(e, () => { last = w.document }, true) }
export const askBody = () => (last?.defaultView && !last.defaultView.closed ? last.body : document.body)
