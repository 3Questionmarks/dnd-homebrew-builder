import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Computed } from '../engine/compute'
import type { Character, Registry } from '../engine/types'

/** One condition/effect change: added or removed, by you or by the sheet. */
export interface LogEntry { time: number; text: string; kind: 'add' | 'remove'; auto: boolean }
interface Stored { active?: string[]; manual?: string[]; log: LogEntry[] }

const KEY = (id: string) => `dnd.history.${id}`
const load = (id: string): Stored => { try { return JSON.parse(localStorage.getItem(KEY(id)) ?? '') } catch { return { log: [] } } }
const save = (id: string, s: Stored) => localStorage.setItem(KEY(id), JSON.stringify({ ...s, log: s.log.slice(0, 150) }))

/** Ids of what's on now ("c:prone", "e:hasted") and which of those you put on yourself. */
function snapshot(char: Character, comp: Computed) {
  const active = [...comp.conditions.map((c) => `c:${c.id}`), ...comp.activeEffects.map((e) => `e:${e}`)]
  const manual = [
    ...comp.conditions.filter((c) => c.manual).map((c) => `c:${c.id}`),
    ...(char.activeEffects ?? []).map((e) => `e:${e}`),
  ]
  return { active, manual }
}

/**
 * Watches the character's conditions and effects:
 * - applies `ends` rules (Incapacitated switches off Concentrating, Raging switches off Concentrating…)
 * - records every change in a per-character history, and pops up a notice for the ones the sheet made itself
 */
export function useChangeLog(char: Character, comp: Computed, reg: Registry, update: (fn: (c: Character) => Character) => void) {
  const [stored, setStored] = useState<Stored>(() => load(char.id))
  const [toasts, setToasts] = useState<(LogEntry & { id: number })[]>([])
  const endedBy = useRef(new Map<string, string>())
  const toastId = useRef(0)

  useEffect(() => { setStored(load(char.id)) }, [char.id])

  useEffect(() => {
    const condName = (id: string) => reg.glossary[`condition:${id}`]?.name ?? id
    const effDef = (id: string) => (reg.rules.effects ?? []).find((d) => d.id === id)
    const nameOf = (k: string) => (k.startsWith('c:') ? condName(k.slice(2)) : effDef(k.slice(2))?.name ?? k.slice(2))

    // 1. `ends` rules: switch off effects that something active rules out
    const enders = new Map<string, string>()
    for (const c of comp.conditions) for (const e of reg.rules.conditionRules?.[c.id]?.ends ?? []) enders.set(e, condName(c.id))
    for (const id of comp.activeEffects) for (const e of effDef(id)?.ends ?? []) enders.set(e, effDef(id)!.name)
    const toEnd = (char.activeEffects ?? []).filter((e) => enders.has(e))
    if (toEnd.length) {
      for (const e of toEnd) endedBy.current.set(`e:${e}`, enders.get(e)!)
      update((c) => ({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => !toEnd.includes(x)) }))
      return
    }

    // 2. compare with what was on last time
    const now = snapshot(char, comp)
    const prev = load(char.id)
    if (!prev.active) { save(char.id, { ...prev, ...now, log: prev.log ?? [] }); return }
    const added = now.active.filter((k) => !prev.active!.includes(k))
    const removed = prev.active.filter((k) => !now.active.includes(k))
    if (!added.length && !removed.length) {
      if (now.manual.join() !== (prev.manual ?? []).join()) save(char.id, { ...prev, ...now })
      return
    }
    const t = Date.now()
    const entries: LogEntry[] = []
    for (const k of added) {
      const auto = !now.manual.includes(k)
      let why = ''
      if (auto && k.startsWith('c:')) why = ` (from ${comp.conditions.find((c) => `c:${c.id}` === k)?.from.join(', ')})`
      else if (auto) why = ` (${effDef(k.slice(2))?.autoWhy ?? 'automatically'})`
      entries.push({ time: t, kind: 'add', auto, text: `${nameOf(k)} on${why}` })
    }
    for (const k of removed) {
      const by = endedBy.current.get(k)
      endedBy.current.delete(k)
      const byYou = !by && (prev.manual ?? []).includes(k) && !now.manual.includes(k)
      entries.push({ time: t, kind: 'remove', auto: !byYou, text: by ? `${nameOf(k)} ended by ${by}` : `${nameOf(k)} off${byYou ? '' : ' (automatically)'}` })
    }
    const next = { ...now, log: [...entries.reverse(), ...(prev.log ?? [])] }
    save(char.id, next)
    setStored(next)
    const autos = entries.filter((e) => e.auto)
    if (autos.length) {
      const items = autos.map((e) => ({ ...e, id: ++toastId.current }))
      setToasts((ts) => [...items, ...ts].slice(0, 4))
      window.setTimeout(() => setToasts((ts) => ts.filter((x) => !items.some((i) => i.id === x.id))), 5000)
    }
  }, [char, comp, reg, update])

  const clear = () => { const s = { ...load(char.id), log: [] }; save(char.id, s); setStored(s) }
  return { log: stored.log ?? [], toasts, clear, dismiss: (id: number) => setToasts((ts) => ts.filter((x) => x.id !== id)) }
}

const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** Pop-up notices (top right) for changes the sheet made by itself. */
export function ChangeToasts({ toasts, dismiss }: { toasts: (LogEntry & { id: number })[]; dismiss: (id: number) => void }) {
  if (!toasts.length) return null
  return createPortal(
    <div className="change-toasts" aria-live="polite">
      {toasts.map((t) => (
        <button key={t.id} className={`change-toast ${t.kind}`} onClick={() => dismiss(t.id)}>
          <span className="ct-icon">{t.kind === 'add' ? '+' : '−'}</span>{t.text}
        </button>
      ))}
    </div>, document.body)
}

/** History button with a menu of every condition/effect change, yours and the sheet's. */
export function ChangeHistory({ log, clear }: { log: LogEntry[]; clear: () => void }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div className="change-history" ref={ref}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} title="History of conditions and effects">History{log.length > 0 && <b>{Math.min(log.length, 99)}</b>}</button>
      {open && (
        <div className="ch-menu">
          <div className="ch-head"><strong>Conditions &amp; effects history</strong>{log.length > 0 && <button className="linkish small" onClick={clear}>Clear</button>}</div>
          {log.length === 0 ? <p className="muted small">Nothing yet. Changes to conditions and effects show up here.</p> : (
            <ul>
              {log.map((e, i) => (
                <li key={i} className={e.kind}>
                  <span className="ct-icon">{e.kind === 'add' ? '+' : '−'}</span>
                  <span className="ch-text">{e.text}</span>
                  <span className={`ch-by ${e.auto ? 'auto' : ''}`}>{e.auto ? 'sheet' : 'you'}</span>
                  <span className="ch-time">{hhmm(e.time)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
