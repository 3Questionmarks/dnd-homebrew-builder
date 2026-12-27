import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Roller } from '../App'
import type { Computed } from '../engine/compute'
import { roll, signed, type RollMode } from '../engine/dice'
import type { Character, ItemDef, Registry } from '../engine/types'
import { RichDoc } from './RichText'
import { d20Test, K, RollTags } from './rolls'
import { useTestRoll } from './useTestRoll'

/** A save an item makes you make, such as a cursed Berserker Axe's when you're damaged, and giving in to it. */
export function CurseSave({ on, reg, char, comp, update, roller, onRolled, onFail, onClose, why = 'if another creature damaged you', yes = 'Give in' }: {
  on: { it: ItemDef; hurt: { name: string; ability: string; dc: number; text?: string } }; /** when it's made, and what the button to fail it says */ why?: string; yes?: string; reg: Registry; char: Character; comp: Computed; update: (fn: (c: Character) => Character) => void; roller: Roller
  onRolled: (keys: string[]) => void; onFail: () => void; onClose: () => void
}) {
  const { dc, ability, name, text } = on.hurt, keys = K.save(ability), label = `${reg.rules.abilities.find((a) => a.id === ability)?.name} save`
  const [mode, setMode] = useState<RollMode>(roller.mode)
  const passes = (n: number) => n >= dc && !comp.rollMods(keys).autoFail.length
  const { res, added, total, put, extra, bad, bonusBox, detail, tweaks } = useTestRoll(`${on.it.name} save`, undefined, { char, comp, update, roller, keys, passed: passes })
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => { box.current?.focus() }, [res, added])
  const passed = !!res && passes(total)
  const go = () => { const t = d20Test(comp, mode, comp.stat(`save.${ability}`), keys); put(roll(extra ? `${t.expr} + ${extra}` : t.expr, `${on.it.name}: ${label} (DC ${dc})${t.suffix}`)); onRolled(keys) }
  return createPortal(
    <div className="trig-back" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape' && passed) onClose() }}>
      <div className="trig-card conc-card" role="dialog" aria-modal="true" aria-label={`${on.it.name} save`} tabIndex={-1} ref={box}>
        <h3>{on.it.name}: {name}</h3>
        <div className="conc-dc"><b>DC {dc}</b><span className="muted">{why}</span></div>
        <div className="atk-opt"><span className="atk-opt-name">{label}</span><span className="conc-mods">{signed(comp.stat(`save.${ability}`))} <RollTags comp={comp} keys={keys} /></span></div>
        {!res ? (
          <form onSubmit={(e) => { e.preventDefault(); if (!bad) go() }}>
            <div className="atk-opt"><span className="atk-opt-name">Roll</span>
              <div className="seg">{(['disadvantage', 'normal', 'advantage'] as const).map((m) =>
                <button type="button" key={m} className={`${mode === m ? 'on' : ''} ${m === 'advantage' ? 'adv' : m === 'disadvantage' ? 'dis' : ''}`} aria-pressed={mode === m} onClick={() => setMode(m)}>{m[0].toUpperCase() + m.slice(1)}</button>)}</div></div>
            <label className="atk-opt"><span className="atk-opt-name">Other bonus</span>{bonusBox}</label>
            <div className="row"><button className="on" data-d20 disabled={bad}>Roll the save</button><button type="button" onClick={onClose}>Skip the save</button></div>
          </form>
        ) : <>
          <div className={`atk-num conc-res ${passed ? 'pass' : 'fail'}`} role="status"><span className="s2-label">{passed ? 'Success' : 'Failed'}</span><b>{total}</b>{detail}</div>
          {passed ? <div className="row"><button className="on" onClick={onClose}>Close</button></div> : <>
            {text && <div className="small"><RichDoc text={text} /></div>}
            {tweaks}
            <div className="row"><button className="ask-danger" onClick={onFail}>{yes}</button><button onClick={onClose}>Ignore it</button></div>
          </>}
        </>}
      </div>
    </div>, document.body)
}
