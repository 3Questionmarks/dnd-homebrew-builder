// A spell's rolls, in a box of their own under its casting menu once it's cast, with what can still change them.
import { useSettled } from '../../dice3d'
import type { ReactNode } from 'react'
import { diceOf, mergeSplit, rerollDie, roll, type RollResult } from '../../engine/dice'
import { HitRows } from './SpellHits'
import { d20sOf, rerollD20, type SpellHit } from './rollSpell'

/** What's added to hit and to damage. */
export interface Adds { hit: string; damage: string }
/** `applied`: what the menu's Add had in it, that these rolls have already */
export interface Rolled { list: SpellHit[]; earlier: SpellHit[][]; heals?: Parameters<typeof HitRows>[0]['heals']; extra?: ReactNode; cast: boolean; applied: Adds }

/** A number added to a roll after it's seen, in its total and its detail. */
const plus = (r: RollResult, n: number, what: string): RollResult => ({ ...r, total: r.total + n, detail: `${r.detail}\n${n < 0 ? '−' : '+'}${Math.abs(n)} ${what}` })
/** More damage added to a hit's damage. */
const more = (r: RollResult, x: RollResult, what: string): RollResult => ({ ...r, total: r.total + x.total, detail: `${r.detail}\n+${x.total} ${what}: ${x.detail.split('\n').at(-1)}`, dice: [...(r.dice ?? []), ...(x.dice ?? [])], split: mergeSplit([...(r.split ?? [{ type: 'other', total: r.total }]), ...(x.split ?? [{ type: 'other', total: x.total }])]) })

