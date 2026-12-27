import { useEffect, useRef, useState } from 'react'
import type { Roller } from '../App'
import type { Computed } from '../engine/compute'
import { powerStop, usePower } from '../engine/powers'
import { rerollD20, roll, setD20, rollStrict, type RollResult } from '../engine/dice'
import type { Character } from '../engine/types'
import { DiceDetail } from './DiceDetail'

const readable = (expr: string) => { try { rollStrict(expr); return true } catch { return false } }

type Help = Computed['rollHelp'][number]
const spend = (c: Character, resource: string, n: number): Character => ({ ...c, resourcesUsed: { ...c.resourcesUsed, [resource]: Math.max(0, (c.resourcesUsed[resource] ?? 0) + n) } })
export const signedDice = (add: string) => (/^[-+]/.test(add) ? add : `+${add}`)
const powerFor = (comp: Computed, h: Help) => comp.powers.find((x) => x.it.name === h.source.split(': ').at(-1) && x.p.id === h.power && x.works)
const left = (char: Character, comp: Computed, h: Help) => { if (h.power) { const x = powerFor(comp, h); return !!x && !powerStop(char, comp, x) } const r = comp.resources.find((x) => x.name === h.resource); return !h.resource || (!!r && r.max - (char.resourcesUsed[r.name] ?? 0) > 0) }
/** The character's own features that can still change a roll with these keys once it's made. */
const helpsAfter = (char: Character, comp: Computed, keys: string[]) => comp.rollHelp.filter((h) => (h.add || h.reroll || h.d20) && h.on.some((k) => keys.includes(k)) && left(char, comp, h))
const helpDoes = (h: Help) => [h.d20 && `the d20 becomes ${h.d20}`, h.reroll && 'reroll the d20', h.add && signedDice(h.add)].filter(Boolean).join(', ')

/** What a character has for after a roll, in words, for before it's made. */
export const afterRoll = (char: Character, comp: Computed, keys: string[]) => [
  ...(char.inspiration ? ['Heroic Inspiration'] : []),
  ...(comp.activeEffects.includes('inspired') ? [`Bardic Inspiration (+1d${char.inspirationDie ?? 6})`] : []),
  ...helpsAfter(char, comp, keys).map((h) => `${h.name} (${helpDoes(h)})`),
]

/** A D20 Test in a menu of its own: the roll, and what can still change it (Inspiration, another bonus, a reroll). */
export function useTestRoll(name: string, start: RollResult | undefined, { char, comp, update, roller, keys, passed }: { /** the roll keys effects look at */ keys: string[]; /** whether it passes as it stands; null: there's no telling, undefined: not known yet */ passed?: (total: number) => boolean | null | undefined; char: Character; comp: Computed; update: (fn: (c: Character) => Character) => void; roller: Roller }) {
  const [res, setRes] = useState(start), [added, setAdded] = useState<{ name: string; total: number }[]>([]), [bonus, setBonus] = useState('')
  const extra = bonus.trim(), bad = !!extra && !readable(extra), die = char.inspirationDie ?? 6
  const put = (r: RollResult) => { roller.push(r); setRes(r); setBonus('') }
  const add = (what: string, expr: string) => {
    const r = roll(expr, `${name}: ${what}`)
    if (/d/i.test(expr)) roller.push(r)
    setAdded((a) => [...a, { name: what, total: r.total }])
  }
  const total = res ? res.total + added.reduce((n, x) => n + x.total, 0) : 0, now = res && passed?.(total)
  // a feature that isn't spent on a roll that still fails: given back then, and spent after all if something else saves the roll
  const [kept, setKept] = useState<Help | null>(null), back = useRef(false)
  useEffect(() => {
    if (!kept?.resource || typeof now !== 'boolean' || back.current === !now) return
    back.current = !now
    update((c) => spend(c, kept.resource!, now ? 1 : -1))
  }, [kept, now, total]) // eslint-disable-line react-hooks/exhaustive-deps
  const [used, setUsed] = useState<string[]>([])
  const use = (h: Help) => {
    const again = !res ? null : h.d20 ? setD20(res, h.d20, h.name) : h.reroll ? rerollD20(res) : null, x = h.power ? powerFor(comp, h) : undefined
    if ((h.reroll || h.d20) && !again) return
    if (x) update((c) => usePower(c, comp, x))
    if (h.resource) { update((c) => spend(c, h.resource!, 1)); if (h.keepIfFailed) { back.current = false; setKept(h) } }
    setUsed((u) => [...u, h.source + h.name])
    if (again) put(again)
    if (h.add) add(h.name, h.add)
  }
  const helps = helpsAfter(char, comp, keys).filter((h) => !used.includes(h.source + h.name) && (!h.failed || now === false || now === null) && (h.only === undefined || res?.natural === h.only))
  const bonusBox = <input value={bonus} onChange={(e) => setBonus(e.target.value)} placeholder="e.g. 1d4 or 2" aria-label="Other bonus" className={bad ? 'bad' : ''} />
  return {
    res, added, put, extra, bad, bonusBox,
    total,
    detail: res && <small><DiceDetail text={res.detail} />{added.map((x, i) => <span key={i}> {x.total < 0 ? '−' : '+'} {Math.abs(x.total)} {x.name}</span>)}</small>,
    tweaks: res && (
      <div className="atk-after">
        {char.inspiration && <button onClick={() => { const r = rerollD20(res); if (r) { update((c) => ({ ...c, inspiration: false })); put(r) } }}>Use <span className="effect-text">Heroic Inspiration</span> (reroll the d20)</button>}
        {comp.activeEffects.includes('inspired') && <button onClick={() => { update((c) => ({ ...c, activeEffects: (c.activeEffects ?? []).filter((x) => x !== 'inspired') })); add('Bardic Inspiration', `1d${die}`) }}>Use <span className="effect-text">Bardic Inspiration</span> (+1d{die})</button>}
        {helps.map((h) => <button key={h.source + h.name} onClick={() => use(h)}>Use <span className="effect-text">{h.name}</span> ({helpDoes(h)}{h.resource && `, 1 ${h.resource}`})</button>)}
        {kept && now === false && <small className="muted">{kept.resource} isn't used up, as the roll still fails.</small>}
        <form className="conc-add" onSubmit={(e) => { e.preventDefault(); if (extra && !bad) { add('other bonus', extra); setBonus('') } }}>
          {bonusBox}<button disabled={!extra || bad}>Add bonus</button><button type="button" onClick={() => { const r = rerollD20(res); if (r) put(r) }}>Reroll</button></form>
      </div>
    ),
  }
}
