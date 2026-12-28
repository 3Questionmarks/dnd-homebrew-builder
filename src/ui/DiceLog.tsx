import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { describeExpr, rollStrict, type RollResult } from '../engine/dice'
import type { Roller } from '../App'
import { useDiceRolling } from '../dice3d'
import { ItemText } from './ItemText'
import { RollTo, sentTo, useRollTo, type SendTo } from './RollTo'
import { Icon } from './Icon'
import { DiceDetail, RollTotal, SplitTotals } from './DiceDetail'
import { DistChart } from './DistChart'
import { exprDist } from '../engine/diceDist'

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

type Mode = 'advantage' | 'disadvantage'
/** A die with Advantage / Disadvantage in AnyDice notation: [highest 1 of 2d6] */
export const advDie = (sides: string, mode: Mode) => `[${mode === 'advantage' ? 'highest' : 'lowest'} 1 of 2d${sides}]`
const appendTerm = (expr: string, term: string) => (expr.trim() ? `${expr.trim()} + ${term}` : term)

/**
 * The roll panel (bottom right). Formulas use AnyDice notation; type one or build it with the buttons,
 * then Roll. Shows the latest result (earlier ones are in History).
 */
export function DiceLog({ rolls, roller, critRange, pending, sendTo }: {
  rolls: RollResult[]; roller: Roller; critRange: number; pending?: { expr: string; label: string; seq: number } | null; /** in a campaign: who is rolling there */ sendTo?: SendTo | null
}) {
  const to = useRollTo(sendTo)
  const [expr, setExpr] = useState('d20')
  const [label, setLabel] = useState('')
  const [open, setOpen] = useState(false)
  const [tools, setTools] = useState(false)
  const [stats, setStats] = useState(() => localStorage.getItem('dnd.rollStats') === '1')
  useEffect(() => { localStorage.setItem('dnd.rollStats', stats ? '1' : '0') }, [stats])
  const [rr, setRr] = useState({ below: 1, times: 1 })
  const [tr, setTr] = useState({ below: 1, as: 2 })
  const last = rolls[0]
  // a roll while the panel is closed shows as a notice above it instead of opening it
  const [toast, setToast] = useState<RollResult | null>(null)
  const openRef = useRef(open); openRef.current = open
  const rolling = useDiceRolling(), shown = useRef<RollResult>(undefined)
  useEffect(() => {
    if (!last || last === shown.current) return
    if (rolling) { setToast(null); return }
    shown.current = last
    if (openRef.current) return
    setToast(last)
  }, [last, rolling])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(t)
  }, [toast])
  useEffect(() => { if (open) setToast(null) }, [open])
  useEffect(() => { if (pending) { setExpr(pending.expr); setLabel(pending.label); setOpen(true) } }, [pending])

  let error = ''
  try { if (expr.trim()) rollStrict(expr) } catch (e) { error = (e as Error).message }
  const edit = (next: string) => setExpr(next)
  // the formula box grows to fit the whole formula
  const grow = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => { const el = grow.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px` } }, [expr, open])
  const doRoll = () => { if (!expr.trim() || error) return; roller.rollNow(expr, label.trim() || describeExpr(expr)) }
  // Advantage / Disadvantage arm the next die button you press
  const [arm, setArm] = useState<Mode | null>(null)
  const pressDie = (d: string) => {
    if (arm) { edit(appendTerm(expr, advDie(d, arm))); setArm(null) } else edit(addDie(expr, d))
  }

  return (
    <aside className={`dicelog ${open ? 'open' : ''}`}>
      {toast && !open && (
        <div className={`roll-toast ${toast.natural !== undefined && toast.natural >= critRange ? 'nat20' : toast.natural === 1 ? 'nat1' : ''}`} role="status" onClick={() => setToast(null)}>
          <div className="r-top"><span><ItemText text={toast.label} /></span><RollTotal expr={toast.expr} total={toast.total} label={toast.label} /></div>
          <SplitTotals split={toast.split} />
          <small className="muted"><DiceDetail text={toast.detail} /></small>
        </div>
      )}
      <div className="dice-head" onClick={() => setOpen(!open)}>
        <strong><Icon name="dice" /> Rolls</strong>
        {last && !open && <span className="dice-last"><ItemText text={last.label} />: <RollTotal expr={last.expr} total={last.total} label={last.label} /></span>}
        <span className="spacer" />
        {sendTo && to !== 'all' && <small className="muted">{sentTo(sendTo, to)}</small>}
        <span>{open ? '▾' : '▴'}</span>
      </div>
      {open && <>
        <form className="dl-form" onSubmit={(e) => { e.preventDefault(); doRoll() }}>
          <input className="dl-for" value={label} onChange={(e) => setLabel(e.target.value)} placeholder={expr.trim() && !error ? describeExpr(expr) : 'Roll for… (optional, e.g. Greatsword damage)'} aria-label="What the roll is for" />
          <textarea
            ref={grow} rows={1} value={expr} spellCheck={false} className={error ? 'bad' : ''} aria-label="Roll formula"
            placeholder="e.g. [highest 1 of 2d20] + 5"
            onChange={(e) => setExpr(e.target.value.replace(/\n/g, ' '))}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); doRoll() } }}
          />
          <button type="submit" className="primary" disabled={!!error || !expr.trim()}>Roll</button>
        </form>
        {error && <div className="dl-error">{error}</div>}
        <div className="quick">
          {['4', '6', '8', '10', '12', '20', '%'].map((d) => <button key={d} type="button" className={arm ? `armed ${arm === 'advantage' ? 'adv' : 'dis'}` : ''} onClick={() => pressDie(d)}>d{d === '%' ? '100' : d}</button>)}
          <button type="button" onClick={() => edit(bumpMod(expr, -1))}>−1</button>
          <button type="button" onClick={() => edit(bumpMod(expr, 1))}>+1</button>
          <button type="button" onClick={() => { setExpr(''); setLabel('') }}>Clear</button>
        </div>
        <div className="quick">
          <button type="button" className={arm === 'advantage' ? 'on adv' : ''} onClick={() => setArm(arm === 'advantage' ? null : 'advantage')}>Advantage</button>
          <button type="button" className={arm === 'disadvantage' ? 'on dis' : ''} onClick={() => setArm(arm === 'disadvantage' ? null : 'disadvantage')}>Disadvantage</button>
          <button type="button" className={tools ? 'on' : ''} onClick={() => setTools(!tools)}>More</button>
          <button type="button" className={stats ? 'on' : ''} onClick={() => setStats(!stats)}>Stats</button>
        </div>
        {arm && <div className="dl-hint">Pick a die to add it with {arm === 'advantage' ? 'Advantage' : 'Disadvantage'}.</div>}
        {sendTo && <RollTo at={sendTo} />}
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
            <p className="muted small">These change the last dice in the formula.</p>
          </div>
        )}
        {stats && <RollStats expr={expr} />}
        {last && (
          <ol className="rolls">
            <li key={rolls.length} className={last.natural !== undefined && last.natural >= critRange ? 'nat20' : last.natural === 1 ? 'nat1' : ''}>
              <div className="r-top"><span><ItemText text={last.label} /></span><RollTotal expr={last.expr} total={last.total} label={last.label} /></div>
              <SplitTotals split={last.split} />
              <small className="muted"><DiceDetail text={last.detail} /></small>
            </li>
          </ol>
        )}
      </>}
    </aside>
  )
}

/** Quick-roll dice down the right edge: click a die to roll it, or its ▲ / ▼ for Advantage / Disadvantage. */
export function QuickDice({ roller, dice }: { roller: Roller; dice: string[] }) {
  const [open, setOpen] = useState(() => localStorage.getItem('dnd.quickDice') !== '0')
  const toggle = () => { localStorage.setItem('dnd.quickDice', open ? '0' : '1'); setOpen(!open) }
  const name = (d: string) => `d${d === '%' ? '100' : d}`
  return (
    <nav className={`quick-dice ${open ? 'open' : ''}`} aria-label="Quick dice">
      <button type="button" className="qd-toggle" onClick={toggle} aria-expanded={open}>{open ? '›' : <Icon name="dice" />}</button>
      {open && dice.map((d) => (
        <div key={d} className="qd-die">
          <button type="button" className="qd-adv" aria-label={`${name(d)} with Advantage`} onClick={() => roller.rollNow(advDie(d, 'advantage'), `${name(d)} with Advantage`)}>▲</button>
          <button type="button" className="qd-main" onClick={() => roller.rollNow(`d${d}`, name(d))}>{name(d)}</button>
          <button type="button" className="qd-dis" aria-label={`${name(d)} with Disadvantage`} onClick={() => roller.rollNow(advDie(d, 'disadvantage'), `${name(d)} with Disadvantage`)}>▼</button>
        </div>
      ))}
    </nav>
  )
}

/** Expected values for the formula in the box, like AnyDice: average, spread, range and a chart. */
function RollStats({ expr }: { expr: string }) {
  const e = useDeferredValue(expr)
  const dist = useMemo(() => exprDist(e), [e])
  if (!expr.trim()) return null
  if (!dist) return <p className="muted small dl-stats">Stats show once the formula can be read.</p>
  return <div className="dl-stats"><DistChart dist={dist} label={describeExpr(e)} modes /></div>
}
