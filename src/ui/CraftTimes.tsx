import { useMemo, useState } from 'react'
import { itemOfKey, suggestedTimes, timeKey } from '../engine/craftTimes'
import { bookCraft, dayHours, hoursOf } from '../engine/projects'
import { settingsOf } from '../engine/settings'
import type { Character, ItemDef, Registry } from '../engine/types'
import { ItemPicker } from './Projects'

type Times = Record<string, number>
const bundle = (it?: ItemDef) => (it?.bundle && it.bundle > 1 ? ` (${it.bundle})` : '')

/** Rules → Downtime: how long particular items take to make, instead of what the books say. */
export function CraftTimes({ char, reg, times, set }: { char: Character; reg: Registry; times: Times; set: (t: Times) => void }) {
  const [adding, setAdding] = useState(false), day = dayHours(char, reg), options = settingsOf(char, reg).options
  const span = (h: number) => (h >= day && h % day === 0 ? `${h / day} day${h === day ? '' : 's'}` : `${hoursOf(h)} hour${h === 1 ? '' : 's'}`)
  const usual = (it?: ItemDef) => { const b = it && bookCraft(it, it.bundle || 1, options); return b && b.days * day }
  const rows = Object.entries(times).map(([key, h]) => ({ key, h, it: itemOfKey(reg, key) })).sort((a, b) => (a.it?.name ?? a.key).localeCompare(b.it?.name ?? b.key))
  const groups = useMemo(() => suggestedTimes(reg), [reg])
  const longest = (keys: string[]) => Math.max(...keys.map((k) => usual(itemOfKey(reg, k)) ?? 0)), shortest = (keys: string[]) => Math.min(...keys.map((k) => usual(itemOfKey(reg, k)) ?? 0))
  const drop = (key: string) => { const n = { ...times }; delete n[key]; set(n) }
  return (
    <>
      <p className="muted small">Hours of work for one person at normal speed.</p>
      {rows.length > 0 && <div className="craft-times">{rows.map(({ key, h, it }) => <div key={key} className="setting-row">
        <div><strong>{it?.name ?? key}{bundle(it)}</strong>{usual(it) !== undefined && <div className="muted small">Otherwise {span(usual(it)!)}</div>}</div>
        <span className="row tight" style={{ flexWrap: 'nowrap' }}><input type="number" className="opt-num" min={0} step="any" aria-label={`Hours for ${it?.name ?? key}`} value={h} onChange={(e) => set({ ...times, [key]: Math.max(0, +e.target.value || 0) })} /> h
          <button className="linkish" aria-label={`Remove ${it?.name ?? key}`} onClick={() => drop(key)}>✕</button></span></div>)}</div>}
      <div className="row"><button onClick={() => setAdding(true)}>+ Item</button></div>
      <details className="craft-suggest"><summary>Suggested times</summary>
        {groups.map((g) => { const on = g.keys.every((k) => times[k] === g.hours), from = shortest(g.keys), to = longest(g.keys)
          return <div key={g.name} className="setting-row"><div><strong>{g.name}</strong>
            <div className="muted small">{span(g.hours)} instead of {from === to ? span(to) : `${span(from)} to ${span(to)}`}{g.keys.length > 1 && `: ${g.keys.map((k) => itemOfKey(reg, k)?.name).join(', ')}`}</div></div>
            <button className={on ? 'on' : ''} aria-pressed={on} onClick={() => set(on ? Object.fromEntries(Object.entries(times).filter(([k]) => !g.keys.includes(k))) : { ...times, ...Object.fromEntries(g.keys.map((k) => [k, g.hours])) })}>{on ? 'Added' : 'Add'}</button></div> })}
      </details>
      {adding && <ItemPicker {...{ char, reg }} title="Set the time for an item" choose={(it) => { set({ ...times, [timeKey(it)]: times[timeKey(it)] ?? usual(it) ?? day }); setAdding(false) }} onClose={() => setAdding(false)} />}
    </>
  )
}
