import { useMemo, useState } from 'react'
import { itemOfKey, itemTimes, ownHours, timeKey } from '../engine/craftTimes'
import { bookCraft, dayHours, hoursOf } from '../engine/projects'
import type { Character, CharacterSettings, ItemDef, Registry } from '../engine/types'
import { ItemPicker } from './Projects'

type Times = Record<string, number>
const bundle = (it?: ItemDef) => (it?.bundle && it.bundle > 1 ? ` (${it.bundle})` : '')

/** Under the rule for items' own crafting times: the ones changed here, and the ones the app's items have. */
export function CraftTimes({ char, reg, options, times, set }: { char: Character; reg: Registry; options: CharacterSettings['options']; times: Times; set: (t: Times) => void }) {
  const [adding, setAdding] = useState(false), day = dayHours(char, reg)
  const span = (h: number) => (h >= day && h % day === 0 ? `${h / day} day${h === day ? '' : 's'}` : `${hoursOf(h)} hour${h === 1 ? '' : 's'}`)
  const usual = (it?: ItemDef) => (it && ownHours(it, reg)) ?? book(it)
  const book = (it?: ItemDef) => { const b = it && bookCraft(it, it.bundle || 1, options); return b && b.days * day }
  const rows = Object.entries(times).map(([key, h]) => ({ key, h, it: itemOfKey(reg, key) })).sort((a, b) => (a.it?.name ?? a.key).localeCompare(b.it?.name ?? b.key))
  const groups = useMemo(() => itemTimes(reg), [reg])
  const longest = (keys: string[]) => Math.max(...keys.map((k) => book(itemOfKey(reg, k)) ?? 0)), shortest = (keys: string[]) => Math.min(...keys.map((k) => book(itemOfKey(reg, k)) ?? 0))
  const drop = (key: string) => { const n = { ...times }; delete n[key]; set(n) }
  return (
    <div className="sub-settings">
      {rows.length > 0 && <div className="craft-times">{rows.map(({ key, h, it }) => <div key={key} className="setting-row">
        <div><strong>{it?.name ?? key}{bundle(it)}</strong>{usual(it) !== undefined && <div className="muted small">Otherwise {span(usual(it)!)}</div>}</div>
        <span className="row tight" style={{ flexWrap: 'nowrap' }}><input type="number" className="opt-num" min={0} step="any" aria-label={`Hours for ${it?.name ?? key}`} value={h} onChange={(e) => set({ ...times, [key]: Math.max(0, +e.target.value || 0) })} /> h
          <button className="linkish" aria-label={`Remove ${it?.name ?? key}`} onClick={() => drop(key)}>✕</button></span></div>)}</div>}
      <div className="row"><button onClick={() => setAdding(true)}>+ Change an item's time</button></div>
      <details className="craft-suggest"><summary>Items with a time of their own</summary>
        {groups.map((g) => { const from = shortest(g.keys), to = longest(g.keys)
          return <div key={g.name} className="setting-row"><div><strong>{g.name}</strong>
            <div className="muted small">{span(g.hours)} instead of {from === to ? span(to) : `${span(from)} to ${span(to)}`}{g.keys.length > 1 && `: ${g.keys.map((k) => itemOfKey(reg, k)?.name).join(', ')}`}</div></div></div> })}
      </details>
      {adding && <ItemPicker {...{ char, reg }} title="Change an item's time" choose={(it) => { set({ ...times, [timeKey(it)]: times[timeKey(it)] ?? usual(it) ?? day }); setAdding(false) }} onClose={() => setAdding(false)} />}
    </div>
  )
}
