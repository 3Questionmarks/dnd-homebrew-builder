// The visual form for a spell: what it is, how it's cast, who it's for, what it rolls, what it gives, how it grows with level,
// what it does while it lasts and on later turns.
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import { stringify } from 'yaml'
import { durationOf, emptySpell, spellFile, spellForm, spellOf, UNITS, withDurationOf, type Choice, type DamageRow, type DurKind, type LaterRow, type SpellForm } from '../../engine/brew/spell'
import { allNeeds, autoNeeds, chosenNeeds } from '../../engine/brew/needs'
import { costCp } from '../../engine/coins'
import { DAMAGE_TYPES } from '../../engine/dice'
import { homebrewEntries, isHomebrew } from '../../engine/homebrew'
import { buildRegistry, slug, type LocalFile } from '../../engine/loader'
import { SPELL_TAGS } from '../../engine/spellFilter'
import { levelName, LEVELS } from '../../engine/spells'
import type { Registry, SpellAfflict, SpellCost, SpellDef, SpellStep, SpellTarget } from '../../engine/types'
import { download } from '../../state'
import { ColorInput } from '../ColorInput'
import { IconPicker } from '../Icon'
import { replacesCore } from '../homebrewKinds'
import { RichCtx } from '../RichText'
import { SpellInfo } from '../RulesPage'
import { SpellMark } from '../spells/SpellMark'
import { capital, SCHOOL_NAMES } from '../spells/show'
import { AddMenu, type MenuItem } from './AddMenu'
import { ModTable } from './Mods'
import { NeedsField } from './Needs'
import { Chips, Field, Section, Segments, TextBox, VersionField } from './parts'

const SHAPES = ['Cone', 'Cube', 'Cylinder', 'Emanation', 'Line', 'Sphere']
const TARGETS: [SpellTarget['kind'], string][] = [['self', 'Self'], ['any', 'Any target'], ['creature', 'A creature'], ['ally', 'An ally'], ['enemy', 'An enemy'], ['object', 'An object'], ['point', 'A point'], ['other', 'Other']]
/** what the form shows, so the rest can be listed as kept */
const SHOWN = ['name', 'id', 'level', 'school', 'classes', 'tags', 'icon', 'tint', 'time', 'trigger', 'ritual', 'concentration', 'range', 'area', 'components', 'material', 'costs', 'duration', 'rounds', 'untilTurn',
  'attack', 'save', 'saved', 'types', 'heal', 'temp', 'addMod', 'cantrip', 'times', 'timesUp', 'timesName', 'targets', 'targetsUp', 'target', 'afflicts', 'on', 'description', 'book', 'page', 'version', 'link', 'aliases', 'source']

/** A switch that looks like a tile, as the book's components do */
const Toggle = ({ on, label, onChange, children }: { on: boolean; label: string; onChange: (v: boolean) => void; children?: ReactNode }) =>
  <button type="button" className={`brew-toggle ${on ? 'on' : ''}`} aria-pressed={on} aria-label={label} title={label} onClick={() => onChange(!on)}>{children ?? label}</button>

function DamageRows({ label, rows, onChange, placeholder, typed = true }: { label: string; rows: DamageRow[]; onChange: (r: DamageRow[]) => void; placeholder: string; typed?: boolean }) {
  const set = (i: number, p: Partial<DamageRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)))
  return <div className="brew-dmg">
    {rows.map((r, i) => <div key={i} className="brew-row">
      {i > 0 && <span className="muted">and</span>}
      <input aria-label={`${label} dice`} value={r.dice} placeholder={placeholder} onChange={(e) => set(i, { dice: e.target.value })} />
      {typed && <select aria-label={`${label} type`} value={r.type} onChange={(e) => set(i, { type: e.target.value })}><option value="">No type</option>{DAMAGE_TYPES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}</select>}
      <button type="button" className="linkish danger" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} title="Remove" onClick={() => onChange(rows.filter((_, j) => j !== i))}>✕</button>
    </div>)}
    {(typed || !rows.length) && <button type="button" onClick={() => onChange([...rows, { dice: '', type: rows[rows.length - 1]?.type ?? '' }])}>+ {rows.length ? `Another damage type` : label}</button>}
  </div>
}

/** Classes whose list it's on: found by typing, the app's and homebrew ones, or a list of your own */
function ClassPicker({ value, reg, onChange }: { value: string[]; reg: Registry; onChange: (v: string[]) => void }) {
  const [own, setOwn] = useState('')
  const name = (id: string) => reg.classes[id]?.name ?? capital(id.replace(/_/g, ' '))
  const items: MenuItem[] = Object.values(reg.classes).filter((c) => !value.includes(c.id)).sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({ id: c.id, name: c.name, group: isHomebrew(c, reg) ? 'Homebrew classes' : 'Classes' }))
  return <div className="brew-row brew-classes">
    {value.map((c) => <span key={c} className="chip on">{name(c)}<button type="button" className="linkish" aria-label={`Take ${name(c)} off`} onClick={() => onChange(value.filter((x) => x !== c))}>✕</button></span>)}
    <AddMenu label="+ Class" items={items} onPick={(id) => onChange([...value, id])} footer={<label className="brew-row">A list of your own
      <input value={own} placeholder="e.g. witch (Enter)" onChange={(e) => setOwn(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.stopPropagation(); if (e.key === 'Enter' && slug(own)) { e.preventDefault(); onChange([...new Set([...value, slug(own)])]); setOwn('') } }} /></label>} />
  </div>
}

