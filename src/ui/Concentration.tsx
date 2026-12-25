import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Roller } from '../App'
import type { Computed } from '../engine/compute'
import { roll, signed, type RollMode, type RollResult } from '../engine/dice'
import type { Character } from '../engine/types'
import { d20Test, K, RollTags } from './rolls'
import { useTestRoll } from './useTestRoll'

/** A check that damage called for. `rolled`: it was rolled straight away. */
export interface Check { dc: number; damage: number; rolled?: RollResult }

const NAME = 'Concentration save'
export function rollConcentration(comp: Computed, mode: RollMode, dc: number, bonus = '') {
  const t = d20Test(comp, mode, comp.stat('save.con'), K.concentration)
  return roll(bonus ? `${t.expr} + ${bonus}` : t.expr, `${NAME} (DC ${dc})${t.suffix}`)
}

/** Damage while concentrating: the Constitution save, what can change it, and what happens to the concentration. */
export function ConcentrationCheck({ check, char, comp, update, roller, onRolled, onEnd, onClose }: {
  check: Check; char: Character; comp: Computed; update: (fn: (c: Character) => Character) => void; roller: Roller
  onRolled: () => void; /** it failed: stop concentrating */ onEnd: () => void; onClose: () => void
}) {
  const { dc, damage } = check
  const [mode, setMode] = useState<RollMode>(roller.mode)
  const passes = (n: number) => n >= dc && !comp.rollMods(K.concentration).autoFail.length
  const { res, added, total, put, extra, bad, bonusBox, detail, tweaks } = useTestRoll(NAME, check.rolled, { char, comp, update, roller, keys: K.concentration, passed: passes })
  const box = useRef<HTMLDivElement>(null)
  // the box itself, not a button: Enter pressed for the damage, or twice for the roll, shouldn't answer the next question
  useEffect(() => { box.current?.focus() }, [res, added])
  const passed = !!res && passes(total)
  const on = char.concentratingOn?.name
  const go = () => { put(rollConcentration(comp, mode, dc, extra)); onRolled() }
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
            {detail}
          </div>
          {passed ? <div className="row"><button className="on" onClick={onClose}>Close</button></div> : <>
            {tweaks}
            <div className="row"><button className="ask-danger" onClick={onEnd}>End {on ?? 'concentration'}</button><button onClick={onClose}>Keep concentrating anyway</button></div>
          </>}
        </>}
      </div>
    </div>, document.body)
}
