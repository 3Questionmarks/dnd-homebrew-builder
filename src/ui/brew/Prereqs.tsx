// A prerequisite as ways to meet it, any one of which is enough, each needing all of its conditions.
import { AddMenu } from './AddMenu'
import { FEAT_TAGS } from '../../engine/featTags'
import { subspeciesOf, type Need, type Requires } from '../../engine/prereq'
import type { Registry } from '../../engine/types'
import { profGroups } from './Mods'
import { Chips, Field, Segments } from './parts'

type Key = keyof Need
/** The conditions, as the add menu has them: the key each starts as, and what it starts with */
const KINDS: [Key, string, (reg: Registry) => Partial<Need>, string, string][] = [
  ['level', 'Level', () => ({ level: 4 }), 'Character', 'Min and max'],
  ['classes', 'Class', (reg) => ({ classes: [{ class: Object.keys(reg.classes)[0] ?? '' }] }), 'Character', 'Class, subclass, level'],
  ['species', 'Species', () => ({ species: [] }), 'Character', 'Species, subspecies'],
  ['abilities', 'Ability Score', () => ({ abilities: { of: [{ ability: 'str', min: 13 }] } }), 'Character', 'Score, min, max'],
  ['spellcasting', 'Spellcasting', () => ({ spellcasting: true }), 'What it can do', 'Casts spells, or spell slots of a level'],
  ['proficient', 'Proficiencies', () => ({ proficient: { of: [] } }), 'What it can do', 'Proficiency or Expertise, languages'],
  ['feats', 'Feat', () => ({ feats: [] }), 'What it can do', 'A feat, or feats with a tag'],
  ['dm', 'DM Approval', () => ({ dm: true }), 'Other', 'Locked until the DM allows it'],
  ['note', 'Other (not enforced)', () => ({ note: '' }), 'Other', 'Words only'],
  ['formula', 'Formula (advanced)', () => ({ formula: { check: '', text: '' } }), 'Other', 'Any check the app can work out'],
]
/** a condition that is one of two kinds, switched between in it: the kinds, what each is called, and what it starts with */
const SIBLINGS: [Key, string, () => Partial<Need>][][] = [
  [['spellcasting', 'Can cast spells', () => ({ spellcasting: true })], ['slots', 'Spell slots of level', () => ({ slots: 1 })]],
  [['proficient', 'Proficiency', () => ({ proficient: { of: [] } })], ['expertise', 'Expertise', () => ({ expertise: { of: [] } })]],
  [['feats', 'Feat', () => ({ feats: [] })], ['tagged', 'Tag', () => ({ tagged: { social: 1 } })]],
]
const siblingsOf = (k: Key) => SIBLINGS.find((g) => g.some(([x]) => x === k))
/** keys shown inside another's condition */
const INSIDE: Key[] = ['levelMax', 'subspecies']
const OLD: Partial<Record<Key, string>> = { class: 'Levels in a class', scores: 'Ability scores', anyScore: 'One of some ability scores' }
const kindName = (k: Key) => OLD[k] ?? KINDS.find((x) => x[0] === (siblingsOf(k)?.[0][0] ?? k))?.[1] ?? k
const up = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
const drop = (n: Need, keys: Key[]) => Object.fromEntries(Object.entries(n).filter(([k]) => !keys.includes(k as Key))) as Need

