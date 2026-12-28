import { choicesOf, calledOf, costOf, countOf, defOf, numsOf, reusable, type Summoned } from '../../engine/extras'
import type { Computed } from '../../engine/compute'
import type { MySpell } from '../../engine/spells'
import type { Character, Registry } from '../../engine/types'

interface Option { key: string; name: string; group: string; cost: number; pick: Summoned }
export interface SummonChoice { options: Option[]; most: number; as?: string[]; start: Summoned[] }
const keyOf = (x: Summoned) => (x.extra ?? x.copy ? `x:${x.extra ?? x.copy}` : `${x.from}/${x.form ?? ''}`)

/** What a spell can bring: from its stat blocks, or one that's in Extras already. */
export function summonOptions(char: Character, reg: Registry, s: MySpell, comp: Computed, level: number): SummonChoice {
  const defs = choicesOf(s.def, reg), as = s.def.summons?.as, most = countOf(s.def, numsOf(s, comp, level))
  const have = reusable(char, s.key).map((x): Option => ({ key: `x:${x.uid}`, name: calledOf(x, reg), group: 'From Extras', cost: costOf(defOf(x, reg), x.form), pick: { extra: x.uid } }))
  const fresh = defs.flatMap((d): Option[] => (d.forms?.length ? d.forms.map((f) => ({ key: `${d.id}/${f.name}`, name: defs.length > 1 ? `${d.name} (${f.name})` : f.name, group: 'New', cost: costOf(d, f.name), pick: { from: d.id, form: f.name } })) : [{ key: `${d.id}/`, name: s.def.summons?.change?.name ?? d.name, group: 'New', cost: 1, pick: { from: d.id } }]))
  const options = [...fresh, ...have], last = have.find((o) => char.settings?.extras?.some((x) => x.uid === o.pick.extra && x.cast)), first = most > 1 ? undefined : last ?? fresh[0]
  return { options, most, as, start: first ? [{ ...first.pick, ...(as && !first.pick.extra ? { as: as[0] } : {}) }] : [] }
}
const spent = (l: Summoned[], c: SummonChoice) => l.reduce((n, x) => n + (c.options.find((o) => o.key === keyOf(x))?.cost ?? Infinity), 0)
/** Whether what was picked can still be had, such as after another slot is picked. */
export const fitsChoice = (l: Summoned[], c: SummonChoice) => spent(l, c) <= c.most

export function SummonPick({ choice: c, value, set }: { choice: SummonChoice; value: Summoned[]; set: (l: Summoned[]) => void }) {
  const { options, most, as } = c, picked = value[0]
  if (!options.length) return <small>To track what this creates, add it in Extras first, then pick it here.</small>
  if (most === 1) {
    const kept = !!picked?.extra, choose = (o: Option) => set([{ ...o.pick, ...(as && !o.pick.extra ? { as: picked?.as ?? as[0] } : {}) }])
    return <>
      <div className="cast-line"><span>Creature</span>{options.length > 6
        ? <select value={picked && keyOf(picked)} onChange={(e) => choose(options.find((o) => o.key === e.target.value)!)}>{[...new Set(options.map((o) => o.group))].map((g) => <optgroup key={g} label={g}>{options.filter((o) => o.group === g).map((o) => <option key={o.key} value={o.key}>{o.name}</option>)}</optgroup>)}</select>
        : <span className="cast-kinds">{options.map((o) => { const on = !!picked && keyOf(picked) === o.key; return <button type="button" key={o.key} className={`role-chip ${on ? 'on' : ''}`} aria-pressed={on} title={o.group === 'New' ? undefined : o.group} onClick={() => choose(o)}>{o.name}</button> })}</span>}</div>
      {as && picked && !kept && <div className="cast-line"><span>Type</span><span className="cast-kinds">{as.map((t) => <button type="button" key={t} className={`role-chip ${picked.as === t ? 'on' : ''}`} aria-pressed={picked.as === t} onClick={() => set([{ ...picked, as: t }])}>{t}</button>)}</span></div>}
    </>
  }
  const count = (o: Option) => value.filter((x) => keyOf(x) === o.key).length, total = spent(value, c)
  const put = (o: Option, n: number) => set([...value.filter((x) => keyOf(x) !== o.key), ...Array.from({ length: Math.max(0, n) }, (_, i): Summoned => (o.pick.extra && i ? { copy: o.pick.extra } : o.pick))])
  return <div className="cast-line sb-many"><span>Creatures<small className="muted block">{total} of {most}</small></span><span>{options.map((o) => <span key={o.key} className="sb-count">
    <button type="button" className="small" aria-label={`One less ${o.name}`} disabled={!count(o)} onClick={() => put(o, count(o) - 1)}>−</button><b>{count(o)}</b><button type="button" className="small" aria-label={`One more ${o.name}`} disabled={total + o.cost > most} onClick={() => put(o, count(o) + 1)}>+</button>
    {o.name}{o.cost > 1 && <small className="muted"> counts as {o.cost}</small>}{o.group !== 'New' && <small className="muted"> from Extras</small>}</span>)}</span></div>
}
