import { useState } from 'react'
import { timeText } from '../engine/calendar'

/**
 * A time of day, in seconds since midnight. The browser's own time box only knows days of 24 hours, so days of another
 * length get a plain one. `late`: only say it once the box is left, for times that others depend on.
 */
export function ClockInput({ value, set, len, label, seconds, late }: { value: number | null; set: (sec: number) => void; len: number; label?: string; seconds?: boolean; late?: boolean }) {
  const shown = value === null ? '' : timeText(value) + (seconds ? `:${String(value % 60).padStart(2, '0')}` : ''), [typed, setTyped] = useState<string>()
  const read = (v: string) => {
    const m = v.trim().match(/^(\d{1,3}):(\d{2})(?::(\d{2}))?$/)
    return m && +m[2] < 60 && +(m[3] ?? 0) < 60 ? Math.min(len - (late ? 0 : 1), +m[1] * 3600 + +m[2] * 60 + +(m[3] ?? 0)) : null
  }
  const done = () => { const at = typed === undefined ? null : read(typed); if (late && at !== null) set(at); setTyped(undefined) }
  const native = len === 86400
  // midnight at the end of the day isn't a time the browser's box can show
  return <input {...(native ? { type: 'time', ...(seconds ? { step: 1 } : {}) } : { type: 'text', inputMode: 'numeric' as const, className: 'clock-text', placeholder: '00:00', maxLength: 9 })} aria-label={label}
    value={typed ?? (native && value === len ? '23:59' : shown)}
    onChange={(e) => { setTyped(e.target.value); const at = read(e.target.value); if (!late && at !== null) set(at) }}
    onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') done() }} />
}
