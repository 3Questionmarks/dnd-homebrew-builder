import { useState } from 'react'
import type { Character, Registry } from '../engine/types'
import { levelForXp, settingsOf } from '../engine/settings'
import { HoldLock, useLock } from './HoldLock'

export function XpBar({ xp, reg, onChange, compact, disabled }: {
  xp: number; reg: Registry; onChange?: (xp: number) => void; compact?: boolean; disabled?: boolean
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
          if (n && !disabled) onChange(Math.max(0, xp + n))
          setAdd('')
        }}>
          <input value={add} onChange={(e) => setAdd(e.target.value)} placeholder="+ XP" inputMode="numeric" disabled={disabled} />
          <button type="submit" disabled={disabled}>Add XP</button>
        </form>
      )}
    </div>
  )
}

/** Level up/down buttons. In XP mode they jump XP to the start of the new level, and the XP bar is shown. */
export function LevelControl({ char, update, reg }: {
  char: Character; update: (fn: (c: Character) => Character) => void; reg: Registry
}) {
  const st = settingsOf(char, reg)
  const xpMode = st.advancement === 'xp'
  const { locked, setLocked } = useLock()
  const setLevel = (lv: number) => update((c) => {
    const level = Math.max(1, Math.min(reg.rules.maxLevel, lv))
    if (!xpMode) return { ...c, level }
    return { ...c, level, settings: { ...settingsOf(c, reg), xp: reg.rules.xpTable?.[level - 1] ?? 0 } }
  })
  return (
    <div className="level-control">
      <div className={`lock-group ${locked ? 'locked' : ''}`}>
      <div className="level-stepper">
        <span className="muted small">Level</span>
        <div className="row tight">
          <button onClick={() => setLevel(char.level - 1)} disabled={locked || char.level <= 1} title="Remove a level">− Level</button>
          <span className="level-num">{char.level}</span>
          <button className="level-up" onClick={() => setLevel(char.level + 1)} disabled={locked || char.level >= reg.rules.maxLevel}>Level up +</button>
        </div>
      </div>
      {xpMode && (
        <XpBar xp={st.xp} reg={reg} disabled={locked} onChange={(xp) => update((c) => ({
          ...c, settings: { ...settingsOf(c, reg), xp }, level: levelForXp(xp, reg),
        }))} />
      )}
      </div>
      <HoldLock locked={locked} setLocked={setLocked} what="level" />
    </div>
  )
}