export function Prereqs({ value, onChange, reg }: { value: Requires; onChange: (r: Requires) => void; reg: Registry }) {
  const setWay = (i: number, n: Need) => onChange(value.map((x, j) => (j === i ? n : x)))
  return <div className="brew-ways">
    {value.map((n, i) => {
      // the menu offers a kind until it, and the other kind it can be, are both there
      const has = (k: Key) => k in n || (k === 'level' && 'levelMax' in n)
      const addable = KINDS.filter(([k]) => !(siblingsOf(k) ?? [[k]]).every(([x]) => has(x as Key)))
      const add = (k: Key, fresh: (reg: Registry) => Partial<Need>) => { const g = siblingsOf(k); const free = g?.find(([x]) => !has(x)); setWay(i, { ...n, ...(free ? free[2]() : fresh(reg)) }) }
      return <div key={i}>
        {i > 0 && <div className="brew-or">or</div>}
        <article className="brew-way">
          <header><strong>{value.length > 1 ? `Requires (way ${i + 1})` : 'Requires'}</strong><span className="spacer" />
            <button type="button" className="linkish danger" aria-label="Remove this way" title="Remove this way" onClick={() => onChange(value.filter((_, j) => j !== i))}>✕</button></header>
          {(Object.keys(n) as Key[]).filter((k) => !INSIDE.includes(k) || (k === 'levelMax' && !('level' in n))).map((k) => k === 'levelMax' ? 'level' as Key : k).map((k) => {
            const g = siblingsOf(k)
            return <div key={k} className="brew-need">
              <div className="brew-need-head"><small>{kindName(k)}</small><span className="spacer" />
                <button type="button" className="linkish danger" aria-label={`Remove ${kindName(k)}`} onClick={() => setWay(i, drop(n, k === 'level' ? ['level', 'levelMax'] : k === 'species' ? ['species', 'subspecies'] : [k]))}>✕</button></div>
              {g && <Segments label={kindName(k)} value={k} options={g.map(([x, name]) => [x, name])} onChange={(x) => { if (x !== k && !has(x as Key)) setWay(i, { ...drop(n, [k]), ...g.find(([y]) => y === x)![2]() }) }} />}
              <NeedFields k={k} n={n} set={(x) => setWay(i, x)} reg={reg} /></div>
          })}
          {addable.length > 0 && <AddMenu label="+ Add a condition" items={addable.map(([k, name, , group, hint]) => ({ id: k, name, group, hint }))}
            onPick={(k) => { const x = KINDS.find((y) => y[0] === k)!; add(x[0], x[2]) }} />}
        </article></div>
    })}
    <button type="button" onClick={() => onChange([...value, {}])}>{value.length ? '+ Or' : '+ Add a prerequisite'}</button>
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
    case 'level': {
      const lv = (v: string, k: 'level' | 'levelMax') => { const x = +v; const { [k]: _, ...rest } = n; set(x ? { ...rest, [k]: x } : rest) }
      return <div className="brew-row">
        <Field label="Min"><select value={n.level && n.level > 1 ? n.level : ''} onChange={(e) => lv(e.target.value, 'level')}><option value="">Any</option>{Array.from({ length: 19 }, (_, i) => i + 2).filter((l) => !n.levelMax || l <= n.levelMax).map((l) => <option key={l} value={l}>Level {l}</option>)}</select></Field>
        <Field label="Max"><select value={n.levelMax ?? ''} onChange={(e) => lv(e.target.value, 'levelMax')}><option value="">Any</option>{Array.from({ length: 19 }, (_, i) => i + 1).filter((l) => !n.level || l >= n.level).map((l) => <option key={l} value={l}>Level {l}</option>)}</select></Field></div>
    }
    case 'classes': {
      const rows = n.classes ?? [], put = (v: typeof rows) => set({ ...n, classes: v })
      return <div className="brew-amounts">
        {rows.map((c, j) => <div key={j} className="brew-row">
          <Field label="Class"><select value={c.class} onChange={(e) => put(rows.map((x, y) => (y === j ? { class: e.target.value, ...(x.level ? { level: x.level } : {}) } : x)))}>
            {Object.values(reg.classes).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          <Field label="Subclass"><select value={c.subclass ?? ''} onChange={(e) => put(rows.map((x, y) => (y === j ? { ...x, subclass: e.target.value || undefined } : x)))}><option value="">Any</option>
            {Object.values(reg.subclasses).filter((x) => x.class === c.class).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
          <Field label="Level"><select value={c.level ?? 1} onChange={(e) => put(rows.map((x, y) => (y === j ? { ...x, level: +e.target.value > 1 ? +e.target.value : undefined } : x)))}>
            {Array.from({ length: 20 }, (_, l) => l + 1).map((l) => <option key={l} value={l}>{l === 1 ? 'Any' : `${l}+`}</option>)}</select></Field>
          {rows.length > 1 && <button type="button" className="linkish danger" aria-label="Remove" onClick={() => put(rows.filter((_, y) => y !== j))}>✕</button>}</div>)}
        <button type="button" className="linkish" onClick={() => put([...rows, { class: Object.keys(reg.classes)[0] ?? '' }])}>+ And another class</button>
      </div>
    }
    case 'abilities': {
      const a = n.abilities ?? { of: [] }, rows = a.of, put = (v: Partial<typeof a>) => set({ ...n, abilities: { ...a, ...v } })
      const row = (j: number, v: Partial<(typeof rows)[number]>) => put({ of: rows.map((x, y) => (y === j ? { ...x, ...v } : x)) })
      const num = (v: string) => (v === '' ? undefined : Math.max(1, Math.min(30, +v || 1)))
      return <div className="brew-amounts">
        {rows.map((x, j) => <div key={j}>
          {j > 0 && <button type="button" className="brew-join" title="Switch between and and or" onClick={() => put({ any: !a.any || undefined })}>{a.any ? 'or' : 'and'}</button>}
          <div className="brew-row">
            <Field label="Score"><select value={x.ability} onChange={(e) => row(j, { ability: e.target.value })}>{abilities.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Field>
            <Field label="Min"><input type="number" min={1} max={30} value={x.min ?? ''} placeholder="Any" onChange={(e) => row(j, { min: num(e.target.value) })} /></Field>
            <Field label="Max"><input type="number" min={1} max={30} value={x.max ?? ''} placeholder="Any" onChange={(e) => row(j, { max: num(e.target.value) })} /></Field>
            {rows.length > 1 && <button type="button" className="linkish danger" aria-label="Remove" onClick={() => put({ of: rows.filter((_, y) => y !== j) })}>✕</button>}</div></div>)}
        <div className="brew-row">{(['and', 'or'] as const).map((w) => <button key={w} type="button" className="linkish" title={rows.length > 1 ? `Every score here is joined with ${w}` : undefined}
          onClick={() => put({ of: [...rows, { ability: abilities.find(([id]) => !rows.some((r) => r.ability === id))?.[0] ?? 'str', min: rows[0]?.min ?? 13 }], any: w === 'or' || undefined })}>+ {w === 'and' ? 'And' : 'Or'} another score</button>)}</div>
      </div>
    }
    case 'slots': return <Field label="Of level"><select value={n.slots ?? 1} onChange={(e) => set({ ...n, slots: +e.target.value })}>{Array.from({ length: 9 }, (_, l) => l + 1).map((l) => <option key={l} value={l}>{l === 9 ? 'Level 9' : `Level ${l} or higher`}</option>)}</select></Field>
    case 'class': return <><Amounts label="Class" value={n.class ?? {}} options={Object.values(reg.classes).map((c) => [c.id, c.name])} onChange={(v) => set({ ...n, class: v })} />
      <small className="muted">1 is any level in it. For one class or another, add another way.</small></>
    case 'species': {
      const subs = (n.species ?? []).map((id): [string, [string, string][]] => [id, subspeciesOf(reg, id)]).filter(([, l]) => l.length)
      return <>
        <Chips label="Species" value={n.species ?? []} options={Object.values(reg.species).map((s) => [s.id, s.name])}
          onChange={(v) => { const sub = (n.subspecies ?? []).filter((x) => v.includes(x.split('.')[0])); set({ ...drop(n, ['subspecies']), species: v, ...(sub.length ? { subspecies: sub } : {}) }) }} />
        {subs.map(([id, l]) => <div key={id} className="brew-group"><small className="muted">Subspecies of {reg.species[id]?.name} (none: any)</small>
          <Chips label={`Subspecies of ${reg.species[id]?.name}`} value={(n.subspecies ?? []).filter((x) => x.startsWith(`${id}.`))} options={l}
            onChange={(v) => { const all = [...(n.subspecies ?? []).filter((x) => !x.startsWith(`${id}.`)), ...v]; set({ ...drop(n, ['subspecies']), ...(all.length ? { subspecies: all } : {}) }) }} /></div>)}
        {!subs.length && (n.species?.length ?? 0) > 0 && <small className="muted">No subspecies to pick from: a species has them when one of its traits is a choice between written-out options.</small>}
      </>
    }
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
            {(k === 'expertise' ? [['skill', 'Skills']] : [['skill', 'Skills'], ['tool', 'Tools'], ['weapon', 'Weapons'], ['armor', 'Armor'], ['save', 'Saving throws'], ['language', 'Languages'], ['any', 'Anything']]).map(([v, name]) => <option key={v} value={v}>{name}</option>)}</select></Field></div>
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
    case 'formula': return <>
      <div className="brew-row">
        <Field label="Check" wide><input value={n.formula?.check ?? ''} placeholder="e.g. has.skill.arcana || class.wizard >= 3" onChange={(e) => set({ ...n, formula: { text: n.formula?.text ?? '', check: e.target.value } })} /></Field>
        <Field label="Reads" wide><input value={n.formula?.text ?? ''} placeholder="e.g. Proficiency in Arcana or Wizard 3+" onChange={(e) => set({ ...n, formula: { check: n.formula?.check ?? '', text: e.target.value } })} /></Field></div>
      <details className="brew-more"><summary>How to write one</summary><div className="brew-help">
        <p>It's met when it works out to more than 0. Players read the words in Reads, not the formula.</p>
        <dl>
          <dt><code>level.total</code></dt><dd>character level</dd>
          <dt><code>class.fighter</code></dt><dd>levels in a class (0 without it)</dd>
          <dt><code>subclass.champion</code></dt><dd>1 with that subclass</dd>
          <dt><code>species.elf</code>, <code>species.elf.drow</code></dt><dd>1 for that species, or subspecies</dd>
          <dt><code>score.str</code>, <code>str</code></dt><dd>an ability score, or its modifier (str, dex, con, int, wis, cha)</dd>
          <dt><code>has.skill.arcana</code>, <code>expert.skill.arcana</code></dt><dd>1 with proficiency, or expertise (also tool.…, weapon.…, armor.…, save.…)</dd>
          <dt><code>profs.skill</code></dt><dd>how many skills (or tools, weapons…) it's proficient with</dd>
          <dt><code>feat.alert</code>, <code>feats.tag.social</code></dt><dd>1 with that feat; how many feats with a tag</dd>
          <dt><code>spellcasting</code>, <code>slots.3</code></dt><dd>1 if it casts spells; its level 3 spell slots</dd>
          <dt><code>prof</code></dt><dd>Proficiency Bonus</dd>
        </dl>
        <p>Join them with <code>&amp;&amp;</code> (and), <code>||</code> (or) and <code>!</code> (not); compare with <code>&gt;=</code> <code>&lt;=</code> <code>&gt;</code> <code>&lt;</code> <code>==</code>; work out with <code>+ - * /</code>, <code>max(a, b)</code>, <code>min(a, b)</code>, <code>floor(x)</code>, and brackets. Names are in lower case with _ for spaces: <code>subclass.battle_master</code>.</p>
      </div></details>
    </>
  }
  return null
}
