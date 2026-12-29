// A prerequisite as ways to meet it, any one of which is enough, each needing all of its conditions.
import { FEAT_TAGS } from '../../engine/featTags'
import type { Need, Requires } from '../../engine/prereq'
import type { Registry } from '../../engine/types'
import { profGroups } from './Benefits'
import { Chips, Field, Segments } from './parts'

type Key = keyof Need
const KINDS: [Key, string, () => Need[Key]][] = [
  ['level', 'Character level', () => 4],
  ['class', 'Levels in a class', () => ({})],
  ['species', 'Species', () => []],
  ['scores', 'Ability scores', () => ({ str: 13 })],
  ['anyScore', 'One of some ability scores', () => ({ str: 13, dex: 13 })],
  ['spellcasting', 'Spellcasting or Pact Magic', () => true],
  ['proficient', 'Proficiencies', () => ({ of: [] })],
  ['expertise', 'Expertise', () => ({ of: [] })],
  ['feats', 'Other feats', () => []],
  ['tagged', 'Feats with a tag', () => ({ social: 2 })],
  ['dm', "The DM's permission", () => true],
  ['note', 'Words only (not checked)', () => ''],
  ['formula', 'A formula', () => ({ check: '', text: '' })],
]
const kindName = (k: Key) => KINDS.find((x) => x[0] === k)?.[1] ?? k
const up = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

export function Prereqs({ value, onChange, reg }: { value: Requires; onChange: (r: Requires) => void; reg: Registry }) {
  const setWay = (i: number, n: Need) => onChange(value.map((x, j) => (j === i ? n : x)))
  return <div className="brew-ways">
    {value.map((n, i) => <div key={i}>
      {i > 0 && <div className="brew-or">or</div>}
      <article className="brew-way">
        <header><strong>{value.length > 1 ? `Way ${i + 1}: needs all of these` : 'Needs all of these'}</strong><span className="spacer" />
          <button type="button" className="linkish danger" aria-label="Remove this way" title="Remove this way" onClick={() => onChange(value.filter((_, j) => j !== i))}>✕</button></header>
        {(Object.keys(n) as Key[]).map((k) => <div key={k} className="brew-need">
          <div className="brew-need-head"><small>{kindName(k)}</small><span className="spacer" />
            <button type="button" className="linkish danger" aria-label={`Remove ${kindName(k)}`} onClick={() => { const { [k]: _, ...rest } = n; setWay(i, rest) }}>✕</button></div>
          <NeedFields k={k} n={n} set={(x) => setWay(i, x)} reg={reg} /></div>)}
        <details className="brew-add"><summary className="button-like">+ Add a condition</summary>
          <div className="brew-add-grid">{KINDS.filter(([k]) => !(k in n)).map(([k, name, fresh]) => <button type="button" key={k} onClick={(e) => { setWay(i, { ...n, [k]: fresh() }); (e.currentTarget.closest('details') as HTMLDetailsElement).open = false }}>{name}</button>)}</div>
        </details>
      </article></div>)}
    <button type="button" onClick={() => onChange([...value, {}])}>{value.length ? '+ Another way to meet it (or)' : '+ Add a prerequisite'}</button>
  </div>
}

/** A number for each of some things: an ability, a class, a tag. */
function Amounts({ value, options, onChange, label, min = 1 }: { value: Record<string, number>; options: [string, string][]; onChange: (v: Record<string, number>) => void; label: string; min?: number }) {
  const rows = Object.entries(value)
  return <div className="brew-amounts">
    {rows.map(([id, v], i) => <div key={i} className="brew-row">
      <select aria-label={label} value={id} onChange={(e) => onChange(Object.fromEntries(rows.map(([x, y]) => (x === id ? [e.target.value, y] : [x, y]))))}>
        {options.filter(([o]) => o === id || !(o in value)).map(([o, name]) => <option key={o} value={o}>{name}</option>)}</select>
      <input type="number" aria-label="At least" min={min} max={30} value={v} onChange={(e) => onChange({ ...value, [id]: Math.max(min, +e.target.value || min) })} />
      <button type="button" className="linkish danger" aria-label="Remove" onClick={() => onChange(Object.fromEntries(rows.filter(([x]) => x !== id)))}>✕</button></div>)}
    {options.some(([o]) => !(o in value)) && <button type="button" className="linkish" onClick={() => onChange({ ...value, [options.find(([o]) => !(o in value))![0]]: rows[0]?.[1] ?? (min > 1 ? min : 1) })}>+ Another</button>}
  </div>
}

