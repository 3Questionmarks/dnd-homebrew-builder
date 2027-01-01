// A spell's rolls, under its casting menu once it's cast: each hit's attack and damage, with what can still change them.
import { useState, type ReactNode } from 'react'
import { mergeSplit, roll, type RollResult } from '../../engine/dice'
import { HitRows } from './SpellHits'
import type { SpellHit } from './rollSpell'

export interface Rolled { list: SpellHit[]; earlier: SpellHit[][]; heals?: Parameters<typeof HitRows>[0]['heals']; extra?: ReactNode; cast: boolean }

/** A number added to a roll after it's seen, in its total and its detail. */
const plus = (r: RollResult, n: number, what: string): RollResult => ({ ...r, total: r.total + n, detail: `${r.detail}\n${n < 0 ? '−' : '+'}${Math.abs(n)} ${what}` })
/** More damage added to a hit's damage. */
const more = (r: RollResult, x: RollResult, what: string): RollResult => ({ ...r, total: r.total + x.total, detail: `${r.detail}\n+${x.total} ${what}: ${x.detail.split('\n').at(-1)}`, dice: [...(r.dice ?? []), ...(x.dice ?? [])], split: mergeSplit([...(r.split ?? [{ type: 'other', total: r.total }]), ...(x.split ?? [{ type: 'other', total: x.total }])]) })

export function SpellResult({ modes, spell, rolled, set, again, damageAgain, damageMore, push, inspired, useInspiration, after }: {
  /** how a reroll is rolled */ modes?: ReactNode
  spell: string; rolled: Rolled; set: (r: Rolled) => void
  /** all its rolls again, as set up now */ again: () => SpellHit[]
  /** a hit's damage again */ damageAgain: (h: SpellHit) => RollResult | undefined
  /** more damage for a hit, on a critical hit doubled */ damageMore: (expr: string, h: SpellHit) => RollResult
  push: (r: RollResult) => void
  /** the Bardic Inspiration die, while it can be used */ inspired?: number; useInspiration: () => void
  after: (list: SpellHit[]) => ReactNode
}) {
  const { list } = rolled, attacks = list.some((h) => h.hit), damages = list.some((h) => h.damage)
  const [hitAdd, setHitAdd] = useState(''), [dmgAdd, setDmgAdd] = useState('')
  const swap = (next: SpellHit[]) => set({ ...rolled, list: next, earlier: [list, ...rolled.earlier].slice(0, 5) })
  const change = (next: SpellHit[]) => set({ ...rolled, list: next })
  const many = list.filter((h) => h.hit).length > 1
  const name = (h: SpellHit) => h.name.slice(spell.length).replace(/^:? /, '') || spell
  const addToHit = (h: SpellHit, n: number, what: string) => change(list.map((x) => (x === h && x.hit ? { ...x, hit: plus(x.hit, n, what) } : x)))
  const addHit = () => { const n = parseInt(hitAdd, 10); if (!n) return; change(list.map((x) => (x.hit ? { ...x, hit: plus(x.hit, n, 'added') } : x))); setHitAdd('') }
  const addDmg = () => {
    if (!dmgAdd.trim()) return
    change(list.map((x) => { if (!x.damage) return x; const r = damageMore(dmgAdd.trim(), x); push(r); return { ...x, damage: more(x.damage, r, 'added') } })); setDmgAdd('')
  }
  const inspire = (h: SpellHit) => { const r = roll(`1d${inspired}`, `${h.name} attack: Bardic Inspiration`); push(r); useInspiration(); addToHit(h, r.total, 'Bardic Inspiration') }
  return <section className="sp-result" aria-label="Result">
    <HitRows spell={spell} hits={list} heals={rolled.heals} />
    {after(list)}
    {rolled.extra}
    {(attacks || damages) && <div className="sp-result-do">
      {inspired && attacks && <div className="cast-line"><span>After the roll</span><span className="cast-kinds">
        {list.filter((h) => h.hit).map((h, i) => <button key={i} type="button" className="role-chip" onClick={() => inspire(h)}>Use <span className="effect-text">Bardic Inspiration</span>{many ? ` on ${name(h)}` : ''} (+1d{inspired} to hit)</button>)}</span></div>}
      <div className="cast-line"><span>Add</span><span className="cast-kinds sp-adds">
        {attacks && <label>To hit +<input value={hitAdd} placeholder="0" onChange={(e) => setHitAdd(e.target.value.replace(/[^-\d]/g, ''))} onKeyDown={(e) => e.key === 'Enter' && addHit()} /></label>}
        {attacks && <button type="button" disabled={!parseInt(hitAdd, 10)} onClick={addHit}>Add</button>}
        {damages && <label>Damage +<input value={dmgAdd} placeholder="e.g. 1d6 fire" onChange={(e) => setDmgAdd(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addDmg()} /></label>}
        {damages && <button type="button" disabled={!dmgAdd.trim()} onClick={addDmg}>Add</button>}</span></div>
      {modes}
      <div className="cast-line"><span>Reroll</span><span className="cast-kinds">
        <button type="button" className="role-chip" onClick={() => swap(again())}>↻ {attacks ? 'Attack and damage' : 'Damage'}</button>
        {attacks && damages && <button type="button" className="role-chip" onClick={() => swap(list.map((h) => { const d = damageAgain(h); if (d) push(d); return d ? { ...h, damage: d } : h }))}>↻ Damage only</button>}</span></div>
      {rolled.earlier.length > 0 && <div className="cast-line"><span>Earlier</span><span className="cast-kinds">
        {rolled.earlier.map((e, i) => <button key={i} type="button" className="role-chip" title="Use this roll instead" onClick={() => set({ ...rolled, list: e, earlier: [list, ...rolled.earlier.filter((_, j) => j !== i)] })}>
          {e.map((h) => [h.hit?.total, h.damage?.total].filter((x) => x !== undefined).join(' / ')).join(', ')}</button>)}</span></div>}
    </div>}
  </section>
}
