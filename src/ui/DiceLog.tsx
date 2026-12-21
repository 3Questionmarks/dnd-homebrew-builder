import { useEffect, useState } from 'react'
import { rollStrict, type RollResult } from '../engine/dice'
import type { Roller } from '../App'

/** A dice token: 2d6, d20, d%, d{1,2,3} */
const DIE = /\d*d(?:\d+|%|\{[^}]*\})/g

/** Wrap the last dice token in the formula with an AnyDice function, e.g. 2d6 -> [reroll 1 or below on 2d6] */
function wrapLastDie(expr: string, wrap: (die: string) => string) {
  const all = [...expr.matchAll(DIE)]
  const m = all[all.length - 1]
  if (!m) return expr
  return expr.slice(0, m.index) + wrap(m[0]) + expr.slice(m.index! + m[0].length)
}

/** Add a die: bumps the count if the formula already ends with that die, else appends it. */
function addDie(expr: string, sides: string) {
  const e = expr.trim()
  if (!e) return `d${sides}`
  const m = e.match(new RegExp(`(^|[\\s+(-])(\\d*)d${sides.replace('%', '%')}$`))
  if (m) return e.slice(0, e.length - m[0].length) + `${m[1]}${(parseInt(m[2] || '1', 10)) + 1}d${sides}`
  return `${e} + d${sides}`
}

/** Change the flat modifier at the end of the formula by `by`. */
function bumpMod(expr: string, by: number) {
  const e = expr.trim()
  const m = e.match(/\s*([+-])\s*(\d+)$/)
  const cur = m ? (m[1] === '-' ? -1 : 1) * parseInt(m[2], 10) : 0
  const base = m ? e.slice(0, e.length - m[0].length) : e
  const n = cur + by
  if (!base) return String(n)
  return n === 0 ? base : `${base} ${n > 0 ? '+' : '-'} ${Math.abs(n)}`
}

