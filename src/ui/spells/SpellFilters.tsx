import { useState } from 'react'
import { choicesOf, type FilterKey, type Found, type SpellFilter } from '../../engine/spellFilter'
import type { Registry } from '../../engine/types'
import { abbrOf, capital, className } from './show'

const GROUPS: [FilterKey, string][] = [['cls', 'Class'], ['tag', 'Tags'], ['condition', 'Conditions'], ['time', 'Casting time'], ['save', 'Saving throw'], ['type', 'Damage type'], ['attack', 'Attack type'], ['school', 'School']]
const NTH = ['Cantrips', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th']

/** The search box and filters over a list of spells. Only what's in the list can be picked. */
export function SpellFilters({ reg, list, value, onChange, find, onFind, onEnter, autoFocus, clsName = 'Class', nameOf, children }: {
  reg: Registry; list: Found[]; value: SpellFilter; onChange: (f: SpellFilter) => void
  find?: string; /** without it there's no search box */ onFind?: (v: string) => void; onEnter?: () => void; autoFocus?: boolean
  /** what the class filter is called here, and its choices */ clsName?: string; nameOf?: (id: string) => string; /** more buttons beside it */ children?: React.ReactNode
}) {
  const [open, setOpen] = useState(false)
  const toggle = (k: FilterKey, v: string) => { const was = value[k] ?? []; onChange({ ...value, [k]: was.includes(v) ? was.filter((x) => x !== v) : [...was, v] }) }
  const name = (k: FilterKey, v: string) => (k === 'cls' ? (nameOf ?? ((id: string) => className(reg, id)))(v) : k === 'save' ? abbrOf(reg, v) : v === 'bonus' ? 'Bonus Action' : k === 'time' && (v === 'minute' || v === 'hour') ? `${capital(v)}s` : capital(v))
  const chip = (k: FilterKey, v: string, label = name(k, v)) => { const on = !!value[k]?.includes(v); return <button type="button" key={`${k}:${v}`} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => toggle(k, v)}>{label}</button> }
  const levels = choicesOf(list, 'level'), keep = choicesOf(list, 'keep'), groups = GROUPS.map(([k, label]) => [k, k === 'cls' ? clsName : label, choicesOf(list, k)] as const).filter(([k, , c]) => c.length > 1 || (c.length > 0 && k !== 'cls' && k !== 'school') || value[k]?.length)
  const picked = GROUPS.reduce((n, [k]) => n + (value[k]?.length ?? 0), 0), any = picked + (value.level?.length ?? 0) + (value.keep?.length ?? 0) > 0
  return (
    <div className="sp-filters">
      <div className="row sp-bar">
        {onFind && <input type="search" autoFocus={autoFocus} value={find} placeholder="Search names, damage types, conditions or tags" aria-label="Search spells" onChange={(e) => onFind(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter() } }} />}
        {groups.length > 0 && <button type="button" className={picked ? 'on' : ''} aria-expanded={open} onClick={() => setOpen(!open)}>Filters{picked > 0 && ` (${picked})`}</button>}
        {children}
      </div>
      {(levels.length > 1 || keep.length > 0) && <div className="sp-levels">
        <button type="button" className={`role-chip ${any ? '' : 'on'}`} aria-pressed={!any} onClick={() => onChange({})}>All</button>
        {levels.map((l) => chip('level', l, NTH[+l]))}{keep.map((k) => chip('keep', k))}
      </div>}
      {open && <div className="sp-groups">{groups.map(([k, label, choices]) => <div key={k}><b className="small">{label}</b><div className="cast-kinds">{choices.map((v) => chip(k, v))}</div></div>)}</div>}
    </div>
  )
}
