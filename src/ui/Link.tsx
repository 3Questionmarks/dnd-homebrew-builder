import type { ReactNode } from 'react'
import { go, hrefOf, type Page } from '../route'

/** A real link to one of the app's pages, so it can be opened in a new browser tab too. */
export function Link({ to, className, title, current, onGo, children }: {
  to: [Page, ...(string | undefined)[]]; className?: string; title?: string; current?: boolean; onGo?: () => void; children: ReactNode
}) {
  return (
    <a href={hrefOf(...to)} className={className} title={title} aria-current={current ? 'page' : undefined}
      onClick={(e) => { if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; e.preventDefault(); go(...to); onGo?.() }}>{children}</a>
  )
}
