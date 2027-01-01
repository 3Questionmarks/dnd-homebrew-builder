// A background's (or species') ability score changes: set changes, scores to choose and every other score; or several ways, one to choose.
import { standard, type Rule, type Way } from '../../engine/brew/abilities'
import type { Registry } from '../../engine/types'
import { Chips } from './parts'

const PRESETS: [string, (all: string[]) => Way[]][] = [
  ['+2 and +1, or +1 to three', (all) => standard(all.slice(0, 3))],
  ['+2 to one, +1 to another', () => [[{ kind: 'pick', count: 1, amount: 2, from: [] }, { kind: 'pick', count: 1, amount: 1, from: [] }]]],
  ['+3 to one', () => [[{ kind: 'pick', count: 1, amount: 3, from: [] }]]],
  ['+1 to every score', () => [[{ kind: 'rest', amount: 1 }]]],
]

function RuleRow({ r, onChange, onRemove, reg }: { r: Rule; onChange: (r: Rule) => void; onRemove: () => void; reg: Registry }) {
  const abilities = reg.rules.abilities
  const amount = <input type="number" aria-label="By" title="By how much (below 0 lowers it)" value={r.amount} onChange={(e) => onChange({ ...r, amount: Math.trunc(+e.target.value) || 0 })} />
  return <div className="brew-row ways-rule">
    {r.kind === 'fixed' && <><select aria-label="Which score" value={r.ability} onChange={(e) => onChange({ ...r, ability: e.target.value })}>{abilities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select><span>by</span>{amount}</>}
    {r.kind === 'pick' && <><span>Choose</span><input type="number" min={1} max={abilities.length} aria-label="How many" value={r.count} onChange={(e) => onChange({ ...r, count: Math.max(1, Math.trunc(+e.target.value) || 1) })} />
      <span>{r.count > 1 ? 'different scores, each by' : 'score by'}</span>{amount}<span>from</span>
      <Chips label="From" value={r.from} options={abilities.map((a): [string, string] => [a.id, a.name])} onChange={(v) => onChange({ ...r, from: abilities.map((a) => a.id).filter((a) => v.includes(a)) })} />
      {!r.from.length && <small className="muted">(any)</small>}</>}
    {r.kind === 'rest' && <><span>Every other score by</span>{amount}</>}
    <button type="button" className="linkish danger" aria-label="Remove" title="Remove" onClick={onRemove}>✕</button>
  </div>
}

export function AbilityWays({ ways, onChange, reg }: { ways: Way[]; onChange: (ways: Way[]) => void; reg: Registry }) {
  const all = reg.rules.abilities.map((a) => a.id)
  const setWay = (i: number, w: Way) => onChange(ways.map((x, j) => (j === i ? w : x)))
  return <div className="ways">
    {ways.map((w, i) => <div key={i} className={ways.length > 1 ? 'brew-group-card' : 'brew-group'}>
      {ways.length > 1 && <div className="brew-row"><strong>{i ? 'Or' : 'Either'}</strong>
        <button type="button" className="linkish danger" aria-label={`Remove way ${i + 1}`} title="Remove" onClick={() => onChange(ways.filter((_, j) => j !== i))}>✕</button></div>}
      {w.map((r, k) => <RuleRow key={k} r={r} reg={reg} onChange={(r) => setWay(i, w.map((x, j) => (j === k ? r : x)))} onRemove={() => setWay(i, w.filter((_, j) => j !== k))} />)}
      <div className="brew-row">
        <button type="button" onClick={() => setWay(i, [...w, { kind: 'fixed', ability: all.find((a) => !w.some((r) => r.kind === 'fixed' && r.ability === a)) ?? all[0], amount: 1 }])}>+ A score</button>
        <button type="button" onClick={() => setWay(i, [...w, { kind: 'pick', count: 1, amount: 1, from: [] }])}>+ Scores to choose</button>
        {!w.some((r) => r.kind === 'rest') && <button type="button" onClick={() => setWay(i, [...w, { kind: 'rest', amount: 1 }])}>+ Every other score</button>}
      </div>
    </div>)}
    <div className="brew-row">
      <button type="button" onClick={() => onChange([...ways, []])}>+ Another way to choose instead</button>
      <select aria-label="Start from" value="" onChange={(e) => { const p = PRESETS.find(([n]) => n === e.target.value); if (p) onChange(p[1](all)) }}>
        <option value="">Start from…</option>{PRESETS.map(([n]) => <option key={n}>{n}</option>)}</select>
    </div>
  </div>
}
