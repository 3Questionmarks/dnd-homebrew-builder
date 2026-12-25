import { useState } from 'react'
import { hoursText } from './PartyTime'

/** Buttons that move an hour-by-hour rest on: an hour, eight, or as many as you type. `go` with null = to its end. */
export function HourButtons({ left, busy, go }: { left: number; busy?: boolean; go: (hours: number | null) => void }) {
  const [text, setText] = useState('4'), max = Math.floor(left)
  // what's typed stays as it is (also empty), but never goes past the end of the rest
  const shown = +text > max ? String(max) : text, n = Math.floor(+shown), ok = n >= 1
  const skip = () => { if (ok && !busy) go(n >= left ? null : n) }
  return <>
    {[1, 8].filter((h) => h < left).map((h) => <button key={h} type="button" className={h === 1 ? 'on' : undefined} disabled={busy} onClick={() => go(h)}>+{hoursText(h)}</button>)}
    {left > 2 && <span className="dt-skip"><input type="number" aria-label="Hours to skip" min={1} max={max} value={shown} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); skip() } }} />
      <button type="button" disabled={busy || !ok} onClick={skip}>Skip {ok ? hoursText(n) : 'hours'}</button></span>}
    <button type="button" disabled={busy} onClick={() => go(null)}>Finish</button>
  </>
}
