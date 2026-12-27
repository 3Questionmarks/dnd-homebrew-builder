import type { Popped } from '../popout'
import type { useTask } from './useTask'

/** On a popped-out window: keep it in front of everything, or stop. */
export function PinButton({ pop, t, className = '' }: { pop: Popped; t: ReturnType<typeof useTask>; className?: string }) {
  if (!pop.pinned && !pop.pin) return null
  const say = pop.pinned ? 'Stop keeping it in front' : 'Keep in front of everything'
  return (
    <button className={`pin ${pop.pinned ? 'on' : ''} ${className}`} aria-pressed={pop.pinned} aria-label={say} title={pop.pinned ? say : `${say}\nOnly one window can be in front at a time`} disabled={t.busy} onClick={() => { if (pop.pinned) pop.unpin(); else void t.run(pop.pin!) }}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 3h6l-1 7 3 3H7l3-3zM12 13v8" /></svg></button>
  )
}
