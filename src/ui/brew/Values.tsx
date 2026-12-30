// A number a modifier gives: typed, or built from the menu (an ability, Proficiency Bonus, levels, attuned or worn items,
// the thing's own scaling values). And the editor for those scaling values.
import { createContext, useContext } from 'react'
import { slug } from '../../engine/loader'
import type { Registry, ScaleValue } from '../../engine/types'
import { KINDS } from '../../engine/equipment'
import { AddMenu, type MenuItem } from './AddMenu'
import { Segments } from './parts'

/** the scaling values of the thing being edited, for its formulas */
export const ScalesCtx = createContext<ScaleValue[]>([])
const DEFAULTS = new Set(['', '0', '1'])

function items(reg: Registry, scales: ScaleValue[]): MenuItem[] {
  const ab = reg.rules.abilities
  return [
    ...ab.map((a) => ({ id: a.id, name: `${a.name} modifier`, group: 'Abilities' })),
    ...ab.map((a) => ({ id: `score.${a.id}`, name: `${a.name} score`, group: 'Abilities' })),
    { id: 'prof', name: 'Proficiency Bonus', group: 'Proficiency' }, { id: 'floor(prof / 2)', name: 'Half Proficiency Bonus', group: 'Proficiency' }, { id: 'prof * 2', name: 'Twice Proficiency Bonus', group: 'Proficiency' },
    { id: 'level', name: 'Level in this class', group: 'Levels' }, { id: 'level.total', name: 'Character level', group: 'Levels' }, { id: 'floor(level / 2)', name: 'Half the class level', group: 'Levels' },
    { id: 'attuned', name: 'Items attuned to', group: 'Items' }, { id: 'worn', name: 'Items worn (with equipment slots)', group: 'Items' },
    ...KINDS.filter(([k]) => k !== 'other').map(([k, n]) => ({ id: `worn.${k}`, name: `${n} worn`, group: 'Items' })),
    ...scales.filter((s) => s.name.trim()).map((s) => ({ id: `scale.${s.id ?? slug(s.name)}`, name: s.name, group: 'Scaling values' })),
    { id: 'max(1, *)', name: 'At least 1', group: 'Worked out', hint: 'max(1, …) around what is there' },
  ].map((x) => ({ hint: x.id.includes('*') ? undefined : x.id, ...x }))
}

/** A number or formula, with a menu of what it can be made of */
export function ValueBox({ value, onChange, reg, title }: { value: string; onChange: (v: string) => void; reg: Registry; title?: string }) {
  const scales = useContext(ScalesCtx)
  const pick = (id: string) => {
    if (id.includes('*')) return onChange(id.replace('*', value.trim() || '1'))
    onChange(DEFAULTS.has(value.trim()) ? id : `${value.trim()} + ${id}`)
  }
  return <div className="brew-value">
    <input aria-label="Value" value={value} title={title ?? 'A number, or a formula: prof, level, 2 * level, max(1, wis)'} onChange={(e) => onChange(e.target.value)} />
    <AddMenu label="ƒ" title="Make it from an ability, Proficiency Bonus, levels, items or a scaling value" items={items(reg, scales)} onPick={pick} className="brew-value-menu" />
  </div>
}

/** The thing's scaling values: each a name and its number at the levels it changes */
export function ScaleEditor({ list, onChange, byClass }: { list: ScaleValue[]; onChange: (l: ScaleValue[]) => void; byClass?: boolean }) {
  const set = (i: number, s: ScaleValue) => onChange(list.map((x, j) => (j === i ? s : x)))
  return <div className="brew-scales">
    {list.map((s, i) => {
      const rows = Object.entries(s.values).map(([l, v]) => [+l, v] as [number, number]).sort((a, b) => a[0] - b[0])
      const put = (r: [number, number][]) => set(i, { ...s, values: Object.fromEntries(r.map(([l, v]) => [l, v])) })
      return <div key={i} className="brew-scale">
        <div className="brew-row"><input aria-label="Scaling value called" value={s.name} placeholder="Its name, e.g. Rage Damage" onChange={(e) => set(i, { ...s, name: e.target.value })} />
          {s.name.trim() && <code className="muted small" title="Write it in a formula like this">{`{scale.${s.id ?? slug(s.name)}}`}</code>}
          <span className="spacer" /><button type="button" className="linkish danger" aria-label="Remove" onClick={() => onChange(list.filter((_, j) => j !== i))}>✕</button></div>
        <div className="brew-scale-rows">
          {rows.map(([l, v], k) => <label key={k} className="brew-inline">At level <input type="number" min={1} max={20} value={l} onChange={(e) => put(rows.map((r, j) => (j === k ? [Math.min(20, Math.max(1, +e.target.value || 1)), r[1]] : r)))} />
            it's <input type="number" value={v} onChange={(e) => put(rows.map((r, j) => (j === k ? [r[0], +e.target.value || 0] : r)))} />
            <button type="button" className="linkish danger" aria-label="Remove this level" onClick={() => put(rows.filter((_, j) => j !== k))}>✕</button></label>)}
          <button type="button" className="linkish" onClick={() => { const last = rows.at(-1); put([...rows, [Math.min(20, (last?.[0] ?? 0) + (last ? 4 : 1)), last?.[1] ?? 1]]) }}>+ At a level</button>
        </div>
        {byClass && <Segments label="Levels counted" value={s.by ?? 'class'} options={[['class', 'In this class'], ['character', 'Character level']]} onChange={(v) => set(i, { ...s, by: v === 'character' ? 'character' : undefined })} />}
      </div>
    })}
    <button type="button" onClick={() => onChange([...list, { name: '', values: { 1: 1 } }])}>+ Add a scaling value</button>
  </div>
}