/** Advantage / Disadvantage: turn the d20 into [highest|lowest 1 of 2d20] (keeping any reroll / treat on it), or back. */
const OUTER = /\[(highest|lowest) 1 of (\[[^[\]]*\]|2d20)\]/
const WRAPPED_D20 = /\[(?:reroll|treat)[^[\]]*?(?<![\w{])1?d20(?!\d)[^[\]]*\]/
const PLAIN_D20 = /(?<![\w{])1?d20(?!\d)/
function setD20(expr: string, mode: 'advantage' | 'disadvantage' | 'normal') {
  const wrap = (twoDice: string) => (mode === 'normal' ? twoDice.replace(/2d20/, 'd20') : `[${mode === 'advantage' ? 'highest' : 'lowest'} 1 of ${twoDice}]`)
  const o = expr.match(OUTER)
  if (o) return expr.replace(OUTER, wrap(o[2]))
  const w = expr.match(WRAPPED_D20)
  if (w) return expr.replace(WRAPPED_D20, wrap(w[0].replace(PLAIN_D20, '2d20')))
  if (PLAIN_D20.test(expr)) return expr.replace(PLAIN_D20, wrap('2d20'))
  if (mode === 'normal') return expr
  return expr.trim() ? `${wrap('2d20')} + ${expr.trim()}` : wrap('2d20')
}
const d20Mode = (expr: string) => { const o = expr.match(OUTER); return !o ? 'normal' : o[1] === 'highest' ? 'advantage' : 'disadvantage' }

/**
 * The roll panel (bottom right). Formulas use AnyDice notation; type one or build it with the buttons,
 * then Roll. Shows the latest result (earlier ones are in History).
 */
export function DiceLog({ rolls, roller, critRange, pending }: {
  rolls: RollResult[]; roller: Roller; critRange: number; pending?: { expr: string; label: string; seq: number } | null
}) {
  const [expr, setExpr] = useState('d20')
  const [label, setLabel] = useState('')
  const [open, setOpen] = useState(false)
  const [tools, setTools] = useState(false)
  const [rr, setRr] = useState({ below: 1, times: 1 })
  const [tr, setTr] = useState({ below: 1, as: 2 })
  const last = rolls[0]
  // pop open whenever something is rolled, or set up to roll
  useEffect(() => { if (last) setOpen(true) }, [last])
  useEffect(() => { if (pending) { setExpr(pending.expr); setLabel(pending.label); setOpen(true) } }, [pending])

  let error = ''
  try { if (expr.trim()) rollStrict(expr) } catch (e) { error = (e as Error).message }
  const edit = (next: string) => { setExpr(next); setLabel((l) => l) }
  const doRoll = () => { if (!expr.trim() || error) return; roller.rollNow(expr, label || expr); setLabel('') }
  const mode = d20Mode(expr)

  return (
    <aside className={`dicelog ${open ? 'open' : ''}`}>
      <div className="dice-head" onClick={() => setOpen(!open)}>
        <strong>🎲 Rolls</strong>
        {last && !open && <span>{last.label}: <b>{last.total}</b></span>}
        <span className="spacer" />
        <span>{open ? '▾' : '▴'}</span>
      </div>
      {open && <>
        {label && <div className="dl-label">{label} <button className="linkish small" onClick={() => setLabel('')}>×</button></div>}
        <form className="row tight" onSubmit={(e) => { e.preventDefault(); doRoll() }}>
          <input value={expr} onChange={(e) => setExpr(e.target.value)} placeholder="e.g. [highest 1 of 2d20] + 5" spellCheck={false} className={error ? 'bad' : ''} />
          <button type="submit" className="primary" disabled={!!error || !expr.trim()}>Roll</button>
        </form>
        {error && <div className="dl-error">{error}</div>}
        <div className="quick">
          {['4', '6', '8', '10', '12', '20', '%'].map((d) => <button key={d} type="button" onClick={() => edit(addDie(expr, d))}>d{d === '%' ? '100' : d}</button>)}
          <button type="button" onClick={() => edit(bumpMod(expr, -1))}>−1</button>
          <button type="button" onClick={() => edit(bumpMod(expr, 1))}>+1</button>
          <button type="button" onClick={() => { setExpr(''); setLabel('') }}>Clear</button>
        </div>
        <div className="quick">
          <button type="button" className={mode === 'advantage' ? 'on adv' : ''} onClick={() => edit(setD20(expr, mode === 'advantage' ? 'normal' : 'advantage'))}>Advantage</button>
          <button type="button" className={mode === 'disadvantage' ? 'on dis' : ''} onClick={() => edit(setD20(expr, mode === 'disadvantage' ? 'normal' : 'disadvantage'))}>Disadvantage</button>
          <button type="button" className={tools ? 'on' : ''} onClick={() => setTools(!tools)}>More…</button>
        </div>
        {tools && (
          <div className="dl-tools">
            <div className="dl-tool">
              <span>Reroll</span>
              <label>≤ <input type="number" min={1} value={rr.below} onChange={(e) => setRr({ ...rr, below: Math.max(1, +e.target.value || 1) })} /></label>
              <label>up to <input type="number" min={0} value={rr.times} onChange={(e) => setRr({ ...rr, times: Math.max(0, +e.target.value || 0) })} /> times</label>
              <button type="button" onClick={() => edit(wrapLastDie(expr, (d) => `[reroll ${rr.below} or below on ${d}${rr.times === 1 ? '' : ` up to ${rr.times} times`}]`))}>Apply</button>
            </div>
            <div className="dl-tool">
              <span>Treat</span>
              <label>≤ <input type="number" min={1} value={tr.below} onChange={(e) => setTr({ ...tr, below: Math.max(1, +e.target.value || 1) })} /></label>
              <label>as <input type="number" min={1} value={tr.as} onChange={(e) => setTr({ ...tr, as: Math.max(1, +e.target.value || 1) })} /></label>
              <button type="button" onClick={() => edit(wrapLastDie(expr, (d) => `[treat ${tr.below} or below as ${tr.as} on ${d}]`))}>Apply</button>
            </div>
            <div className="dl-tool">
              <span>Keep</span>
              <button type="button" onClick={() => edit(wrapLastDie(expr, (d) => { const n = parseInt(d, 10) || 1; return `[highest ${Math.max(1, n - 1)} of ${n > 1 ? d : `2${d.replace(/^\d*/, '')}`}]` }))}>Drop lowest</button>
              <button type="button" onClick={() => edit(wrapLastDie(expr, (d) => { const n = parseInt(d, 10) || 1; return `[lowest ${Math.max(1, n - 1)} of ${n > 1 ? d : `2${d.replace(/^\d*/, '')}`}]` }))}>Drop highest</button>
              <button type="button" onClick={() => edit(wrapLastDie(expr, (d) => `[explode ${d}]`))}>Explode</button>
            </div>
            <p className="muted small">These change the last dice in the formula. Written the way AnyDice writes them, so you can also type them.</p>
          </div>
        )}
        {last && (
          <ol className="rolls">
            <li className={last.natural !== undefined && last.natural >= critRange ? 'nat20' : last.natural === 1 ? 'nat1' : ''}>
              <div className="r-top"><span>{last.label}</span><b>{last.total}</b></div>
              <small className="muted">{last.detail}</small>
            </li>
          </ol>
        )}
      </>}
    </aside>
  )
}
