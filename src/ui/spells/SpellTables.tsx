import { useState } from 'react'
import type { RollResult } from '../../engine/dice'
import { roll } from '../../engine/dice'
import { rollTable, type TableRoll } from '../../engine/spellTables'
import type { Registry, SpellDef, SpellTable } from '../../engine/types'
import { DmgLabel } from '../DmgText'
import { ItemText } from '../ItemText'
import type { SpellHit } from './rollSpell'
import { saveText } from './show'
import { HitRows } from './SpellHits'

/** What a spell's table came up with, rolled before it's shown. */
export function TableResults({ spell, table, first, pick, reg, dc, push }: { spell: string; table: SpellTable; first: TableRoll[]; pick?: string; reg: Registry; dc: number; push: (r: RollResult) => void }) {
  const [sets, setSets] = useState([first]), again = () => { const next = rollTable(table, spell, pick); pushAll(next, push); setSets([...sets, next]) }
  return <div className="sp-odds">{table.name && <strong>{table.name}</strong>}
    {sets.map((set, i) => <div key={i} className="sp-odds-set">{set.map((t, j) => <TableLine key={j} t={t} {...{ spell, reg, dc, push }} />)}</div>)}
    {table.again && <button type="button" onClick={again}>{table.again}</button>}</div>
}
export const pushAll = (list: TableRoll[], push: (r: RollResult) => void) => { for (const t of list) { push(t.roll); for (const m of t.more) push(m.roll) } }

function TableLine({ t, spell, reg, dc, push }: { t: TableRoll; spell: string; reg: Registry; dc: number; push: (r: RollResult) => void }) {
  const { row } = t
  return <div className="sp-odds-line"><b title={t.roll.expr}>{t.roll.total}</b><div>
    {row?.name && <strong>{row.name}</strong>}{!row && t.unit && <span>{t.unit}</span>}
    {row?.text && <span className="block"><ItemText text={row.text} /></span>}
    {row?.save && <small className="muted block">{saveText(reg, row, dc)}{row.saved === 'half' ? ', half on a success' : ''}</small>}
    {t.more.map((m) => <span key={m.name} className="block">{m.name}: <b>{m.says}</b></span>)}
    {row?.damage && <RollOnce expr={row.damage} label={`${spell}: ${row.name ?? 'damage'}`} push={push} />}
  </div></div>
}
/** Damage that's rolled with a click, as often as it's needed. */
export function RollOnce({ expr, label, push }: { expr: string; label: string; push: (r: RollResult) => void }) {
  const [got, setGot] = useState<RollResult>()
  return <span><button type="button" className="sp-roll-once" onClick={() => { const r = roll(expr, label); push(r); setGot(r) }}><DmgLabel expr={expr} /></button>{got && <> <b title={got.detail}>{got.total}</b></>}</span>
}

/** Half the damage dealt, for its caster to regain if it hit. */
export function Drained({ amount, onHeal }: { amount: number; onHeal: () => void }) {
  const [done, setDone] = useState(false)
  return <div className="row"><button type="button" className="on" disabled={done} onClick={() => { onHeal(); setDone(true) }}>{done ? `Regained ${amount} HP` : `Regain ${amount} HP`}</button></div>
}

/** What comes after the attacks of a spell that drains life or leaps on. */
export function afterHits({ def, list, level, spell, again, onHeal }: { def: SpellDef; list: SpellHit[]; level: number; spell: string; again: () => SpellHit[]; onHeal: (n: number) => void }) {
  const dealt = def.drains ? Math.floor(list.reduce((n, h) => n + (h.damage?.total ?? 0), 0) / 2) : 0
  return <>{dealt > 0 && <Drained amount={dealt} onHeal={() => onHeal(dealt)} />}{def.leaps && <Leaps spell={spell} hits={list} most={level} next={again} />}</>
}
/** An attack that goes on to another target each time two of its dice match. */
export function Leaps({ spell, hits, most, next }: { spell: string; hits: SpellHit[]; /** how many times it can */ most: number; next: () => SpellHit[] }) {
  const [more, setMore] = useState<SpellHit[]>([]), last = more.at(-1) ?? hits.at(-1)
  return <>{more.length > 0 && <HitRows spell={spell} hits={more} />}
    {last?.leaps && more.length < most && <div className="row"><button type="button" className="on" onClick={() => setMore([...more, ...next()])}>Leap to another target</button></div>}</>
}
