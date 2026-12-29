// What a feat (and later other homebrew) gives, one row at a time, made into effects and choices by engine/brew/feat.ts.
import { parse } from 'yaml'
import type { Benefit } from '../../engine/brew/feat'
import { DAMAGE_TYPES } from '../../engine/dice'
import type { Registry } from '../../engine/types'
import { Chips, Field, Segments } from './parts'

const KINDS: [Benefit['kind'], string, string][] = [
  ['asi', 'Ability Score Increase', 'Raise a score, or one of a few the player picks'],
  ['bonus', 'Bonus to a number', 'AC, Hit Points, Speed, a save, a skill…'],
  ['prof', 'Proficiency', 'Skills, saves, armor, weapons or tools it always gives'],
  ['skills', 'Choose skills', 'The player picks skills to be proficient, or have Expertise, in'],
  ['expertise', 'Expertise', 'Skills it always gives Expertise in'],
  ['uses', 'Limited uses', 'A number of uses that come back on a rest'],
  ['defense', 'Resistance or immunity', 'To damage types'],
  ['saveAdv', 'Advantage on saves', 'Against some things, listed under Saving throws'],
  ['note', 'Reminder', "A line on the sheet for what it can't work out"],
  ['raw', 'Anything else (YAML)', 'Any effect from content/README.md'],
]
export const kindName = (k: Benefit['kind']) => KINDS.find((x) => x[0] === k)?.[1] ?? k

const fresh = (k: Benefit['kind']): Benefit => {
  switch (k) {
    case 'asi': return { kind: k, abilities: [], amount: 1 }
    case 'bonus': return { kind: k, stat: 'ac', value: '1' }
    case 'prof': case 'expertise': return { kind: k, list: [] }
    case 'skills': return { kind: k, choose: 1, grant: 'proficiency', filter: [] }
    case 'uses': return { kind: k, name: '', max: 'prof', reset: 'long rest' }
    case 'defense': return { kind: k, as: 'resist', types: [] }
    case 'saveAdv': case 'note': return { kind: k, text: '' }
    case 'raw': return { kind: k, as: 'effect', yaml: 'add: { speed: 10 }' }
  }
}

export function Benefits({ list, onChange, reg }: { list: Benefit[]; onChange: (l: Benefit[]) => void; reg: Registry }) {
  const set = (i: number, b: Benefit) => onChange(list.map((x, j) => (j === i ? b : x)))
  return <div className="brew-benefits">
    {list.map((b, i) => <article key={i} className="brew-benefit">
      <header><strong>{kindName(b.kind)}</strong><span className="spacer" />
        <button type="button" className="linkish" disabled={i === 0} aria-label="Move up" title="Move up" onClick={() => onChange(list.map((x, j) => (j === i - 1 ? b : j === i ? list[i - 1] : x)))}>↑</button>
        <button type="button" className="linkish danger" aria-label="Remove" title="Remove" onClick={() => onChange(list.filter((_, j) => j !== i))}>✕</button></header>
      <BenefitFields b={b} set={(x) => set(i, x)} reg={reg} />
    </article>)}
    <details className="brew-add"><summary className="button-like">+ Add what it gives</summary>
      <div className="brew-add-grid">{KINDS.map(([k, name, tip]) => <button type="button" key={k} onClick={(e) => { onChange([...list, fresh(k)]); (e.currentTarget.closest('details') as HTMLDetailsElement).open = false }}><strong>{name}</strong><small className="muted">{tip}</small></button>)}</div>
    </details>
  </div>
}

