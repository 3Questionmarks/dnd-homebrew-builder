import { useState } from 'react'
import type { Registry } from '../engine/types'
import { levelForXp } from '../engine/settings'

export function XpBar({ xp, reg, onChange, compact }: {
  xp: number; reg: Registry; onChange?: (xp: number) => void; compact?: boolean
}) {
  const [add, setAdd] = useState('')
  const t = reg.rules.xpTable ?? []
  const lv = levelForXp(xp, reg)
  const cur = t[lv - 1] ?? 0
  const next = t[lv]
  const pct = next === undefined ? 100 : Math.min(100, ((xp - cur) / (next - cur)) * 100)
  return (
    <div className={`xp ${compact ? 'compact' : ''}`}>
      <div className="xp-top">
        <span><strong>Level {lv}</strong></span>
        <span className="muted small">{xp.toLocaleString()} {next !== undefined ? `/ ${next.toLocaleString()} XP` : 'XP (max level)'}</span>
      </div>
      <div className="xp-bar"><div style={{ width: `${pct}%` }} /></div>
      {onChange && (
        <form className="row tight" onSubmit={(e) => {
          e.preventDefault()
          const n = parseInt(add, 10)
          if (n) onChange(Math.max(0, xp + n))
          setAdd('')
        }}>
          <input value={add} onChange={(e) => setAdd(e.target.value)} placeholder="+ XP" inputMode="numeric" />
          <button type="submit">Add XP</button>
        </form>
      )}
    </div>
  )
}
