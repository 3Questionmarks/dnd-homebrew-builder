import { useState } from 'react'
import type { Computed } from '../engine/compute'
import type { Character, CharacterSettings, Registry } from '../engine/types'
import { classesOf, levelOrder, toLevel } from '../engine/classes'
import { levelForXp, levelsWaiting, maxLevelOf, patchSettings, settingsOf, xpTableOf } from '../engine/settings'
import { HoldLock, useLock } from './HoldLock'
import { LevelUp, LevelUpButton } from './LevelUp'

export function XpBar({ xp, reg, st, onChange, compact, disabled }: {
  xp: number; reg: Registry; st: CharacterSettings; onChange?: (xp: number) => void; compact?: boolean; disabled?: boolean
}) {
  const [add, setAdd] = useState('')
  const t = xpTableOf(st, reg)
  const lv = levelForXp(xp, reg, st)
  const cur = t[lv - 1] ?? 0
  const next = t[lv]
  const pct = next === undefined || next <= cur ? 100 : Math.min(100, ((xp - cur) / (next - cur)) * 100)
  return (
    <div className={`xp ${compact ? 'compact' : ''}`}>
      <div className="xp-top">
        <span><strong>XP</strong></span>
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

/** Level up and down buttons, or with XP a bar and a prompt to level up when there's enough. */
export function LevelControl({ char, update, reg, comp }: {
  char: Character; update: (fn: (c: Character) => Character) => void; reg: Registry; comp: Computed
}) {
  const st = settingsOf(char, reg)
  const xpMode = st.advancement === 'xp'
  const { locked, setLocked } = useLock(), [leveling, setLeveling] = useState(false), waiting = levelsWaiting(char, st, reg)
  const most = maxLevelOf(st, reg), byXp = levelForXp(st.xp, reg, st)
  // levels gained are in the class of the last one, unless another is picked
  const [picked, setPicked] = useState(''), classes = classesOf(char).filter((k) => reg.classes[k.id])
  const last = levelOrder(char).at(-1) ?? '', into = classes.some((k) => k.id === picked) ? picked : last
  const table = xpTableOf(st, reg)
  const go = (c: Character, level: number) => toLevel(c, Math.max(1, level), reg, into)
  return (
    <div className="level-control">
      <div className="level-display">
        <span className="muted small">Level</span>
        <span className="level-num big">{char.level}</span>
      </div>
      {xpMode && <XpBar xp={st.xp} reg={reg} st={st} compact />}
      <div className={`lock-group ${locked ? 'locked' : ''}`}>
        {xpMode ? (
          <AddXp disabled={locked} onAdd={(n) => {
            update((c) => patchSettings(c, reg, { xp: Math.max(0, settingsOf(c, reg).xp + n) }))
            if (levelForXp(st.xp + n, reg, st) > Math.max(char.level, byXp)) setLeveling(true)
          }} />
        ) : (
          <>
            <button onClick={() => update((c) => go(c, c.level - 1))} disabled={locked || char.level <= 1} title="Remove a level">− Level</button>
            <button className="level-up" onClick={() => update((c) => go(c, c.level + 1))} disabled={locked || char.level >= most} title={char.level >= most ? `Level ${most} is the highest these rules allow` : undefined}>Level up +</button>
          </>
        )}
        {!xpMode && classes.length > 1 && char.level < most && <label className="inline next-class">Next level in
          <select value={into} disabled={locked} onChange={(e) => setPicked(e.target.value)}>{classes.map((k) => <option key={k.id} value={k.id}>{reg.classes[k.id].name}</option>)}</select></label>}
        {xpMode && byXp < char.level && <div className="row tight xp-off">
          <small className="warn">{st.xp.toLocaleString()} XP is level {byXp}.</small>
          <button disabled={locked} onClick={() => update((c) => go(c, byXp))}>Go to level {byXp}</button>
          {char.level <= most && <button disabled={locked} onClick={() => update((c) => patchSettings(c, reg, { xp: table[char.level - 1] ?? 0 }))}>Set XP to {(table[char.level - 1] ?? 0).toLocaleString()}</button>}
        </div>}
      </div>
      <LevelUpButton waiting={waiting} onClick={() => setLeveling(true)} />
      {leveling && waiting > 0 && <LevelUp {...{ char, update, reg, comp }} onClose={() => setLeveling(false)} />}
      <HoldLock locked={locked} setLocked={setLocked} what={xpMode ? 'XP' : 'level'} />
    </div>
  )
}

function AddXp({ onAdd, disabled }: { onAdd: (n: number) => void; disabled?: boolean }) {
  const [add, setAdd] = useState('')
  return (
    <form className="row tight" style={{ marginTop: 0 }} onSubmit={(e) => {
      e.preventDefault()
      const n = parseInt(add, 10)
      if (n && !disabled) onAdd(n)
      setAdd('')
    }}>
      <input value={add} onChange={(e) => setAdd(e.target.value)} placeholder="+ XP" inputMode="numeric" disabled={disabled} style={{ width: '6rem' }} />
      <button type="submit" disabled={disabled}>Add XP</button>
    </form>
  )
}