export function SpellResult(props: Parameters<typeof Result>[0]) {
  // a reroll keeps the old numbers on show until the dice stop; the first roll shows nothing till then
  const { shown, waiting } = useSettled(props.rolled)
  return <Result {...props} rolled={shown ?? props.rolled} hide={waiting && !shown} />
}
function Result({ hide, spell, rolled, set, now, again, damageAgain, attackAgain, rehit, damageMore, push, inspired, spendInspiration, after }: {
  spell: string; rolled: Rolled; set: (r: Rolled) => void; /** nothing to show yet: the first roll is still rolling */ hide?: boolean
  /** what the menu's Add has in it now */ now: Adds
  /** all its rolls again, as set up now */ again: () => SpellHit[]
  /** a hit's damage again */ damageAgain: (h: SpellHit) => RollResult | undefined
  /** a hit's attack roll again, and its damage if that changes whether it hits */ attackAgain: (h: SpellHit) => SpellHit
  /** a hit with another attack roll */ rehit: (h: SpellHit, hit: RollResult) => SpellHit
  /** more damage for a hit, on a critical hit doubled */ damageMore: (expr: string, h: SpellHit) => RollResult
  push: (r: RollResult) => void
  /** the Bardic Inspiration die, while it can be used */ inspired?: number; spendInspiration: () => void
  after: (list: SpellHit[]) => ReactNode
}) {
  const { list, applied } = rolled, attacks = list.some((h) => h.hit), damages = list.some((h) => h.damage)
  const swap = (next: SpellHit[]) => set({ ...rolled, list: next, earlier: [list, ...rolled.earlier].slice(0, 5), applied: now })
  const many = list.filter((h) => h.hit).length > 1
  const name = (h: SpellHit) => h.name.slice(spell.length).replace(/^:? /, '') || spell
  // the menu's Add changed since these were rolled: what's new in it, onto these rolls
  const hitMore = attacks && now.hit && now.hit !== applied.hit ? now.hit.replace(/^\+\s*/, '') : '', dmgMore = damages && now.damage.trim() && now.damage.trim() !== applied.damage.trim() ? now.damage.trim().replace(/^\+\s*/, '') : ''
  const addNow = () => {
    set({ ...rolled, applied: now, list: list.map((x) => {
      let h = x
      if (hitMore && h.hit) { const r = roll(hitMore, `${h.name} attack: added`); if (/d/i.test(hitMore)) push(r); h = { ...h, hit: plus(h.hit, r.total, `added (${hitMore})`) } }
      if (dmgMore && h.damage) { const r = damageMore(dmgMore, h); push(r); h = { ...h, damage: more(h.damage, r, 'added') } }
      return h
    }) })
  }
  const inspire = (h: SpellHit) => {
    const r = roll(`1d${inspired}`, `${h.name} attack: Bardic Inspiration`); push(r); spendInspiration()
    set({ ...rolled, list: list.map((x) => (x === h && x.hit ? { ...x, hit: plus(x.hit, r.total, 'Bardic Inspiration') } : x)) })
  }
  return <section className={`sp-result ${hide ? 'dice-wait' : ''}`} aria-label="Result">
    <HitRows spell={spell} hits={list} heals={rolled.heals} />
    {after(list)}
    {rolled.extra}
    {(attacks || damages) && <div className="sp-result-do">
      {(hitMore || dmgMore) && <button type="button" className="on" onClick={addNow}>Add {[hitMore ? `${/^-/.test(hitMore) ? '' : '+'}${hitMore} to hit` : '', dmgMore ? `${/^-/.test(dmgMore) ? '' : '+'}${dmgMore.replace(/^\+\s*/, '')} damage` : ''].filter(Boolean).join(' and ')} to this roll</button>}
      {inspired && attacks && list.filter((h) => h.hit).map((h, i) => <button key={i} type="button" onClick={() => inspire(h)}>Use <span className="effect-text">Bardic Inspiration</span>{many ? ` on ${name(h)}` : ''} (+1d{inspired} to hit)</button>)}
      <div className="cast-line"><span>Reroll</span><span className="cast-kinds">
        <button type="button" className="role-chip" onClick={() => swap(again())}>↻ {attacks ? 'Attack and damage' : 'Damage'}</button>
        {attacks && <button type="button" className="role-chip" onClick={() => swap(list.map(attackAgain))}>↻ Attack only</button>}
        {attacks && damages && <button type="button" className="role-chip" onClick={() => swap(list.map((h) => { const d = damageAgain(h); if (d) push(d); return d ? { ...h, damage: d } : h }))}>↻ Damage only</button>}</span></div>
      {list.map((h, k) => (h.hit || (h.damage && diceOf(h.damage).length > 0)) && <div key={k} className="cast-line"><span>{list.length > 1 ? `${name(h)}: one die` : 'Or one die'}</span><span className="cast-kinds">
        {h.hit && d20sOf(h.hit).map((v, i) => <button key={`d20-${i}`} type="button" className={`atk-die ${v === 20 ? 'die-max' : v === 1 ? 'die-min' : ''}`} title="Reroll this d20"
          onClick={() => { const out = rerollD20(h.hit!, i); if (out) { push(out); swap(list.map((x) => (x === h ? rehit(x, out) : x))) } }}><small>d20</small>{v}</button>)}
        {h.damage && diceOf(h.damage).map((d, i) => <button key={i} type="button" className={`atk-die ${d.type ? `dmg-${d.type}` : ''} ${d.value === d.sides ? 'die-max' : d.value === 1 ? 'die-min' : ''}`} title={`Reroll this d${d.sides}${d.type ? ` (${d.type})` : ''}`}
          onClick={() => { const out = rerollDie(h.damage!, i); if (out) { push(out); swap(list.map((x) => (x === h ? { ...x, damage: out } : x))) } }}><small>d{d.sides}</small>{d.value}</button>)}</span></div>)}
      {rolled.earlier.length > 0 && <div className="cast-line"><span>Earlier</span><span className="cast-kinds">
        {rolled.earlier.map((e, i) => <button key={i} type="button" className="role-chip" title="Use this roll instead" onClick={() => set({ ...rolled, list: e, earlier: [list, ...rolled.earlier.filter((_, j) => j !== i)] })}>
          {e.map((h) => [h.hit?.total, h.damage?.total].filter((x) => x !== undefined).join(' / ')).join(', ')}</button>)}</span></div>}
    </div>}
  </section>
}