/** Material components the sheet looks for: an item or a thing in words, its price, and whether it's used up */
function Costs({ value, reg, onChange }: { value: SpellCost[]; reg: Registry; onChange: (v: SpellCost[]) => void }) {
  const items: MenuItem[] = useMemo(() => Object.values(reg.items).filter((i) => !i.switchedOff && !i.card && !i.deck).sort((a, b) => a.name.localeCompare(b.name))
    .map((i) => ({ id: i.id, name: i.name, group: i.tags?.includes('gem') ? 'Gems' : i.type ? capital(i.type.replace(/_/g, ' ')) : 'Other', hint: i.cost })), [reg])
  const set = (k: number, p: Partial<SpellCost>) => onChange(value.map((x, j) => (j === k ? { ...x, ...p } : x)))
  return <div className="brew-costs">
    {value.map((x, k) => <div key={k} className="brew-row">
      {x.item ? <span className="chip on">{reg.items[x.item]?.name ?? x.item}<button type="button" className="linkish" aria-label="Any such thing instead" onClick={() => set(k, { item: undefined })}>✕</button></span>
        : <input aria-label="What it is" value={x.what ?? ''} placeholder="a diamond" onChange={(e) => set(k, { what: e.target.value || undefined })} />}
      {!x.item && <AddMenu label="Pick an item" items={items} onPick={(id) => set(k, { item: id, what: reg.items[id]?.name, gp: x.gp ?? (Math.round((costCp(reg.items[id]?.cost) ?? 0) / 100) || undefined) })} />}
      <Toggle on={(x.gp ?? 0) > 0} label="Has a price" onChange={(v) => set(k, { gp: v ? x.gp || 50 : undefined })}>Costs</Toggle>
      {(x.gp ?? 0) > 0 && <><input type="number" min={1} aria-label="Worth at least, in GP" value={x.gp} onChange={(e) => set(k, { gp: Math.max(1, Math.floor(+e.target.value || 1)) })} /><span className="muted">GP+</span></>}
      <Toggle on={!!x.used} label="The spell consumes it" onChange={(v) => set(k, { used: v || undefined })}>Consumed</Toggle>
      <button type="button" className="linkish danger" aria-label="Remove this component" title="Remove" onClick={() => onChange(value.filter((_, j) => j !== k))}>✕</button>
    </div>)}
    <button type="button" onClick={() => onChange([...value, {}])}>+ A component to look for</button>
  </div>
}

/** How long: instantaneous, a time, until your next turn ends, until dispelled… or in your own words */
function DurationField({ doc, onChange, label = 'Duration' }: { doc: Record<string, unknown>; onChange: (doc: Record<string, unknown>) => void; label?: string }) {
  const d = durationOf(doc)
  const set = (kind: DurKind, n = d.n, unit = d.unit, own?: string) => onChange(withDurationOf(doc, kind, n, unit, own))
  return <div className="brew-row">
    <select aria-label={label} value={d.kind} onChange={(e) => set(e.target.value as DurKind)}>
      <option value="instant">Instantaneous</option><option value="time">A time</option><option value="turn">Until the end of your next turn</option>
      <option value="dispelled">Until dispelled</option><option value="triggered">Until dispelled or triggered</option><option value="special">Special</option><option value="own">In your own words</option></select>
    {d.kind === 'time' && <><input type="number" min={1} aria-label={`${label}: how many`} value={d.n} onChange={(e) => set('time', Math.max(1, Math.floor(+e.target.value || 1)))} />
      <select aria-label={`${label}: of what`} value={d.unit} onChange={(e) => set('time', d.n, e.target.value as typeof UNITS[number])}>{UNITS.map((u) => <option key={u} value={u}>{capital(u)}{d.n === 1 ? '' : 's'}</option>)}</select></>}
    {d.kind === 'own' && <input aria-label={`${label}, your own`} value={String(doc.duration ?? '')} placeholder="Until you rest" onChange={(e) => set('own', 1, 'minute', e.target.value)} />}
  </div>
}

