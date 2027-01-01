import { Fragment, type ReactNode } from 'react'
import type { RollResult } from '../../engine/dice'
import { tell } from '../Ask'
import { DiceDetail, RollTotal, SplitTotals } from '../DiceDetail'
import type { SpellHit } from './rollSpell'

/** a roll's detail is the formula, then the dice as rolled: only the dice */
const lines = (d: string) => { const ls = d.split('\n'); return ls.length > 1 ? ls.slice(1) : ls }
const Num = ({ r, total, under }: { r: RollResult; total: ReactNode; under?: ReactNode }) => <span className="rtip sp-hit-num">{total}{under}
  <span className="tip"><strong>{r.label}</strong>{lines(r.detail).map((l, i) => <span key={i} className="tip-body"><DiceDetail text={l} /></span>)}</span></span>

/** Every hit in a row of its own: its attack roll, and the damage it does if that hits. */
interface Healing { name: string; roll: RollResult; more: ReactNode }
function SpellHits({ spell, hits, heals = [], foot }: { spell: string; hits: SpellHit[]; heals?: Healing[]; foot?: ReactNode }) {
  return <><HitRows spell={spell} hits={hits} heals={heals} />{foot}</>
}
/** Healing has rows among them, with who gets it under each. */
export function HitRows({ spell, hits, heals = [] }: { spell: string; hits: SpellHit[]; heals?: Healing[] }) {
  const attacks = hits.some((h) => h.hit), short = (n: string) => { const x = n.slice(spell.length).replace(/^:? /, ''); return x ? x[0].toUpperCase() + x.slice(1) : heals.length ? 'Damage' : spell }
  const all = !attacks && hits.length > 1 && hits.every((h) => h.damage) ? hits.reduce((n, h) => n + h.damage!.total, 0) : 0
  // one attack or one lot of damage: its numbers side by side, as the Attack menu has them
  if (hits.length === 1 && !heals.length) {
    const h = hits[0], d = h.damage, one = d?.split?.length === 1 ? d.split[0].type : ''
    return <div className={`sp-one ${attacks ? '' : 'sp-one-dmg'}`}>
      {attacks && h.hit && <div className={`atk-num ${h.crit ? 'crit' : h.miss ? 'miss' : ''}`}><span className="s2-label">To hit</span>
        <Num r={h.hit} total={<b className={h.hit.natural === 20 ? 'die-max' : h.hit.natural === 1 ? 'die-min' : ''}>{h.hit.total}</b>} />
        <small>{h.crit ? 'Critical hit! · ' : h.miss ? 'Natural 1: miss · ' : ''}d20 rolled {h.hit.natural ?? '?'}</small></div>}
      <div className="atk-num"><span className="s2-label">Damage</span>
        {d ? <Num r={d} total={<b><RollTotal expr={d.expr} total={d.total} label={d.label} /></b>} /> : <b>—</b>}
        {d && (one && one !== 'other' ? <small className={`dmg-${one}`}>{one}</small> : <small><SplitTotals split={d.split} /></small>)}
        {h.save && <small className="muted">{h.save}</small>}</div>
    </div>
  }
  return <>
    {hits.length + heals.length > 0 && <table className="sp-hits atk-result"><thead><tr><th />{attacks && <th>To hit</th>}<th>{!heals.length ? 'Damage' : hits.length ? 'Result' : 'Healing'}</th></tr></thead>
      <tbody>{hits.map((h, i) => { const d = h.damage, one = d?.split?.length === 1 ? d.split[0].type : ''
        return <tr key={i} className={h.crit ? 'crit' : h.miss ? 'miss' : ''}>
          <th scope="row">{short(h.name)}{h.save && <small className="muted block">{h.save}</small>}</th>
          {attacks && <td>{h.hit && <Num r={h.hit} total={<b className={h.hit.natural === 20 ? 'die-max' : h.hit.natural === 1 ? 'die-min' : ''}>{h.hit.total}</b>} under={(h.crit || h.miss) && <small>{h.crit ? 'Critical hit' : 'Miss'}</small>} />}</td>}
          <td>{d ? <Num r={d} total={<RollTotal expr={d.expr} total={d.total} label={d.label} />} under={one && one !== 'other' ? <small className={`dmg-${one}`}>{one}</small> : <SplitTotals split={d.split} />} /> : '—'}</td></tr> })}
        {all > 0 && <tr className="sp-hits-all"><th scope="row">Total</th><td><b>{all}</b></td></tr>}
        {heals.map((h) => <Fragment key={h.name}><tr><th scope="row">{h.name}</th>{attacks && <td />}<td><Num r={h.roll} total={<RollTotal expr={h.roll.expr} total={h.roll.total} className="dmg-heal" />} under={<small className="dmg-heal">HP</small>} /></td></tr>
          <tr className="sp-hits-who"><td colSpan={attacks ? 3 : 2}>{h.more}</td></tr></Fragment>)}</tbody></table>}</>
}
export const showHits = (spell: string, hits: SpellHit[], heals?: Healing[], foot?: ReactNode) => void tell(spell, <SpellHits spell={spell} hits={hits} heals={heals} foot={foot} />)