function NeedFields({ k, n, set, reg }: { k: Key; n: Need; set: (n: Need) => void; reg: Registry }) {
  const abilities = reg.rules.abilities.map((a): [string, string] => [a.id, a.name])
  switch (k) {
    case 'level': return <Field label="At least"><select value={n.level} onChange={(e) => set({ ...n, level: +e.target.value })}>{Array.from({ length: 19 }, (_, i) => i + 2).map((l) => <option key={l} value={l}>Level {l}+</option>)}</select></Field>
    case 'class': return <><Amounts label="Class" value={n.class ?? {}} options={Object.values(reg.classes).map((c) => [c.id, c.name])} onChange={(v) => set({ ...n, class: v })} />
      <small className="muted">1 is any level in it. For one class or another, add another way.</small></>
    case 'species': return <Chips label="Species" value={n.species ?? []} options={Object.values(reg.species).map((s) => [s.id, s.name])} onChange={(v) => set({ ...n, species: v })} />
    case 'scores': return <Amounts label="Ability" min={1} value={n.scores ?? {}} options={abilities} onChange={(v) => set({ ...n, scores: v })} />
    case 'anyScore': return <Amounts label="Ability" min={1} value={n.anyScore ?? {}} options={abilities} onChange={(v) => set({ ...n, anyScore: v })} />
    case 'spellcasting': case 'dm': return null
    case 'proficient': case 'expertise': {
      const p = n[k] ?? {}, of = p.of ?? [], mode = p.total ? 'total' : p.count && p.count < of.length ? 'some' : 'all'
      const put = (x: typeof p) => set({ ...n, [k]: x })
      return <>
        <Segments label="Needs" value={mode} options={[['all', 'All of these'], ['some', 'Some of these'], ['total', 'A number of any']]} onChange={(m) => put(m === 'total' ? { total: { kind: 'skill', count: 5 } } : m === 'some' ? { of, count: 1 } : { of })} />
        {mode === 'total' ? <div className="brew-row">
          <Field label="At least"><input type="number" min={1} max={40} value={p.total!.count} onChange={(e) => put({ total: { ...p.total!, count: Math.max(1, +e.target.value || 1) } })} /></Field>
          <Field label="Of"><select value={p.total!.kind} onChange={(e) => put({ total: { ...p.total!, kind: e.target.value } })}>
            {(k === 'expertise' ? [['skill', 'Skills']] : [['skill', 'Skills'], ['tool', 'Tools'], ['weapon', 'Weapons'], ['armor', 'Armor'], ['save', 'Saving throws'], ['any', 'Anything']]).map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></Field></div>
          : <>
            {mode === 'some' && <Field label="At least this many of them"><input type="number" min={1} max={Math.max(1, of.length)} value={p.count} onChange={(e) => put({ of, count: Math.max(1, +e.target.value || 1) })} /></Field>}
            {profGroups(reg, k === 'expertise').map(([g, opts]) => <div key={g} className="brew-group"><small className="muted">{g}</small>
              <Chips label={g} value={of.filter((x) => opts.some(([v]) => v === x))} options={opts} onChange={(v) => put({ ...p, of: [...of.filter((x) => !opts.some(([o]) => o === x)), ...v] })} /></div>)}</>}
      </>
    }
    case 'feats': return <><Chips label="Feats" value={n.feats ?? []} options={(n.feats ?? []).map((id) => [id, reg.feats[id]?.name ?? up(id)])} onChange={(v) => set({ ...n, feats: v })} />
      <select aria-label="Add a feat" value="" onChange={(e) => e.target.value && set({ ...n, feats: [...(n.feats ?? []), e.target.value] })}><option value="">Add a feat…</option>
        {Object.values(reg.feats).filter((f) => !n.feats?.includes(f.id)).sort((a, b) => a.name.localeCompare(b.name)).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></>
    case 'tagged': return <Amounts label="Tag" value={n.tagged ?? {}} options={[...new Set([...FEAT_TAGS, ...Object.values(reg.feats).flatMap((f) => f.tags ?? []), ...Object.keys(n.tagged ?? {})])].map((t) => [t, up(t)])} onChange={(v) => set({ ...n, tagged: v })} />
    case 'note': return <input aria-label="Words" value={n.note ?? ''} placeholder="e.g. Can speak Draconic" onChange={(e) => set({ ...n, note: e.target.value })} />
    case 'formula': return <div className="brew-row">
      <Field label="Check (a formula)" wide><input value={n.formula?.check ?? ''} placeholder="e.g. has.skill.arcana || class.wizard" onChange={(e) => set({ ...n, formula: { text: n.formula?.text ?? '', check: e.target.value } })} /></Field>
      <Field label="Reads" wide><input value={n.formula?.text ?? ''} onChange={(e) => set({ ...n, formula: { check: n.formula?.check ?? '', text: e.target.value } })} /></Field></div>
  }
  return null
}
