import { useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { askBody } from './InBody'
import { sameName, wordFor } from './sameName'

/** A question in the site's own popup, in place of the browser's confirm(). */
interface Question {
  title: string
  body: ReactNode
  /** what the button that goes ahead says: the action itself, not "OK" */
  yes: string
  /** it removes something, so the button is red and Cancel is selected first */
  danger?: boolean
  /** this name has to be typed before the button works */
  typeName?: string
  /** another way out, instead of both */
  also?: { label: string; run: () => void }
}
type Asked = Question & { id: number; only?: boolean; /** the window it's about */ on: HTMLElement; answer: (ok: boolean) => void }

let queue: Asked[] = [], seq = 0
const watchers = new Set<() => void>()
const set = (q: Asked[]) => { queue = q; watchers.forEach((w) => w()) }
const add = (q: Question, only?: boolean) => new Promise<boolean>((done) => {
  const id = ++seq
  set([...queue, { ...q, id, only, on: askBody(), answer: (ok) => { set(queue.filter((x) => x.id !== id)); done(ok) } }])
})

/** Ask before doing something. False when it's cancelled or closed. */
export const ask = (q: Question) => add(q)
/** Say something that only needs reading. */
export const tell = (title: string, body: ReactNode) => add({ title, body, yes: 'Close' }, true)

/** Shows whatever is being asked. Once, at the top of the app. */
export function AskPopup() {
  const q = useSyncExternalStore((w) => { watchers.add(w); return () => watchers.delete(w) }, () => queue[0])
  return q ? createPortal(<Popup key={q.id} q={q} />, q.on) : null
}

function Popup({ q }: { q: Asked }) {
  const box = useRef<HTMLDialogElement>(null), id = useId(), [typed, setTyped] = useState('')
  const ready = q.typeName === undefined || sameName(typed, q.typeName)
  useLayoutEffect(() => {
    const d = box.current!
    d.showModal()
    return () => d.close()   // gives the focus back to the button that asked
  }, [])
  return (
    <dialog ref={box} className="ask" aria-labelledby={`${id}t`} aria-describedby={`${id}b`}
      onCancel={(e) => { e.preventDefault(); q.answer(false) }}
      onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation() /* a panel underneath stays open */ }}
      onClick={(e) => e.stopPropagation()}>
      <form onSubmit={(e) => { e.preventDefault(); if (ready) q.answer(true) }}>
        <h3 id={`${id}t`}>{q.title}</h3>
        <div id={`${id}b`} className="ask-body">{q.body}</div>
        {q.typeName !== undefined && <label className="ask-type"><span>Type <b>{wordFor(q.typeName)}</b> to confirm</span>
          <input autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} value={typed} onChange={(e) => setTyped(e.target.value)} /></label>}
        <div className="ask-acts">
          {!q.only && <button type="button" autoFocus={q.danger && q.typeName === undefined} onClick={() => q.answer(false)}>Cancel</button>}
          {q.also && <button type="button" onClick={() => { q.also!.run(); q.answer(false) }}>{q.also.label}</button>}
          <button className={q.danger ? 'ask-danger' : 'on'} autoFocus={!q.danger} disabled={!ready}>{q.yes}</button>
        </div>
      </form>
    </dialog>
  )
}
