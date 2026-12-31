import { BY_HAND } from '../engine/why'
import { useEffect, useRef, useState } from 'react'
import type { Roller } from '../App'
import { slotLeft, takeAction } from '../engine/actions'
import { bodyDefences, bodyTakes, hpLeft, hurtItem, wornBodies } from '../engine/body'
import { DAMAGE_TYPES, type Computed } from '../engine/compute'
import { damageTaken, defenceParts, defencesOf, reductionFits, type DamageFrom, type DamagePart, type Defence, type LessDamage } from '../engine/damageTaken'
import { roll } from '../engine/dice'
import type { Character, Registry } from '../engine/types'
import { inBody } from './InBody'

const cap = (s: string) => s[0].toUpperCase() + s.slice(1)
const MARK: Record<Defence, [string, string]> = { resist: ['½', 'Resistance'], immune: ['∅', 'Immunity'], vulnerable: ['×2', 'Vulnerability'] }
/** What damage came from, for the history. */
export interface Cause { what: string; by?: string; more?: string[]; /** the damage by type, and what it came from, for the Reactions it can call for */ parts?: DamagePart[]; from?: DamageFrom['from'] }
type Row = { id: number; amount: string; type: string; ignore: Defence[]; magical?: boolean }

/** Damage by type: what it came from, your defences against it, and what you use to lower it. */
export function DamageMenu({ start, from, name, char, comp, reg, roller, onTake, onClose }: {
  /** an amount typed already, or damage by type */ start: string | DamagePart[]; /** what it came from, when that's known */ from?: DamageFrom; /** what did it, for the history */ name?: string; char: Character; comp: Computed; reg: Registry; roller: Roller
  /** the damage left, and what using the reductions costs */ onTake: (damage: number, spend: (c: Character) => Character, why: Cause) => void; onClose: () => void
}) {
  const next = useRef(1)
  const [rows, setRows] = useState<Row[]>(typeof start === 'string' ? [{ id: 0, amount: start, type: '', ignore: [] }] : start.map((p, i) => ({ id: -i, amount: String(p.amount), type: p.type ?? '', ignore: [], magical: p.magical })))
  const [src, setSrc] = useState<DamageFrom>({ from: 'attack', save: 'dex', half: true, saved: false, ...from })
  // reductions switched on (or, for Evasion, off) by hand, and what each one's dice came to
  const [picked, setPicked] = useState<Record<string, boolean>>({}), [rolled, setRolled] = useState<Record<string, number>>({})
  const [other, setOther] = useState('')
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => { first.current?.focus() }, [])

  const set = (id: number, to: Partial<Row>) => setRows((l) => l.map((r) => (r.id === id ? { ...r, ...to } : r)))
  const parts: DamagePart[] = rows.map((r) => ({ amount: parseInt(r.amount, 10) || 0, type: r.type || undefined, ignore: r.ignore, magical: r.magical }))
  // a type of the user's own counts once something on the sheet defends against it
  const types = [...new Set([...DAMAGE_TYPES, ...rows.flatMap((r) => r.type || []), ...comp.defenses.filter((d) => /^(resist|immune|vulnerable)\./.test(d.key)).map((d) => defenceParts(d.key).type).filter((t) => t !== 'all')])]

  const key = (l: LessDamage) => `${l.source}/${l.name}`
  const list = comp.lessDamage.filter((l) => reductionFits(l, src, parts))
  const on = (l: LessDamage) => picked[key(l)] ?? !!l.evasion
  const reactions = comp.economy.filter((s) => s.kind === 'reaction' && !(char.turnBased && char.turnUsed?.[s.id])).length
  const why = (l: LessDamage) => {
    if (l.resource) { const r = comp.resources.find((x) => x.name === l.resource); if (!r || r.max - (char.resourcesUsed[r.name] ?? 0) <= 0) return `No ${l.resource} left` }
    if (l.reaction && !slotLeft(char, comp, 'reaction')) return 'No Reaction left'
    if (l.reaction && !on(l) && list.filter((x) => x.reaction && on(x)).length >= reactions) return 'Your Reaction is already used on another'
    return ''
  }
  const using = list.filter((l) => on(l) && !why(l))
  const toggle = (l: LessDamage) => {
    const k = key(l), to = !on(l)
    if (to && l.reduce && rolled[k] === undefined) {
      const r = roll(l.reduce, l.name)
      if (/d/i.test(l.reduce)) roller.push(r)
      setRolled((x) => ({ ...x, [k]: r.total }))
    }
    setPicked((x) => ({ ...x, [k]: to }))
  }
  const res = damageTaken(parts, src, using.map((by) => ({ by, amount: rolled[key(by)] })), (t, m) => defencesOf(comp, t, m), parseInt(other, 10) || 0)
  const entered = parts.some((p) => p.amount > 0)
  // what you wear that has Hit Points of its own
  const worn = wornBodies(char, reg).map((w) => ({ ...w, takes: bodyTakes(w.body, parts, src) })), [struck, setStruck] = useState<Record<string, boolean>>({})
  const cause = (): Cause => {
    const save = src.from === 'save' && `${reg.rules.abilities.find((a) => a.id === src.save)?.name ?? ''} save (${src.saved ? 'succeeded' : 'failed'})`.trim()
    const kinds = parts.flatMap((p, i) => {
      const now = res.parts[i], defs = defencesOf(comp, p.type, p.magical).filter((d) => !p.ignore?.includes(d)).map((d) => MARK[d][1])
      return p.amount > 0 && (p.type || now !== p.amount || parts.length > 1) ? [`${p.amount} ${p.magical ? 'magical ' : ''}${p.type ? cap(p.type) : 'damage'}${now !== p.amount ? ` → ${now}` : ''}${defs.length ? ` (${defs.join(', ')})` : ''}`] : []
    })
    const less = [...using.map((l) => l.name), ...(parseInt(other, 10) ? ['other reduction'] : [])]
    return { parts: parts.filter((p) => p.amount > 0), from: src.from, what: name ?? (save || (src.from === 'attack' ? 'An attack' : BY_HAND)), more: [...(name && save && !name.includes(' save') ? [save] : []), ...kinds, ...(less.length ? [`Lowered by ${less.join(', ')}`] : [])] }
  }
  const take = () => {
    if (!entered) return
    onTake(res.total, (c) => using.reduce((n, l) => {
      const m = l.reaction ? takeAction(n, comp, 'reaction', l.name) : n
      return l.resource ? { ...m, resourcesUsed: { ...m.resourcesUsed, [l.resource]: (m.resourcesUsed[l.resource] ?? 0) + 1 } } : m
    }, worn.reduce((n, w) => (struck[w.e.uid] ? hurtItem(n, reg, w.e.uid, w.takes) : n), c)), cause())
  }
  const seg = <T,>(label: string, value: T, options: [T, string][], pick: (v: T) => void) => (
    <div className="atk-opt"><span className="atk-opt-name">{label}</span>
      <div className="seg">{options.map(([v, n]) => <button type="button" key={n} className={value === v ? 'on' : ''} aria-pressed={value === v} onClick={() => pick(v)}>{n}</button>)}</div></div>
  )

  return inBody(
    <div className="trig-back" onClick={(e) => { e.stopPropagation(); if (e.target === e.currentTarget && !entered) onClose() }} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') onClose() }}>
      <form className="trig-card dmg-menu" role="dialog" aria-modal="true" aria-label="Take damage" onSubmit={(e) => { e.preventDefault(); take() }}>
        <h3>Take damage</h3>
        <div className="dmg-rows">
          {rows.map((r, i) => (
            <div key={r.id} className="dmg-row">
              <input ref={i ? undefined : first} autoFocus={i > 0} inputMode="numeric" value={r.amount} placeholder="0" aria-label="Damage" onChange={(e) => set(r.id, { amount: e.target.value.replace(/\D/g, '').slice(0, 5) })} />
              <select value={r.type} aria-label="Damage type" className={r.type ? `dmg-${r.type}` : ''} onChange={(e) => set(r.id, { type: e.target.value, ignore: [] })}>
                <option value="">No type</option>
                {types.map((t) => <option key={t} value={t}>{cap(t)}</option>)}
              </select>
              <button type="button" className={`chip dmg-magic ${r.magical ? 'on' : ''}`} aria-pressed={!!r.magical} title="It comes from magic: a spell, a magic weapon" onClick={() => set(r.id, { magical: !r.magical, ignore: [] })}>Magical</button>
              <span className="dmg-defs">{defencesOf(comp, r.type, r.magical).map((d) => {
                const off = r.ignore.includes(d)
                return <button type="button" key={d} className={`def-chip def-${d} ${off ? 'off' : ''}`} aria-pressed={!off} title={`${MARK[d][1]} to ${cap(r.type)}\n${off ? 'Ignored for this damage' : 'Click if this damage ignores it'}`}
                  onClick={() => set(r.id, { ignore: off ? r.ignore.filter((x) => x !== d) : [...r.ignore, d] })}><b>{MARK[d][0]}</b> {MARK[d][1]}</button>
              })}</span>
              <b className="dmg-out" aria-label="Taken">{parts[i].amount !== res.parts[i] && res.parts[i]}</b>
              {rows.length > 1 && <button type="button" className="linkish" aria-label="Remove" onClick={() => setRows((l) => l.filter((x) => x.id !== r.id))}>✕</button>}
            </div>
          ))}
          <button type="button" className="dmg-add" onClick={() => setRows((l) => [...l, { id: next.current++, amount: '', type: '', ignore: [] }])}>+ Add a type</button>
        </div>
        {seg<DamageFrom['from']>('From', src.from, [['attack', 'Attack'], ['save', 'Saving throw'], ['other', 'Other']], (from) => setSrc({ ...src, from }))}
        {src.from === 'save' && <>
          {seg('Save', src.save, reg.rules.abilities.map((a) => [a.id, a.abbr] as [string, string]), (save) => setSrc({ ...src, save }))}
          {seg('On a success', src.half, [[true, 'Half damage'], [false, 'No damage']], (half) => setSrc({ ...src, half }))}
          {seg('Your save', src.saved, [[false, 'Failed'], [true, 'Succeeded']], (saved) => setSrc({ ...src, saved }))}
        </>}
        {list.length > 0 && <div>{list.map((l) => {
          const no = why(l), k = key(l)
          return (
            <div key={k} className={`dmg-less ${no ? 'off' : ''}`}>
              <button type="button" className={`switch ${on(l) && !no ? 'on' : ''}`} disabled={!!no} aria-pressed={on(l) && !no} aria-label={l.name} onClick={() => toggle(l)}><span /></button>
              <span><strong>{l.name}</strong> <span className="muted">{[l.halve && 'half', l.reduce && (rolled[k] !== undefined && on(l) ? `−${rolled[k]}` : `−(${l.reduce})`), l.types?.map(cap).join(', ')].filter(Boolean).join(' · ')}</span>
                <small className="muted block">{no || [l.note, l.reaction && 'Reaction', l.resource && `uses 1 of ${l.resource}`].filter(Boolean).join(' · ')}</small></span>
            </div>
          )
        })}</div>}
        {worn.length > 0 && <div><span className="atk-opt-name">Also hits</span>{worn.map(({ e, it, body, takes }) => {
          const hit = !!struck[e.uid], hp = hpLeft(body, e)
          return (
            <div key={e.uid} className="dmg-less">
              <button type="button" className={`switch ${hit ? 'on' : ''}`} aria-pressed={hit} aria-label={it.name} onClick={() => setStruck({ ...struck, [e.uid]: !hit })}><span /></button>
              <span><strong>{it.name}</strong> <span className="muted">{hp} of {body.hp} Hit Points{hit && entered && <> · {takes >= hp ? <b className="err">destroyed ({takes} damage)</b> : `takes ${takes}`}</>}</span>
                {parts.some((p) => bodyDefences(body, p.type).length > 0) && <small className="muted block">{[...new Set(parts.flatMap((p) => bodyDefences(body, p.type).map((d) => MARK[d][1])))].join(', ')}</small>}</span>
            </div>
          )
        })}</div>}
        <label className="atk-opt"><span className="atk-opt-name">Other reduction</span><input className="dmg-other" inputMode="numeric" value={other} placeholder="0" onChange={(e) => setOther(e.target.value.replace(/\D/g, '').slice(0, 5))} /></label>
        <div className="row"><button className="ask-danger" disabled={!entered}>Take {res.total} damage</button><button type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </div>)
}
