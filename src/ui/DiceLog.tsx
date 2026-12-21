import { useEffect, useState } from 'react'
import type { RollResult } from '../engine/dice'
import type { Roller } from '../App'

export function DiceLog({ rolls, roller, critRange }: {
  rolls: RollResult[]; clear: () => void; roller: Roller; critRange: number
}) {
  const [expr, setExpr] = useState('1d20')
  const [open, setOpen] = useState(false)
  const last = rolls[0]
  // pop open whenever something is rolled
  useEffect(() => { if (last) setOpen(true) }, [last])
  return (
    <aside className={`dicelog ${open ? 'open' : ''}`}>
      <div className="dice-head" onClick={() => setOpen(!open)}>
        <strong>🎲 Rolls</strong>
        {last && !open && <span>{last.label}: <b>{last.total}</b></span>}
        <span className="spacer" />
        <span>{open ? '▾' : '▴'}</span>
      </div>
      {open && <>
        <form className="row tight" onSubmit={(e) => { e.preventDefault(); roller.roll(expr, expr) }}>
          <input value={expr} onChange={(e) => setExpr(e.target.value)} />
          <button type="submit">Roll</button>
        </form>
        <div className="quick">
          {[4, 6, 8, 10, 12, 20, 100].map((d) => <button key={d} onClick={() => roller.roll(`1d${d}`, `d${d}`)}>d{d}</button>)}
        </div>
        {/* earlier rolls are in the History widget; this shows the latest */}
        <ol className="rolls">
          {rolls.slice(0, 1).map((r) => (
            <li key={r.id} className={r.natural !== undefined && r.natural >= critRange ? 'nat20' : r.natural === 1 ? 'nat1' : ''}>
              <div className="r-top"><span>{r.label}</span><b>{r.total}</b></div>
              <small className="muted">{r.detail}</small>
            </li>
          ))}
        </ol>
      </>}
    </aside>
  )
}
