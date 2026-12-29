// What homebrew gives: a table of modifiers, a type, what it changes and how, each row; and options, a choice between
// named options that each have modifiers of their own. engine/brew/mods.ts makes them into effects and choices.
import { parse } from 'yaml'
import { emptyGroup, isChoice, newGroup, type Mod, type ModType, type OptionForm, type OptionGroup } from '../../engine/brew/mods'
import { DAMAGE_TYPES } from '../../engine/dice'
import { slug } from '../../engine/loader'
import type { Registry } from '../../engine/types'
import { Chips, Field, TextBox } from './parts'

type Sub = 'stat' | 'roll' | 'prof' | 'expert' | 'damage' | 'condition' | 'name' | 'none'
type Val = 'formula' | 'dice' | 'text' | 'none' | 'amount'
/** [type, name, group, what it changes, how] */
const TYPES: [ModType, string, string, Sub, Val][] = [
  ['bonus', 'Bonus', 'Numbers', 'stat', 'formula'],
  ['set', 'Set to', 'Numbers', 'stat', 'formula'],
  ['atLeast', 'At least', 'Numbers', 'stat', 'formula'],
  ['atMost', 'No more than', 'Numbers', 'stat', 'formula'],
  ['scale', 'Change by a percentage', 'Numbers', 'stat', 'formula'],
  ['unarmoredAC', 'Armor Class without armor', 'Numbers', 'none', 'formula'],
  ['advantage', 'Advantage', 'Rolls', 'roll', 'none'],
  ['disadvantage', 'Disadvantage', 'Rolls', 'roll', 'none'],
  ['rollBonus', 'Add dice or a number', 'Rolls', 'roll', 'dice'],
  ['autoFail', 'Fails automatically', 'Rolls', 'roll', 'none'],
  ['saveAdv', 'Advantage on saves against…', 'Rolls', 'none', 'text'],
  ['saveDis', 'Disadvantage on saves against…', 'Rolls', 'none', 'text'],
  ['proficiency', 'Proficiency', 'Proficiencies', 'prof', 'none'],
  ['expertise', 'Expertise', 'Proficiencies', 'expert', 'none'],
  ['resist', 'Resistance', 'Defenses', 'damage', 'none'],
  ['immune', 'Immunity', 'Defenses', 'damage', 'none'],
  ['vulnerable', 'Vulnerability', 'Defenses', 'damage', 'none'],
  ['conditionImmune', 'Immunity to a condition', 'Defenses', 'condition', 'none'],
  ['chooseScore', 'Ability scores to choose', 'The player chooses', 'none', 'amount'],
  ['chooseSkill', 'Skills to choose', 'The player chooses', 'none', 'none'],
  ['chooseLanguage', 'Languages to choose', 'The player chooses', 'none', 'none'],
  ['chooseFeat', 'A feat to choose', 'The player chooses', 'none', 'none'],
  ['uses', 'Limited uses', 'Other', 'name', 'formula'],
  ['note', 'Reminder on the sheet', 'Other', 'none', 'text'],
  ['raw', 'Anything else (YAML)', 'Other', 'none', 'none'],
]
const info = (t: ModType) => TYPES.find((x) => x[0] === t)!
const modName = (t: ModType) => info(t)[1]
const up = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

type Opt = [string, string]
/** what a row of each kind can change, by group */
function subs(kind: Sub, reg: Registry): [string, Opt[]][] {
  const ab = reg.rules.abilities, sk = reg.rules.skills
  switch (kind) {
    case 'stat': return [
      ['General', [['ac', 'Armor Class'], ['hp', 'Hit Point maximum'], ['initiative', 'Initiative'], ['prof', 'Proficiency Bonus'], ['passive.perception', 'Passive Perception'], ['critRange', 'Critical Hit range']]],
      ['Speed', [['speed', 'Speed'], ['speed.fly', 'Fly Speed'], ['speed.swim', 'Swim Speed'], ['speed.climb', 'Climb Speed'], ['speed.burrow', 'Burrow Speed']]],
      ['Senses', [['sense.darkvision', 'Darkvision'], ['sense.blindsight', 'Blindsight'], ['sense.tremorsense', 'Tremorsense'], ['sense.truesight', 'Truesight']]],
      ['Ability scores', ab.map((a): Opt => [`score.${a.id}`, a.name])],
      ['Ability score maximum', ab.map((a): Opt => [`max.${a.id}`, a.name])],
      ['Attacks', [['attack', 'Attack rolls'], ['attack.melee', 'Melee attack rolls'], ['attack.ranged', 'Ranged attack rolls'], ['attack.unarmed', 'Unarmed Strikes'], ['damage', 'Damage'], ['damage.melee', 'Melee damage'], ['damage.ranged', 'Ranged damage']]],
      ['Spells', [['spell.attack', 'Spell attack rolls'], ['spell.dc', 'Spell save DC']]],
      ['Saving throws', ab.map((a): Opt => [`save.${a.id}`, a.name])],
      ['Skills', sk.map((s): Opt => [`skill.${s.id}`, s.name])],
    ]
    case 'roll': return [
      ['Any', [['d20', 'Every D20 Test'], ['check', 'Ability checks'], ['save', 'Saving throws'], ['attack', 'Attack rolls'], ['attack.melee', 'Melee attack rolls'], ['attack.ranged', 'Ranged attack rolls'], ['initiative', 'Initiative'], ['deathSave', 'Death Saving Throws']]],
      ['Ability checks', ab.map((a): Opt => [`check.${a.id}`, a.name])],
      ['Saving throws', ab.map((a): Opt => [`save.${a.id}`, a.name])],
      ['Skills', sk.map((s): Opt => [`skill.${s.id}`, s.name])],
    ]
    case 'prof': return profGroups(reg)
    case 'expert': return profGroups(reg).filter(([g]) => g === 'Skills' || g === 'Tools')
    case 'damage': return [['Damage', DAMAGE_TYPES.map((t): Opt => [t, up(t)])]]
    case 'condition': return [['Conditions', Object.values(reg.glossary).filter((g) => g.category === 'condition').sort((a, b) => a.name.localeCompare(b.name)).map((g): Opt => [g.id, g.name])]]
    default: return []
  }
}

