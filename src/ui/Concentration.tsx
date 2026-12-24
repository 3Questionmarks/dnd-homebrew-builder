import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Roller } from '../App'
import type { Computed } from '../engine/compute'
import { rerollD20, roll, rollStrict, signed, type RollMode, type RollResult } from '../engine/dice'
import type { Character } from '../engine/types'
import { DiceDetail } from './DiceDetail'
import { d20Test, K, RollTags } from './rolls'

/** A check that damage called for. `rolled`: it was rolled straight away. */
export interface Check { dc: number; damage: number; rolled?: RollResult }

const NAME = 'Concentration save'
export function rollConcentration(comp: Computed, mode: RollMode, dc: number, bonus = '') {
  const t = d20Test(comp, mode, comp.stat('save.con'), K.concentration)
  return roll(bonus ? `${t.expr} + ${bonus}` : t.expr, `${NAME} (DC ${dc})${t.suffix}`)
}
const readable = (expr: string) => { try { rollStrict(expr); return true } catch { return false } }

/** Damage while concentrating: the Constitution save, what can change it, and what happens to the concentration. */
export function ConcentrationCheck({ check, char, comp, update, roller, onRolled, onEnd, onClose }: {
  check: Check; char: Character; comp: Computed; update: (fn: (c: Character) => Character) => void; roller: Roller
  onRolled: () => void; /** it failed: stop concentrating */ onEnd: () => void; onClose: () => void
}) {
  const { dc, damage } = check
  const [mode, setMode] = useState<RollMode>(roller.mode), [bonus, setBonus] = useState('')
  const [res, setRes] = useState(check.rolled), [added, setAdded] = useState<{ name: string; total: number }[]>([])
  const box = useRef<HTMLDivElement>(null)
  // the box itself, not a button: Enter pressed for the damage, or twice for the roll, shouldn't answer the next question
  useEffect(() => { box.current?.focus() }, [res, added])
  const extra = bonus.trim(), bad = !!extra && !readable(extra)
  const total = res ? res.total + added.reduce((n, x) => n + x.total, 0) : 0
  const passed = !!res && total >= dc && !comp.rollMods(K.concentration).autoFail.length
  const on = char.concentratingOn?.name, die = char.inspirationDie ?? 6
  const go = () => { const r = rollConcentration(comp, mode, dc, extra); roller.push(r); setRes(r); setBonus(''); onRolled() }
  const again = (r: RollResult) => { roller.push(r); setRes(r) }
  const add = (name: string, expr: string) => {
    const r = roll(expr, `${NAME}: ${name}`)
    if (/d/i.test(expr)) roller.push(r)
    setAdded((a) => [...a, { name, total: r.total }])
  }
  const bonusBox = <input value={bonus} onChange={(e) => setBonus(e.target.value)} placeholder="e.g. 1d4 or 2" aria-label="Other bonus" className={bad ? 'bad' : ''} />
  return createPortal(
    <div className="trig-back" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' && passed) onClose() }}>
      <div className="trig-card conc-card" role="dialog" aria-modal="true" aria-label="Concentration check" tabIndex={-1} ref={box}>
        <h3>Concentration check{on && `: ${on}`}</h3>
        <div className="conc-dc"><b>DC {dc}</b><span className="muted">{damage} damage</span></div>
        <div className="atk-opt"><span className="atk-opt-name">Constitution save</span><span className="conc-mods">{signed(comp.stat('save.con'))} <RollTags comp={comp} keys={K.concentration} /></span></div>
        {!res ? (
          <form onSubmit={(e) => { e.preventDefault(); if (!bad) go() }}>
            <div className="atk-opt"><span className="atk-opt-name">Roll</span>
              <div className="seg">{(['disadvantage', 'normal', 'advantage'] as const).map((m) =>
                <button type="button" key={m} className={`${mode === m ? 'on' : ''} ${m === 'advantage' ? 'adv' : m === 'disadvantage' ? 'dis' : ''}`} aria-pressed={mode === m} onClick={() => setMode(m)}>{m[0].toUpperCase() + m.slice(1)}</button>)}</div></div>
            <label className="atk-opt"><span className="atk-opt-name">Other bonus</span>{bonusBox}</label>
            <div className="row"><button className="on" data-d20 disabled={bad}>Roll the save</button><button type="button" onClick={onClose}>Skip the save</button></div>
          </form>
        ) : <>
          <div className={`atk-num conc-res ${passed ? 'pass' : 'fail'}`} role="status">
            <span className="s2-label">{passed ? 'Success' : 'Failed'}</span><b>{total}</b>
            <small><DiceDetail text={res.detail} />{added.map((x, i) => <span key={i}> {x.total < 0 ? '−' : '+'} {Math.abs(x.total)} {x.name}</span>)}</small>
          </div>
          {passed ? <div className="row"><button className="on" onClick={onClose}>Close</button></div> : <>
            <div className="atk-after">
              {char.inspiration && <button onClick={() => { const r = rerollD20(res); if (r) { update((c) => ({ ...c, inspiration: false })); again(r) } }}>Use <span className="effect-text">Heroic Inspiration</span> (reroll the d20)</button>}
              {comp.activeEffects.includes('inspired') && <button onClick={() => { update((c) => ({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => x !== 'inspired') })); add('Bardic Inspiration', `1d${die}`) }}>Use <span className="effect-text">Bardic Inspiration</span> (+1d{die})</button>}
              <form className="conc-add" onSubmit={(e) => { e.preventDefault(); if (extra && !bad) { add('other bonus', extra); setBonus('') } }}>
                {bonusBox}<button disabled={!extra || bad}>Add bonus</button><button type="button" onClick={() => { const r = rerollD20(res); if (r) again(r) }}>Reroll</button></form>
            </div>
            <div className="row"><button className="ask-danger" onClick={onEnd}>End {on ?? 'concentration'}</button><button onClick={onClose}>Keep concentrating anyway</button></div>
          </>}
        </>}
      </div>
    </div>, document.body)
}