/** Conditions and effects it gives those it's cast on, and when and for how long */
function Afflicts({ value, def, reg, onChange }: { value: SpellAfflict[]; def: Record<string, unknown>; reg: Registry; onChange: (v: SpellAfflict[]) => void }) {
  const conditions = Object.values(reg.glossary).filter((g) => g.category === 'condition' && !g.switchedOff).sort((a, b) => a.name.localeCompare(b.name))
  const effects = (reg.rules.effects ?? []).filter((e) => !e.auto).sort((a, b) => a.name.localeCompare(b.name))
  const set = (k: number, p: Partial<SpellAfflict>) => onChange(value.map((x, j) => (j === k ? Object.fromEntries(Object.entries({ ...x, ...p }).filter(([, v]) => v !== undefined && !(Array.isArray(v) && !v.length))) as SpellAfflict : x)))
  const lasts = (a: SpellAfflict) => (a.untilTurn ? 'turn' : a.rounds ? 'rounds' : 'spell')
  return <div className="brew-afflicts">
    {value.map((a, k) => <div key={k} className="brew-group">
      <div className="brew-row"><strong>Gives</strong>
        <button type="button" className="linkish danger" aria-label="Remove this" title="Remove" onClick={() => onChange(value.filter((_, j) => j !== k))}>✕</button></div>
      <Chips label="Conditions" value={a.conditions ?? []} options={conditions.map((c) => [c.id.replace(/^condition:/, ''), c.name])} onChange={(conditions) => set(k, { conditions })} />
      <div className="brew-row">
        <Field label="Or an effect"><select value={a.effect ?? ''} onChange={(e) => set(k, { effect: e.target.value || undefined })}><option value="">None</option>{effects.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></Field>
        <Field label="When"><select value={a.when ?? (def.save ? 'fail' : def.attack ? 'hit' : 'always')} onChange={(e) => set(k, { when: e.target.value as SpellAfflict['when'] })}>
          <option value="fail">On a failed save</option><option value="hit">On a hit</option><option value="always">Always</option></select></Field>
        {(a.when ?? (def.save ? 'fail' : '')) === 'fail' && <Field label="Save"><select value={a.save ?? ''} onChange={(e) => set(k, { save: e.target.value || undefined })}>
          <option value="">{def.save ? `The spell's (${reg.rules.abilities.find((x) => x.id === def.save)?.name ?? def.save})` : 'Pick one'}</option>{reg.rules.abilities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
      </div>
      <div className="brew-row">
        <Field label="Lasts"><select value={lasts(a)} onChange={(e) => set(k, { untilTurn: e.target.value === 'turn' || undefined, rounds: e.target.value === 'rounds' ? a.rounds ?? 10 : undefined })}>
          <option value="spell">As long as the spell</option><option value="rounds">Rounds</option><option value="turn">Until the end of your next turn</option></select></Field>
        {lasts(a) === 'rounds' && <Field label="Rounds"><input type="number" min={1} value={a.rounds} onChange={(e) => set(k, { rounds: Math.max(1, Math.floor(+e.target.value || 1)) })} /></Field>}
        <Field label="Repeat the save"><select value={a.repeat ?? ''} onChange={(e) => set(k, { repeat: (e.target.value || undefined) as SpellAfflict['repeat'] })}>
          <option value="">No</option><option value="end">At the end of each of its turns</option><option value="start">At the start of each of its turns</option></select></Field>
        <Toggle on={a.concentration ?? (lasts(a) === 'spell' && !!def.concentration)} label="Ends when your Concentration does" onChange={(v) => set(k, { concentration: v })}>Concentration</Toggle>
      </div>
    </div>)}
    <button type="button" onClick={() => onChange([...value, { conditions: [] }])}>+ A condition or effect it gives</button>
  </div>
}

/** What's different from a spell slot level or a character level on */
function Steps({ value, level, reg, base, onChange }: { value: SpellStep[]; level: number; reg: Registry; base?: SpellAfflict; onChange: (v: SpellStep[]) => void }) {
  const conditions = Object.values(reg.glossary).filter((g) => g.category === 'condition' && !g.switchedOff).sort((a, b) => a.name.localeCompare(b.name))
  const set = (k: number, p: Partial<SpellStep>) => onChange(value.map((x, j) => (j === k ? Object.fromEntries(Object.entries({ ...x, ...p }).filter(([, v]) => v !== undefined)) as SpellStep : x)))
  const CHANGES: [keyof SpellStep, string, Partial<SpellStep>][] = [['damage', 'Damage', { damage: '' }], ['types', 'Damage types to choose', { types: [] }], ['heal', 'Healing', { heal: '' }], ['temp', 'Temporary Hit Points', { temp: '' }],
    ['targets', 'Targets', { targets: 2 }], ['times', 'Rolls (rays, beams…)', { times: 2 }], ['rounds', 'Duration', { rounds: 10, duration: '1 minute' }], ['afflicts', 'Conditions it gives', { afflicts: [{ ...base, conditions: [] }] }], ['concentration', 'No Concentration', { concentration: false }]]
  const rows = (s?: string) => (s ?? '').split('+').map((p) => p.trim()).filter(Boolean)
  return <div className="brew-steps">
    {value.map((s, k) => <div key={k} className="brew-group">
      <div className="brew-row"><strong>From</strong>
        <select aria-label="Slot or character level" value={s.level !== undefined ? 'level' : 'slot'} onChange={(e) => set(k, e.target.value === 'level' ? { level: s.slot ?? 5, slot: undefined } : { slot: s.level ?? level + 1, level: undefined })}>
          <option value="slot">spell slot level</option><option value="level">character level</option></select>
        <input type="number" min={s.level !== undefined ? 1 : level + 1} max={s.level !== undefined ? 20 : 9} aria-label="Level" value={s.level ?? s.slot ?? ''} onChange={(e) => set(k, s.level !== undefined ? { level: +e.target.value || 1 } : { slot: +e.target.value || level + 1 })} />
        <span>on, it's</span>
        <button type="button" className="linkish danger" aria-label="Remove this step" title="Remove" onClick={() => onChange(value.filter((_, j) => j !== k))}>✕</button></div>
      {s.damage !== undefined && <Field label="Damage" wide><div className="brew-row"><input value={s.damage} placeholder="3d8 fire + 1d8 cold" onChange={(e) => set(k, { damage: e.target.value })} />
        <small className="muted">{rows(s.damage).length > 1 ? 'all of these' : ''}</small></div></Field>}
      {s.types !== undefined && <Field label="Damage types to choose" wide group><Chips label="Damage types to choose" value={s.types} options={DAMAGE_TYPES.map((t) => [t, capital(t)])} onChange={(types) => set(k, { types })} /></Field>}
      {s.heal !== undefined && <Field label="Healing"><input value={s.heal} placeholder="3d8" onChange={(e) => set(k, { heal: e.target.value })} /></Field>}
      {s.temp !== undefined && <Field label="Temporary Hit Points"><input value={s.temp} placeholder="2d4 + 4" onChange={(e) => set(k, { temp: e.target.value })} /></Field>}
      {s.targets !== undefined && <Field label="Targets"><input type="number" min={1} value={s.targets} onChange={(e) => set(k, { targets: Math.max(1, +e.target.value || 1) })} /></Field>}
      {s.times !== undefined && <Field label="Rolls"><input type="number" min={1} value={s.times} onChange={(e) => set(k, { times: Math.max(1, +e.target.value || 1) })} /></Field>}
      {s.rounds !== undefined && <Field label="Duration" wide><DurationField label="Duration then" doc={{ duration: s.duration ?? `${s.rounds} rounds` }} onChange={(d) => set(k, { duration: String(d.duration), rounds: typeof d.rounds === 'number' ? d.rounds : -1 })} /></Field>}
      {s.afflicts !== undefined && <Field label="Conditions it gives then" wide group><Chips label="Conditions it gives then" value={s.afflicts[0]?.conditions ?? []} options={conditions.map((c) => [c.id.replace(/^condition:/, ''), c.name])} onChange={(cs) => set(k, { afflicts: [{ ...(s.afflicts?.[0] ?? base), conditions: cs }] })} /></Field>}
      {s.concentration === false && <small className="muted">It no longer needs Concentration.</small>}
      <div className="brew-row">{CHANGES.filter(([key]) => s[key] === undefined).map(([key, name, start]) => <button key={key} type="button" className="small" onClick={() => set(k, start)}>+ {name}</button>)}</div>
    </div>)}
    <button type="button" onClick={() => onChange([...value, level === 0 ? { level: 5 } : { slot: level + 1 }])}>+ A level it changes at</button>
  </div>
}

export function SpellEditor({ reg, start, others, fileName, onSave, onCancel }: {
  reg: Registry
  start?: Record<string, unknown>
  others: LocalFile[]
  fileName?: string
  onSave: (name: string, text: string) => void
  onCancel: () => void
}) {
  const entries = useMemo(() => homebrewEntries(others), [others])
  const [f, setF] = useState<SpellForm>(() => (start ? { ...spellForm(start), ...chosenNeeds(start, reg, entries) } : emptySpell()))
  const up = (p: Partial<SpellForm>) => setF((x) => ({ ...x, ...p }))
  const d = f.doc, set = (p: Record<string, unknown>) => setF((x) => ({ ...x, doc: { ...x.doc, ...p } }))
  const str = (k: string) => (typeof d[k] === 'string' ? d[k] as string : d[k] === undefined ? '' : String(d[k]))
  const arr = (k: string) => (Array.isArray(d[k]) ? (d[k] as unknown[]).map(String) : [])
  const name = str('name'), id = String(d.id || slug(name)), self = `spell:${id}`, file = fileName ?? `spell-${id || 'new'}.yaml`
  const level = Number(d.level ?? 0)
  const auto = useMemo(() => autoNeeds(spellOf(f), reg, entries, self), [f, reg, entries, self])
  const spell = useMemo(() => spellOf({ ...f, ...allNeeds(auto, f.needs, f.needsBooks) }), [f, auto])
  const text = spellFile(spell), shown = useDeferredValue(text)
  const view = useMemo(() => {
    const r = buildRegistry([...others.filter((o) => o.name !== file), { name: file, text: shown }])
    return { r, def: Object.hasOwn(r.spells, id) ? r.spells[id] : undefined, errors: r.errors.filter((e) => e.file.endsWith(file)) }
  }, [shown, others, file, id])
  const core = !!name.trim() && replacesCore({ kind: 'spell', key: self })
  const kept = Object.keys(d).filter((k) => !SHOWN.includes(k) && d[k] !== undefined)
  const canChoose = !f.choices ? !d.picks : true
  // the area: a size and a shape
  const area = str('area').match(/^(\d+)-foot (\w+)$/), size = area?.[1] ?? '', shape = area?.[2] ?? (str('area') ? '*' : '')
  const setArea = (s: string, sh: string) => set({ area: sh && sh !== '*' ? `${s || 5}-foot ${sh}` : undefined })
  const comps = str('components'), comp = (k: string, on: boolean) => set({ components: ['V', 'S', 'M'].filter((x) => (x === k ? on : comps.includes(x))).join('') || undefined, ...(k === 'M' && !on ? { material: undefined, costs: undefined } : {}) })
  const time = str('time') || 'action', timeKind = ['action', 'bonus', 'reaction'].includes(time) ? time : 'other', longer = time.match(/^(\d+) (minute|hour)s?$/)
  // the range: a kind, and how far
  const range = str('range'), far = range.match(/^(\d+) (feet|foot|miles?)$/i), rangeKind = far ? 'ranged' : ['Self', 'Touch', 'Sight', 'Unlimited', 'Special'].find((x) => x.toLowerCase() === range.toLowerCase()) ?? (range ? 'other' : '')
  const target = d.target as SpellTarget | undefined, setTarget = (p: Partial<SpellTarget> | undefined) => set({ target: p && { ...(target ?? { kind: 'creature' }), ...p } })
  const rolls = d.attack ? `attack-${d.attack}` : d.save ? 'save' : ''
  const mode = f.choices ? 'choose' : arr('types').length ? 'type' : 'all'
  const setMode = (m: string) => {
    if (m === 'choose') up({ choices: [{ name: 'First choice', damage: f.damage, heal: str('heal'), temp: str('temp') }, { name: 'Second choice', damage: [], heal: '', temp: '' }], damage: [], doc: { ...d, heal: undefined, temp: undefined, types: undefined } })
    else if (f.choices) up({ choices: undefined, damage: f.choices[0]?.damage ?? [], doc: { ...d, heal: f.choices[0]?.heal || undefined, temp: f.choices[0]?.temp || undefined, types: m === 'type' ? ['fire', 'cold'] : undefined } })
    else set({ types: m === 'type' ? (arr('types').length ? arr('types') : ['fire', 'cold']) : undefined })
  }
  const setChoice = (i: number, p: Partial<Choice>) => up({ choices: f.choices!.map((c, j) => (j === i ? { ...c, ...p } : c)) })
  const setLater = (i: number, p: Partial<LaterRow>) => up({ later: f.later.map((l, j) => (j === i ? { ...l, ...p } : l)) })
  const hurts = f.damage.some((r) => r.dice.trim()) || !!f.choices?.some((c) => c.damage.some((r) => r.dice.trim()))
  const grows = f.steps.length ? 'chosen' : f.upcast.length || d.timesUp || d.targetsUp ? 'every' : ''
  const [growView, setGrow] = useState<string>(grows || (level ? 'every' : 'chosen'))
  return <div className="brew-edit">
    <div className="brew-form">
      <Section title="Basics">
        <Field label="Name" wide><input className="brew-name" value={name} autoFocus={!start} placeholder="New Spell" onChange={(e) => set({ name: e.target.value })} /></Field>
        {core && <small className="brew-warn">The app has a spell called {name.trim()}: this one takes its place.</small>}
        <Field label="Type" wide><div className="brew-row">
          <Segments label="Type" value={f.swap} options={[['', 'New'], ['replaces', 'Replacement'], ['alongside', 'Choice']]} onChange={(swap) => up({ swap: swap as SpellForm['swap'] })} />
          {f.swap && <select aria-label="Which spell" value={f.of} onChange={(e) => up({ of: e.target.value })}><option value="">Which spell?</option>
            {Object.values(reg.spells).filter((x) => x.id !== id).sort((a, b) => a.name.localeCompare(b.name)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</div></Field>
        <div className="brew-row">
          <Field label="Level"><select value={level} onChange={(e) => set({ level: +e.target.value })}><option value={0}>Cantrip</option>{LEVELS.map((l) => <option key={l} value={l}>{levelName(l)}</option>)}</select></Field>
          <Field label="School"><select value={str('school')} onChange={(e) => set({ school: e.target.value || undefined })}><option value="">None</option>{SCHOOL_NAMES.map((s) => <option key={s} value={s}>{capital(s)}</option>)}</select></Field>
          <Field label="Colour"><ColorInput value={str('tint') || '#9a8f80'} onChange={(tint) => set({ tint })} aria-label="Colour" /></Field>
          {!!d.tint && <button type="button" className="linkish small" onClick={() => set({ tint: undefined })}>Its school's colour</button>}
        </div>
        <details className="brew-icon-pick"><summary>Icon {view.def ? <SpellMark def={{ ...view.def, rune: false } as SpellDef} /> : null}{!d.icon && <small className="muted">its damage type's or school's</small>}</summary>
          <IconPicker label="Icon" value={str('icon') || undefined} onChange={(icon) => set({ icon })} /></details>
        <Field label="On the spell lists of" wide group><ClassPicker value={arr('classes')} reg={reg} onChange={(classes) => set({ classes })} /></Field>
        <Field label="Tags" wide group><Chips label="Tags" value={arr('tags')} options={SPELL_TAGS.map((t) => [t, capital(t)])} onChange={(tags) => set({ tags })} /></Field>
      </Section>

      <Section title="Casting">
        <Field label="Casting time" wide><div className="brew-row">
          <Segments label="Casting time" value={timeKind} options={[['action', 'Action'], ['bonus', 'Bonus Action'], ['reaction', 'Reaction'], ['other', 'Longer']]} onChange={(t) => set({ time: t === 'other' ? '1 minute' : t, ...(t !== 'reaction' ? { trigger: undefined } : {}) })} />
          {timeKind === 'other' && (longer || !time.trim() ? <>
            <input type="number" min={1} aria-label="Casting time: how many" value={longer?.[1] ?? 1} onChange={(e) => set({ time: `${Math.max(1, Math.floor(+e.target.value || 1))} ${longer?.[2] ?? 'minute'}${+e.target.value > 1 ? 's' : ''}` })} />
            <select aria-label="Casting time: of what" value={longer?.[2] ?? 'minute'} onChange={(e) => set({ time: `${longer?.[1] ?? 1} ${e.target.value}${+(longer?.[1] ?? 1) > 1 ? 's' : ''}` })}><option value="minute">Minutes</option><option value="hour">Hours</option></select></>
            : <input aria-label="How long" value={time} onChange={(e) => set({ time: e.target.value })} />)}</div></Field>
        {timeKind === 'reaction' && <Field label="Taken when" wide><input value={str('trigger')} placeholder="you take damage" onChange={(e) => set({ trigger: e.target.value || undefined })} /></Field>}
        <div className="brew-row brew-tiles-row">
          <Toggle on={!!d.ritual} label="Ritual" onChange={(v) => set({ ritual: v || undefined })} />
          <Toggle on={!!d.concentration} label="Concentration" onChange={(v) => set({ concentration: v || undefined })} />
        </div>
        <div className="brew-row">
          <Field label="Range" group><div className="brew-row">
            <select aria-label="Range" value={rangeKind} onChange={(e) => set({ range: e.target.value === 'ranged' ? '60 feet' : e.target.value === 'other' ? range || 'Self (15-foot Cone)' : e.target.value || undefined })}>
              {!range && <option value="">None</option>}{['Self', 'Touch', 'Ranged', 'Sight', 'Unlimited', 'Special'].map((x) => <option key={x} value={x === 'Ranged' ? 'ranged' : x}>{x}</option>)}<option value="other">In your own words</option></select>
            {far && <><input type="number" min={1} aria-label="How far" value={far[1]} onChange={(e) => set({ range: `${Math.max(1, Math.floor(+e.target.value || 1))} ${/mile/i.test(far[2]) ? (+e.target.value === 1 ? 'mile' : 'miles') : 'feet'}` })} />
              <select aria-label="Feet or miles" value={/mile/i.test(far[2]) ? 'mile' : 'feet'} onChange={(e) => set({ range: `${far[1]} ${e.target.value === 'mile' ? (+far[1] === 1 ? 'mile' : 'miles') : 'feet'}` })}><option value="feet">Feet</option><option value="mile">Miles</option></select></>}
            {rangeKind === 'other' && <input aria-label="Range, your own" value={range} onChange={(e) => set({ range: e.target.value || undefined })} />}</div></Field>
          <Field label="Area" group><div className="brew-row">
            <select aria-label="Area shape" value={shape} onChange={(e) => (e.target.value === '*' ? set({ area: str('area') || 'Special' }) : setArea(size, e.target.value))}><option value="">None</option>{SHAPES.map((s) => <option key={s} value={s}>{s}</option>)}<option value="*">In your own words</option></select>
            {shape && shape !== '*' && <><input type="number" min={5} step={5} aria-label="Area size in feet" value={size} onChange={(e) => setArea(e.target.value, shape)} /><span className="muted">ft.</span></>}
            {shape === '*' && <input aria-label="Area" value={str('area')} onChange={(e) => set({ area: e.target.value || undefined })} />}</div></Field>
        </div>
        <Field label="Targets" wide group><div className="brew-row">
          <select aria-label="What it targets" value={target?.kind ?? ''} onChange={(e) => setTarget(e.target.value ? { kind: e.target.value as SpellTarget['kind'] } : undefined)}><option value="">Not said</option>{TARGETS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          {target && ['creature', 'ally', 'any', 'object', 'enemy'].includes(target.kind) && <Toggle on={!!target.self} label="It can be yourself" onChange={(v) => setTarget({ self: v || undefined })}>Or yourself</Toggle>}
          {target?.kind === 'other' && <input aria-label="What it targets, your own" value={target.text ?? ''} placeholder="a willing Beast" onChange={(e) => setTarget({ text: e.target.value || undefined })} />}
          {target && target.kind !== 'self' && <><span className="muted">up to</span><input type="number" min={1} aria-label="How many targets" value={str('targets') || 1} onChange={(e) => set({ targets: +e.target.value > 1 ? +e.target.value : undefined })} /></>}
        </div></Field>
        <Field label="Components" wide group><div className="brew-row brew-tiles-row">
          {([['V', 'Verbal'], ['S', 'Somatic'], ['M', 'Material']] as const).map(([k, n]) => <Toggle key={k} on={comps.includes(k)} label={n} onChange={(v) => comp(k, v)}><b>{k}</b></Toggle>)}
          {comps.includes('M') && <input aria-label="What the Material components are" className="brew-grow" value={str('material')} placeholder="a diamond worth 300+ GP, which the spell consumes" onChange={(e) => set({ material: e.target.value || undefined })} />}</div></Field>
        {comps.includes('M') && <Field label="For the sheet to look for" wide group><Costs value={(d.costs as SpellCost[] | undefined) ?? []} reg={reg} onChange={(costs) => set({ costs: costs.length ? costs : undefined })} /></Field>}
        <Field label="Duration" wide group><DurationField doc={d} onChange={(doc) => up({ doc })} /></Field>
      </Section>

      <Section title="What it rolls">
        <Field label="Roll" wide><div className="brew-row">
          <Segments label="Roll" value={rolls} options={[['', 'Nothing'], ['attack-ranged', 'Ranged attack'], ['attack-melee', 'Melee attack'], ['save', 'Saving throw']]}
            onChange={(v) => set({ attack: v.startsWith('attack') ? v.slice(7) : undefined, save: v === 'save' ? str('save') || 'dex' : undefined, saved: v === 'save' ? d.saved ?? (hurts ? 'half' : 'none') : undefined })} />
          {rolls === 'save' && <>
            <select aria-label="Saving throw ability" value={str('save')} onChange={(e) => set({ save: e.target.value })}>{reg.rules.abilities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            {hurts && <select aria-label="On a successful save" value={str('saved') || 'none'} onChange={(e) => set({ saved: e.target.value })}><option value="half">Half damage on a success</option><option value="none">No damage on a success</option></select>}</>}
        </div></Field>
        {canChoose ? <Field label="Damage and healing" wide><Segments label="Damage and healing" value={mode} options={[['all', 'All of these'], ['type', 'A damage type chosen when cast'], ['choose', 'Choose one of these']]} onChange={setMode} /></Field>
          : <small className="muted">Its choices ({arr('pickNames').join(', ') || arr('picks').join(', ')}) are kept as written in YAML.</small>}
        {mode !== 'choose' && <>
          <Field label="Damage" wide group><DamageRows label="Damage" rows={f.damage} typed={mode === 'all'} placeholder="2d8" onChange={(damage) => up({ damage })} /></Field>
          {mode === 'type' && <Field label="Types to choose from" wide group><Chips label="Damage types to choose" value={arr('types')} options={DAMAGE_TYPES.map((t) => [t, capital(t)])} onChange={(types) => set({ types })} /></Field>}
          <div className="brew-row">
            <Field label="Healing"><input value={str('heal')} placeholder="2d8" onChange={(e) => set({ heal: e.target.value || undefined })} /></Field>
            <Field label="Temporary Hit Points"><input value={str('temp')} placeholder="1d4 + 4" onChange={(e) => set({ temp: e.target.value || undefined })} /></Field>
          </div></>}
        {mode === 'choose' && <div className="brew-choices">
          {f.choices!.map((c, i) => <div key={i} className="brew-group">
            <div className="brew-row"><input aria-label="What this choice is called" className="brew-choice-name" value={c.name} onChange={(e) => setChoice(i, { name: e.target.value })} />
              {f.choices!.length > 2 && <button type="button" className="linkish danger" aria-label={`Remove ${c.name}`} title="Remove" onClick={() => up({ choices: f.choices!.filter((_, j) => j !== i) })}>✕</button>}</div>
            <DamageRows label="Damage" rows={c.damage} placeholder="2d6" onChange={(damage) => setChoice(i, { damage })} />
            <div className="brew-row">
              <Field label="Healing"><input value={c.heal} placeholder="2d8" onChange={(e) => setChoice(i, { heal: e.target.value })} /></Field>
              <Field label="Temporary Hit Points"><input value={c.temp} placeholder="1d4 + 4" onChange={(e) => setChoice(i, { temp: e.target.value })} /></Field>
            </div>
          </div>)}
          <button type="button" onClick={() => up({ choices: [...f.choices!, { name: `Choice ${f.choices!.length + 1}`, damage: [], heal: '', temp: '' }] })}>+ Another choice</button>
        </div>}
        {(hurts || !!d.heal || !!d.temp || !!f.choices) && <div className="brew-row brew-tiles-row"><Toggle on={!!d.addMod} label="Add the spellcasting ability modifier" onChange={(v) => set({ addMod: v || undefined })}>+ Spellcasting modifier</Toggle></div>}
        <div className="brew-row">
          <Field label="Rolled this many times"><input type="number" min={1} value={str('times') || 1} onChange={(e) => set({ times: +e.target.value > 1 ? +e.target.value : undefined })} /></Field>
          {Number(d.times) > 1 && <Field label="Each is a"><input value={str('timesName')} placeholder="ray" onChange={(e) => set({ timesName: e.target.value || undefined })} /></Field>}
        </div>
      </Section>

      <Section title="Conditions and effects it gives" sub="Offered to those it's cast on once it's rolled">
        <Afflicts value={(d.afflicts as SpellAfflict[] | undefined) ?? []} def={d} reg={reg} onChange={(afflicts) => set({ afflicts: afflicts.length ? afflicts : undefined })} />
      </Section>

      <Section title="At higher levels">
        {level === 0 && <div className="brew-row brew-tiles-row"><Toggle on={!!d.cantrip} label="Its damage dice grow at character levels 5, 11 and 17" onChange={(v) => set({ cantrip: v || undefined })}>Damage grows at levels 5, 11 and 17</Toggle></div>}
        <Segments label="How it grows" value={growView} options={[...(level > 0 ? [['every', 'Every spell slot level above']] as [string, string][] : []), ['chosen', level > 0 ? 'At chosen levels' : 'At chosen character levels']]} onChange={setGrow} />
        {growView === 'every' && level > 0 && <>
          <Field label="Each slot level above its own adds" wide group><DamageRows label="Damage" rows={f.upcast} placeholder="1d6" onChange={(upcast) => up({ upcast })} /></Field>
          <div className="brew-row">
            <Field label="More targets"><input type="number" min={0} value={str('targetsUp') || 0} onChange={(e) => set({ targetsUp: +e.target.value || undefined })} /></Field>
            <Field label="More rolls (rays, beams…)"><input type="number" min={0} value={str('timesUp') || 0} onChange={(e) => set({ timesUp: +e.target.value || undefined })} /></Field>
          </div></>}
        {growView === 'chosen' && <Steps value={f.steps} level={level} reg={reg} base={(d.afflicts as SpellAfflict[] | undefined)?.[0]} onChange={(steps) => up({ steps })} />}
      </Section>

      <Section title="While it lasts" sub="What it does to whoever it's on, for its duration">
        <Field label="It's on" wide><Segments label="It's on" value={str('on')} options={[['', 'Nobody'], ['self', 'Only you'], ['any', 'Whoever it targets']]} onChange={(on) => set({ on: on || undefined })} /></Field>
        {!!d.on && <ModTable mods={f.gives.mods} onChange={(mods) => up({ gives: { ...f.gives, mods } })} reg={reg} />}
      </Section>

      <Section title="On later turns" sub="What it lets you do again while it lasts, like moving it or attacking with it">
        {f.later.map((l, i) => <div key={i} className="brew-group">
          <div className="brew-row">
            <Field label="Name"><input value={l.name} placeholder="Attack again" onChange={(e) => setLater(i, { name: e.target.value })} /></Field>
            <Field label="Takes"><select value={l.takes} onChange={(e) => setLater(i, { takes: e.target.value as LaterRow['takes'] })}><option value="">Nothing</option><option value="action">An Action</option><option value="bonus">A Bonus Action</option><option value="reaction">A Reaction</option></select></Field>
            <Toggle on={l.rolls} label="Rolls the spell again" onChange={(v) => setLater(i, { rolls: v })}>Rolls it again</Toggle>
            <button type="button" className="linkish danger" aria-label={`Remove ${l.name || 'this'}`} title="Remove" onClick={() => up({ later: f.later.filter((_, j) => j !== i) })}>✕</button>
          </div>
          <Field label="Note" wide><input value={l.note} placeholder="Move it up to 30 feet" onChange={(e) => setLater(i, { note: e.target.value })} /></Field>
          {!l.rolls && Object.keys(l.rest).length > 0 && <small className="muted">Its own rolls are kept as written in YAML.</small>}
        </div>)}
        <button type="button" onClick={() => up({ later: [...f.later, { name: '', takes: 'bonus', rolls: true, note: '', rest: {} }] })}>+ Something it lets you do</button>
      </Section>

      <Section title="Description">
        <TextBox label="Description" value={str('description')} rows={7} onChange={(description) => set({ description })} />
      </Section>

      {kept.length > 0 && <Section title="Kept as written" sub="Change these in YAML">
        <small className="muted">{kept.join(', ')}</small>
      </Section>}

      <Section title="Source">
        <NeedsField auto={auto} needs={f.needs} needsBooks={f.needsBooks} entries={entries} self={self} reg={reg} onChange={(needs, needsBooks) => up({ needs, needsBooks })} />
        <div className="brew-row">
          <VersionField rest={d} onChange={(doc) => up({ doc })} />
          <Field label="Book"><select value={str('book')} onChange={(e) => set({ book: e.target.value || undefined })}><option value="">Homebrew</option>{(reg.rules.books ?? []).filter((b) => b.name !== 'Homebrew').map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}</select></Field>
          <Field label="Page"><input value={str('page')} onChange={(e) => set({ page: /^\d+$/.test(e.target.value) ? +e.target.value : e.target.value || undefined })} /></Field></div>
      </Section>
    </div>

    <aside className="brew-preview">
      <h3>Preview</h3>
      <div className="card">{view.def ? <RichCtx.Provider value={{ reg: view.r, bookText: true }}>
        <h3 className="brew-spell-head"><SpellMark def={view.def as SpellDef} /> {view.def.name}</h3>
        <SpellInfo s={view.def as SpellDef} reg={view.r} />
      </RichCtx.Provider> : <span className="muted">Give it a name</span>}</div>
      {view.errors.map((e, i) => <p key={i} className="brew-err">{e.message}</p>)}
      <details className="brew-more"><summary>As YAML</summary><pre className="brew-yaml">{text}</pre></details>
      <div className="brew-actions">
        <button className="good" disabled={!name.trim()} onClick={() => onSave(file, text)}>Save to my homebrew</button>
        <button disabled={!name.trim()} title="A file for the site's content/spells/ folder, to add it for everyone through a pull request" onClick={() => download(`${id}.yaml`, `# Made with the Homebrew editor. Goes in content/spells/, and needs no "kind".\n${stringify([spell], { lineWidth: 0 })}`, 'text/yaml')}>Download for the site</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </aside>
  </div>
}