function BenefitFields({ b, set, reg }: { b: Benefit; set: (b: Benefit) => void; reg: Registry }) {
  const abilities = reg.rules.abilities.map((a): [string, string] => [a.id, a.name])
  const skills = reg.rules.skills.map((s): [string, string] => [s.id, s.name])
  switch (b.kind) {
    case 'asi': return <>
      <Chips label="Abilities" value={b.abilities} options={abilities} onChange={(abilities) => set({ ...b, abilities })} />
      <div className="brew-row"><Field label="By"><input type="number" min={1} max={4} value={b.amount} onChange={(e) => set({ ...b, amount: Math.max(1, +e.target.value || 1) })} /></Field>
        <small className="muted">{b.abilities.length === 1 ? 'Always this score' : b.abilities.length ? 'The player picks one of these' : 'The player picks any score'}</small></div></>
    case 'bonus': return <div className="brew-row">
      <Field label="To"><select value={STATS(reg).some(([v]) => v === b.stat) ? b.stat : ''} onChange={(e) => set({ ...b, stat: e.target.value || b.stat })}>
        {STATS(reg).map(([v, name, group]) => <option key={v} value={v}>{group ? `${group}: ${name}` : name}</option>)}<option value="">Something else…</option></select></Field>
      {!STATS(reg).some(([v]) => v === b.stat) && <Field label="Stat"><input value={b.stat} onChange={(e) => set({ ...b, stat: e.target.value.trim() })} placeholder="e.g. passive.insight" /></Field>}
      <Field label="Adds"><input value={b.value} onChange={(e) => set({ ...b, value: e.target.value })} title="A number, or a formula: prof, level, 2 * level, max(1, wis)" /></Field>
      <Field label="Only while" wide><input value={b.when ?? ''} placeholder="Always (or a formula, e.g. !armored)" onChange={(e) => set({ ...b, when: e.target.value || undefined })} /></Field></div>
    case 'prof': case 'expertise': {
      const groups = profGroups(reg, b.kind === 'expertise')
      return <>{groups.map(([g, opts]) => <div key={g} className="brew-group"><small className="muted">{g}</small>
        <Chips label={g} value={b.list.filter((x) => opts.some(([v]) => v === x))} options={opts} onChange={(v) => set({ ...b, list: [...b.list.filter((x) => !opts.some(([o]) => o === x)), ...v] })} /></div>)}</>
    }
    case 'skills': return <>
      <div className="brew-row"><Field label="How many"><input type="number" min={1} max={18} value={b.choose} onChange={(e) => set({ ...b, choose: Math.max(1, +e.target.value || 1) })} /></Field>
        <Segments label="Gives" value={b.grant} options={[['proficiency', 'Proficiency'], ['expertise', 'Expertise']]} onChange={(grant) => set({ ...b, grant })} /></div>
      <small className="muted">From {b.filter.length ? 'these' : 'any skill'}:</small>
      <Chips label="Skills to pick from" value={b.filter} options={skills} onChange={(filter) => set({ ...b, filter })} /></>
    case 'uses': return <div className="brew-row">
      <Field label="Called" wide><input value={b.name} placeholder="Usually the feat's name" onChange={(e) => set({ ...b, name: e.target.value })} /></Field>
      <Field label="How many"><input value={b.max} title="A number, or a formula: prof, level, max(1, cha)" onChange={(e) => set({ ...b, max: e.target.value })} /></Field>
      <Segments label="Back on" value={b.reset === 'short rest' ? 'short rest' : 'long rest'} options={[['short rest', 'Short or Long Rest'], ['long rest', 'Long Rest']]} onChange={(reset) => set({ ...b, reset })} /></div>
    case 'defense': return <>
      <Segments label="What" value={b.as} options={[['resist', 'Resistance'], ['immune', 'Immunity'], ['vulnerable', 'Vulnerability']]} onChange={(as) => set({ ...b, as })} />
      <Chips label="Damage types" value={b.types} options={DAMAGE_TYPES.map((t): [string, string] => [t, t[0].toUpperCase() + t.slice(1)])} onChange={(types) => set({ ...b, types })} /></>
    case 'saveAdv': return <Field label="Advantage on saves" wide><input value={b.text} placeholder="to avoid or end the [c]Frightened[/c] condition" onChange={(e) => set({ ...b, text: e.target.value })} /></Field>
    case 'note': return <Field label="On the sheet" wide><input value={b.text} placeholder="Once per turn, add {prof} to one damage roll" onChange={(e) => set({ ...b, text: e.target.value })} /></Field>
    case 'raw': {
      let err = ''
      try { const v = parse(b.yaml); if (!v || typeof v !== 'object' || Array.isArray(v)) err = 'Write one effect: keys and values' } catch (e) { err = (e as Error).message.split('\n')[0] }
      return <>
        <Segments label="It's" value={b.as} options={[['effect', 'An effect'], ['choice', 'A choice']]} onChange={(as) => set({ ...b, as })} />
        <textarea className="brew-yaml" rows={Math.min(10, b.yaml.split('\n').length + 1)} spellCheck={false} value={b.yaml} aria-label="YAML" onChange={(e) => set({ ...b, yaml: e.target.value })} />
        {err && <small className="brew-err">{err}</small>}</>
    }
  }
}

/** The numbers a bonus can go to: [stat, name, group]. */
const STATS = (reg: Registry): [string, string, string?][] => [
  ['ac', 'Armor Class'], ['hp', 'Hit Point maximum'], ['initiative', 'Initiative'], ['speed', 'Speed'],
  ['attack', 'Attack rolls'], ['attack.melee', 'Melee attack rolls'], ['attack.ranged', 'Ranged attack rolls'],
  ['damage', 'Damage'], ['damage.melee', 'Melee damage'], ['damage.ranged', 'Ranged damage'],
  ['passive.perception', 'Passive Perception'],
  ...reg.rules.abilities.map((a): [string, string, string] => [`save.${a.id}`, a.name, 'Saving throw']),
  ...reg.rules.skills.map((s): [string, string, string] => [`skill.${s.id}`, s.name, 'Skill']),
]

/** What can be proficient, by group: [group, [id, name][]]. With `skillsOnly`, for Expertise. */
export function profGroups(reg: Registry, skillsOnly = false): [string, [string, string][]][] {
  const skills = reg.rules.skills.map((s): [string, string] => [`skill.${s.id}`, s.name])
  if (skillsOnly) return [['Skills', skills]]
  return [['Skills', skills], ['Saving throws', reg.rules.abilities.map((a): [string, string] => [`save.${a.id}`, a.name])],
    ['Armor', [['armor.light', 'Light'], ['armor.medium', 'Medium'], ['armor.heavy', 'Heavy'], ['armor.shield', 'Shields']]],
    ['Weapons', [['weapon.simple', 'Simple'], ['weapon.martial', 'Martial']]],
    ['Tools', Object.values(reg.items).filter((it) => it.type === 'tool').map((it): [string, string] => [`tool.${it.id}`, it.name]).sort((a, c) => a[1].localeCompare(c[1]))]]
}
