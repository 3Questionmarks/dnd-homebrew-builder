import { useRef, useState, type ReactNode } from 'react'

const HOLD_MS = 1000

/** A lock that must be held for a second to open (to stop accidental changes). Click it again to re-lock. */
export function HoldLock({ locked, setLocked, what }: { locked: boolean; setLocked: (v: boolean) => void; what: string }) {
  const [holding, setHolding] = useState(false)
  const timer = useRef<number | null>(null)
  const start = () => {
    if (!locked || timer.current) return
    setHolding(true)
    timer.current = window.setTimeout(() => { timer.current = null; setHolding(false); setLocked(false) }, HOLD_MS)
  }
  const cancel = () => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = null
    setHolding(false)
  }
  if (!locked) {
    return <button className="lock open" onClick={() => setLocked(true)} title={`Lock ${what} again`}>Lock</button>
  }
  return (
    <button className={`lock ${holding ? 'holding' : ''}`} title={`Hold to unlock ${what}`} aria-label={`Hold to unlock ${what}`}
      onPointerDown={start} onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); start() } }}
      onKeyUp={cancel} onContextMenu={(e) => e.preventDefault()}>
      <span className="lock-fill" style={{ transitionDuration: holding ? `${HOLD_MS}ms` : '0ms' }} />
      <span className="lock-label">Unlock</span>
    </button>
  )
}

export function useLock() {
  const [locked, setLocked] = useState(true)
  return { locked, setLocked }
}

/** A button that only fires after being held for `ms` (default 0.8s). */
export function HoldButton({ onHold, children, className = '', ms = 800, disabled }: {
  onHold: () => void; children: ReactNode; className?: string; ms?: number; disabled?: boolean
}) {
  const [holding, setHolding] = useState(false)
  const timer = useRef<number | null>(null)
  const start = () => {
    if (disabled || timer.current) return
    setHolding(true)
    timer.current = window.setTimeout(() => { timer.current = null; setHolding(false); onHold() }, ms)
  }
  const cancel = () => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = null
    setHolding(false)
  }
  return (
    <button className={`lock hold ${className} ${holding ? 'holding' : ''}`} disabled={disabled} title="Hold to confirm"
      onPointerDown={start} onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); start() } }}
      onKeyUp={cancel} onContextMenu={(e) => e.preventDefault()}>
      <span className="lock-fill" style={{ transitionDuration: holding ? `${ms}ms` : '0ms' }} />
      <span className="lock-label">{children}</span>
    </button>
  )
}
