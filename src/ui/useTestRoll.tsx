import { useState } from 'react'
import type { Roller } from '../App'
import type { Computed } from '../engine/compute'
import { rerollD20, roll, rollStrict, type RollResult } from '../engine/dice'
import type { Character } from '../engine/types'
import { DiceDetail } from './DiceDetail'

const readable = (expr: string) => { try { rollStrict(expr); return true } catch { return false } }

/** A D20 Test in a menu of its own: the roll, and what can still change it (Inspiration, another bonus, a reroll). */
export function useTestRoll(name: string, start: RollResult | undefined, { char, comp, update, roller }: { char: Character; comp: Computed; update: (fn: (c: Character) => Character) => void; roller: Roller }) {
  const [res, setRes] = useState(start), [added, setAdded] = useState<{ name: string; total: number }[]>([]), [bonus, setBonus] = useState('')
  const extra = bonus.trim(), bad = !!extra && !readable(extra), die = char.inspirationDie ?? 6
  const put = (r: RollResult) => { roller.push(r); setRes(r); setBonus('') }
  const add = (what: string, expr: string) => {
    const r = roll(expr, `${name}: ${what}`)
    if (/d/i.test(expr)) roller.push(r)
    setAdded((a) => [...a, { name: what, total: r.total }])
  }
  const bonusBox = <input value={bonus} onChange={(e) => setBonus(e.target.value)} placeholder="e.g. 1d4 or 2" aria-label="Other bonus" className={bad ? 'bad' : ''} />
  return {
    res, added, put, extra, bad, bonusBox,
    total: res ? res.total + added.reduce((n, x) => n + x.total, 0) : 0,
    detail: res && <small><DiceDetail text={res.detail} />{added.map((x, i) => <span key={i}> {x.total < 0 ? '−' : '+'} {Math.abs(x.total)} {x.name}</span>)}</small>,
    tweaks: res && (
      <div className="atk-after">
        {char.inspiration && <button onClick={() => { const r = rerollD20(res); if (r) { update((c) => ({ ...c, inspiration: false })); put(r) } }}>Use <span className="effect-text">Heroic Inspiration</span> (reroll the d20)</button>}
        {comp.activeEffects.includes('inspired') && <button onClick={() => { update((c) => ({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => x !== 'inspired') })); add('Bardic Inspiration', `1d${die}`) }}>Use <span className="effect-text">Bardic Inspiration</span> (+1d{die})</button>}
        <form className="conc-add" onSubmit={(e) => { e.preventDefault(); if (extra && !bad) { add('other bonus', extra); setBonus('') } }}>
          {bonusBox}<button disabled={!extra || bad}>Add bonus</button><button type="button" onClick={() => { const r = rerollD20(res); if (r) put(r) }}>Reroll</button></form>
      </div>
    ),
  }
}