/** What can be proficient, by group. */
export function profGroups(reg: Registry, skillsOnly = false): [string, Opt[]][] {
  const skills = reg.rules.skills.map((s): Opt => [`skill.${s.id}`, s.name])
  if (skillsOnly) return [['Skills', skills]]
  return [['Skills', skills], ['Saving throws', reg.rules.abilities.map((a): Opt => [`save.${a.id}`, a.name])],
    ['Armor', [['armor.light', 'Light'], ['armor.medium', 'Medium'], ['armor.heavy', 'Heavy'], ['armor.shield', 'Shields']]],
    ['Weapons', [['weapon.simple', 'Simple'], ['weapon.martial', 'Martial']]],
    ['Tools', Object.values(reg.items).filter((it) => it.type === 'tool').map((it): Opt => [`tool.${it.id}`, it.name]).sort((a, c) => a[1].localeCompare(c[1]))],
    ['Languages', (reg.rules.languages ?? []).map((l): Opt => [`language.${l.id ?? slug(l.name)}`, l.name])]]
}

/** One of a list in groups, or anything typed. */
function Pick({ value, groups, onChange, label }: { value: string; groups: [string, Opt[]][]; onChange: (v: string) => void; label: string }) {
  const known = groups.some(([, o]) => o.some(([v]) => v === value))
  return <div className="brew-pick">
    <select aria-label={label} value={known ? value : '*'} onChange={(e) => onChange(e.target.value === '*' ? '' : e.target.value)}>
      {groups.map(([g, o]) => <optgroup key={g} label={g}>{o.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</optgroup>)}
      <option value="*">Something else…</option></select>
    {!known && <input aria-label={`${label}, as a key`} value={value} placeholder="a key, e.g. passive.insight" onChange={(e) => onChange(e.target.value.trim())} />}
  </div>
}

const fresh = (type: ModType, reg: Registry): Mod => {
  const [, , , sub, val] = info(type), first = subs(sub, reg)[0]?.[1][0]?.[0] ?? ''
  const m: Mod = { type, sub: sub === 'name' ? '' : first, value: val === 'formula' ? (type === 'uses' ? 'prof' : type === 'unarmoredAC' ? '10 + dex + con' : '1') : val === 'dice' ? '1d4' : val === 'amount' ? '1' : '', g: newGroup() }
  if (isChoice(type)) Object.assign(m, { count: 1, from: [], ...(type === 'chooseSkill' ? { grant: 'proficiency' } : {}) })
  if (type === 'uses') m.reset = 'long rest'
  if (type === 'raw') { m.as = 'effect'; m.value = 'add: { speed: 10 }' }
  return m
}

/** The modifiers, as a table. */
export function ModTable({ mods, onChange, reg }: { mods: Mod[]; onChange: (m: Mod[]) => void; reg: Registry }) {
  const set = (i: number, m: Mod) => onChange(mods.map((x, j) => (j === i ? m : x)))
  const groups = [...new Set(TYPES.map((t) => t[2]))]
  return <div className="brew-mods">
    {mods.length > 0 && <div className="brew-mod head" aria-hidden><span>Type</span><span>Applies to</span><span>Value</span><span>Only while</span><span /></div>}
    {mods.map((m, i) => {
      const [, , , sub, val] = info(m.type)
      // changing the type keeps what can be kept
      const retype = (type: ModType) => { const n = fresh(type, reg), s = info(type)[3]; set(i, { ...n, ...(s === sub && sub !== 'none' ? { sub: m.sub } : {}), when: m.when }) }
      return <div key={i} className={`brew-mod ${isChoice(m.type) || m.type === 'raw' ? 'tall' : ''}`}>
        <select aria-label="Type" value={m.type} onChange={(e) => retype(e.target.value as ModType)}>
          {groups.map((g) => <optgroup key={g} label={g}>{TYPES.filter((t) => t[2] === g).map(([t, name]) => <option key={t} value={t}>{name}</option>)}</optgroup>)}</select>
        {val === 'text' ? <div className="brew-mod-wide"><input aria-label="Value" value={m.value} placeholder={m.type === 'note' ? 'Once per turn, add {prof} to one damage roll' : 'to avoid or end the [c]Frightened[/c] condition'} onChange={(e) => set(i, { ...m, value: e.target.value })} /></div> : <>
        <div>{sub === 'name' ? <input aria-label="Called" value={m.sub} placeholder="Name, e.g. the feat's" onChange={(e) => set(i, { ...m, sub: e.target.value })} />
          : sub !== 'none' ? <Pick label="Applies to" value={m.sub} groups={subs(sub, reg)} onChange={(v) => set(i, { ...m, sub: v })} />
          : isChoice(m.type) ? <ChoiceCount m={m} set={(x) => set(i, x)} /> : null}</div>
        <div>{val === 'formula' || val === 'dice' ? <input aria-label="Value" value={m.value} title={val === 'dice' ? 'Dice or a number: 1d4, -2, prof' : 'A number, or a formula: prof, level, 2 * level, max(1, wis)'} onChange={(e) => set(i, { ...m, value: e.target.value })} />
          : val === 'amount' ? <label className="brew-inline">+<input type="number" aria-label="Each adds" min={1} max={4} value={m.value || '1'} onChange={(e) => set(i, { ...m, value: String(Math.max(1, +e.target.value || 1)) })} /> each</label>
          : null}
          {m.type === 'uses' && <select aria-label="Back on" value={m.reset ?? 'long rest'} onChange={(e) => set(i, { ...m, reset: e.target.value })}><option value="long rest">Long Rest</option><option value="short rest">Short or Long Rest</option></select>}</div>
        </>}
        <div>{!isChoice(m.type) && m.type !== 'raw' && <input aria-label="Only while" value={m.when ?? ''} placeholder="Always" title="A formula, e.g. !armored or level >= 5" onChange={(e) => set(i, { ...m, when: e.target.value || undefined })} />}</div>
        <div className="brew-mod-acts">
          <button type="button" className="linkish" disabled={i === 0} aria-label="Move up" title="Move up" onClick={() => onChange(mods.map((x, j) => (j === i - 1 ? m : j === i ? mods[i - 1] : x)))}>↑</button>
          <button type="button" className="linkish danger" aria-label="Remove" title="Remove" onClick={() => onChange(mods.filter((_, j) => j !== i))}>✕</button></div>
        {isChoice(m.type) && <ChoiceFrom m={m} set={(x) => set(i, x)} reg={reg} />}
        {m.type === 'raw' && <RawRow m={m} set={(x) => set(i, x)} />}
      </div>
    })}
    <select className="brew-mod-add" aria-label="Add a modifier" value="" onChange={(e) => e.target.value && onChange([...mods, fresh(e.target.value as ModType, reg)])}>
      <option value="">+ Add a modifier…</option>
      {groups.map((g) => <optgroup key={g} label={g}>{TYPES.filter((t) => t[2] === g).map(([t, name]) => <option key={t} value={t}>{name}</option>)}</optgroup>)}</select>
  </div>
}

function ChoiceCount({ m, set }: { m: Mod; set: (m: Mod) => void }) {
  return <label className="brew-inline">Choose <input type="number" aria-label="How many" min={1} max={20} value={m.count ?? 1} onChange={(e) => set({ ...m, count: Math.max(1, +e.target.value || 1) })} /></label>
}

function ChoiceFrom({ m, set, reg }: { m: Mod; set: (m: Mod) => void; reg: Registry }) {
  const from = m.from ?? []
  const opts: Opt[] = m.type === 'chooseScore' ? reg.rules.abilities.map((a) => [a.id, a.name])
    : m.type === 'chooseSkill' ? reg.rules.skills.map((s) => [s.id, s.name])
    : m.type === 'chooseLanguage' ? (reg.rules.languages ?? []).map((l): Opt => [l.id ?? slug(l.name), l.name])
    : [...new Set(['origin', 'general', 'fighting_style', 'epic_boon', 'racial', ...Object.values(reg.feats).map((f) => f.category ?? '').filter(Boolean)])].map((c) => [c, up(c)])
  return <div className="brew-mod-more">
    <small className="muted">{m.type === 'chooseFeat' ? 'Of the categories' : 'Out of'} {from.length ? 'these' : `any (pick some to limit it)`}:</small>
    <Chips label="Out of" value={from} options={opts} onChange={(v) => set({ ...m, from: v })} />
    <div className="brew-row">
      {m.type === 'chooseSkill' && <label className="brew-check"><input type="checkbox" checked={m.grant === 'expertise'} onChange={(e) => set({ ...m, grant: e.target.checked ? 'expertise' : 'proficiency' })} /> Expertise instead of proficiency</label>}
      {m.type === 'chooseScore' && <label className="brew-check"><input type="checkbox" checked={!!m.twice} onChange={(e) => set({ ...m, twice: e.target.checked || undefined })} /> The same score can be picked twice</label>}
      {m.type === 'chooseFeat' && <label className="brew-check"><input type="checkbox" checked={!!m.skipsDm} onChange={(e) => set({ ...m, skipsDm: e.target.checked || undefined })} /> Doesn't need the DM's permission</label>}
      <Field label="Called"><input value={m.cname ?? ''} placeholder={modName(m.type)} onChange={(e) => set({ ...m, cname: e.target.value || undefined })} /></Field>
    </div>
  </div>
}

function RawRow({ m, set }: { m: Mod; set: (m: Mod) => void }) {
  let err = ''
  try { const v = parse(m.value); if (!v || typeof v !== 'object' || Array.isArray(v)) err = 'Write one effect or choice: keys and values' } catch (e) { err = (e as Error).message.split('\n')[0] }
  return <div className="brew-mod-more">
    <div className="brew-seg" role="radiogroup" aria-label="It's">{(['effect', 'choice'] as const).map((a) => <button type="button" key={a} role="radio" aria-checked={(m.as ?? 'effect') === a} className={(m.as ?? 'effect') === a ? 'on' : ''} onClick={() => set({ ...m, as: a })}>{a === 'effect' ? 'An effect' : 'A choice'}</button>)}</div>
    <textarea className="brew-yaml" rows={Math.min(10, m.value.split('\n').length + 1)} spellCheck={false} value={m.value} aria-label="YAML" onChange={(e) => set({ ...m, value: e.target.value })} />
    {err && <small className="brew-err">{err}</small>}
  </div>
}

/** Options: choices between named options, each giving its own modifiers. */
export function Options({ groups, onChange, reg, depth = 0 }: { groups: OptionGroup[]; onChange: (g: OptionGroup[]) => void; reg: Registry; depth?: number }) {
  const set = (i: number, g: OptionGroup) => onChange(groups.map((x, j) => (j === i ? g : x)))
  return <div className="brew-groups">
    {groups.map((g, i) => {
      const setOpt = (k: number, o: OptionForm) => set(i, { ...g, options: g.options.map((x, j) => (j === k ? o : x)) })
      return <article key={i} className="brew-group-card">
        <header className="brew-row">
          <Field label="The choice is called" wide><input value={g.name} placeholder="e.g. Elemental Focus" onChange={(e) => set(i, { ...g, name: e.target.value })} /></Field>
          <Field label="Pick"><input type="number" min={1} max={Math.max(1, g.options.length)} value={g.count} onChange={(e) => set(i, { ...g, count: Math.max(1, +e.target.value || 1) })} /></Field>
          <button type="button" className="linkish danger" aria-label="Remove this choice" title="Remove this choice" onClick={() => onChange(groups.filter((_, j) => j !== i))}>✕</button>
        </header>
        {g.options.map((o, k) => <div key={k} className="brew-option">
          <div className="brew-row"><Field label={`Option ${k + 1}`} wide><input value={o.name} placeholder="Name" onChange={(e) => setOpt(k, { ...o, name: e.target.value })} /></Field>
            <button type="button" className="linkish danger" aria-label="Remove this option" title="Remove this option" onClick={() => set(i, { ...g, options: g.options.filter((_, j) => j !== k) })}>✕</button></div>
          <TextBox label="What it says" value={o.description} rows={2} onChange={(description) => setOpt(k, { ...o, description })} />
          <small className="muted">If it's picked:</small>
          <ModTable mods={o.mods} onChange={(mods) => setOpt(k, { ...o, mods })} reg={reg} />
          {(depth < 1 || o.groups.length > 0) && <Options groups={o.groups} onChange={(gs) => setOpt(k, { ...o, groups: gs })} reg={reg} depth={depth + 1} />}
        </div>)}
        <button type="button" onClick={() => set(i, { ...g, options: [...g.options, { name: '', description: '', mods: [], groups: [], rest: {} }] })}>+ Another option</button>
      </article>
    })}
    <button type="button" onClick={() => onChange([...groups, emptyGroup()])}>{depth ? '+ A choice inside this option' : '+ Add options (the player picks between them)'}</button>
  </div>
}
