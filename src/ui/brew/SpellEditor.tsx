// The visual form for a spell: what it is, how it's cast, what it rolls, what it does while it lasts and on later turns.
import { useDeferredValue, useMemo, useState } from 'react'
import { stringify } from 'yaml'
import { emptySpell, spellFile, spellForm, spellOf, withDuration, type DamageRow, type LaterRow, type SpellForm } from '../../engine/brew/spell'
import { allNeeds, autoNeeds, chosenNeeds } from '../../engine/brew/needs'
import { DAMAGE_TYPES } from '../../engine/dice'
import { homebrewEntries } from '../../engine/homebrew'
import { buildRegistry, slug, type LocalFile } from '../../engine/loader'
import { SPELL_TAGS } from '../../engine/spellFilter'
import { levelName, LEVELS } from '../../engine/spells'
import type { Registry, SpellDef } from '../../engine/types'
import { download } from '../../state'
import { ColorInput } from '../ColorInput'
import { IconPicker } from '../Icon'
import { replacesCore } from '../homebrewKinds'
import { RichCtx } from '../RichText'
import { SpellInfo } from '../RulesPage'
import { SpellMark } from '../spells/SpellMark'
import { capital, classIds, className, SCHOOL_NAMES } from '../spells/show'
import { ModTable } from './Mods'
import { NeedsField } from './Needs'
import { Chips, Field, Section, Segments, TextBox, VersionField } from './parts'

const RANGES = ['Self', 'Touch', '5 feet', '10 feet', '15 feet', '30 feet', '60 feet', '90 feet', '100 feet', '120 feet', '150 feet', '300 feet', '500 feet', '1 mile', 'Sight', 'Unlimited']
const DURATIONS = ['Instantaneous', '1 round', '1 minute', '10 minutes', '1 hour', '8 hours', '24 hours', '10 days', 'Until dispelled']
const SHAPES = ['Cone', 'Cube', 'Cylinder', 'Emanation', 'Line', 'Sphere']
/** what the form shows, so the rest can be listed as kept */
const SHOWN = ['name', 'id', 'level', 'school', 'classes', 'tags', 'icon', 'tint', 'time', 'trigger', 'ritual', 'concentration', 'range', 'area', 'components', 'material', 'duration', 'rounds',
  'attack', 'save', 'saved', 'types', 'heal', 'temp', 'addMod', 'cantrip', 'times', 'timesUp', 'timesName', 'targets', 'targetsUp', 'inflicts', 'on', 'description', 'book', 'page', 'version', 'link', 'aliases', 'source']

/** A value picked from a list, or one of your own */
function ListOrOwn({ label, value, options, onChange, placeholder }: { label: string; value: string; options: string[]; onChange: (v: string) => void; placeholder?: string }) {
  const known = options.some((o) => o.toLowerCase() === value.toLowerCase())
  const [own, setOwn] = useState(!known && !!value)
  return <div className="brew-row">
    <select aria-label={label} value={own ? '*' : options.find((o) => o.toLowerCase() === value.toLowerCase()) ?? ''} onChange={(e) => { if (e.target.value === '*') setOwn(true); else { setOwn(false); onChange(e.target.value) } }}>
      {!value && <option value="">None</option>}{options.map((o) => <option key={o} value={o}>{o}</option>)}<option value="*">Other…</option></select>
    {own && <input aria-label={`${label}, your own`} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />}
  </div>
}

function DamageRows({ label, rows, onChange, placeholder }: { label: string; rows: DamageRow[]; onChange: (r: DamageRow[]) => void; placeholder: string }) {
  const set = (i: number, p: Partial<DamageRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)))
  return <div className="brew-dmg">
    {rows.map((r, i) => <div key={i} className="brew-row">
      {i > 0 && <span className="muted">and</span>}
      <input aria-label={`${label} dice`} value={r.dice} placeholder={placeholder} onChange={(e) => set(i, { dice: e.target.value })} />
      <select aria-label={`${label} type`} value={r.type} onChange={(e) => set(i, { type: e.target.value })}><option value="">No type</option>{DAMAGE_TYPES.map((t) => <option key={t} value={t}>{capital(t)}</option>)}</select>
      <button type="button" className="linkish danger" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} title="Remove" onClick={() => onChange(rows.filter((_, j) => j !== i))}>✕</button>
    </div>)}
    <button type="button" onClick={() => onChange([...rows, { dice: '', type: rows[rows.length - 1]?.type ?? '' }])}>+ {rows.length ? `More ${label.toLowerCase()}` : label}</button>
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
  const conditions = Object.values(reg.glossary).filter((g) => g.category === 'condition' && !g.switchedOff).sort((a, b) => a.name.localeCompare(b.name))
  const kept = Object.keys(d).filter((k) => !SHOWN.includes(k) && d[k] !== undefined)
  // the area: a size and a shape
  const area = str('area').match(/^(\d+)-foot (\w+)$/), size = area?.[1] ?? '', shape = area?.[2] ?? (str('area') ? '*' : '')
  const setArea = (s: string, sh: string) => set({ area: sh && sh !== '*' ? `${s || 5}-foot ${sh}` : undefined })
  const comps = str('components'), comp = (k: string, on: boolean) => set({ components: ['V', 'S', 'M'].filter((x) => (x === k ? on : comps.includes(x))).join('') || undefined, ...(k === 'M' && !on ? { material: undefined } : {}) })
  const time = str('time') || 'action', timeKind = ['action', 'bonus', 'reaction'].includes(time) ? time : 'other'
  const rolls = d.attack ? `attack-${d.attack}` : d.save ? 'save' : ''
  const setLater = (i: number, p: Partial<LaterRow>) => up({ later: f.later.map((l, j) => (j === i ? { ...l, ...p } : l)) })
  const hurts = f.damage.some((r) => r.dice.trim())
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
        <Field label="Classes" wide group><Chips label="Classes" value={arr('classes')} options={classIds(reg).map((c) => [c, className(reg, c)])} onChange={(classes) => set({ classes })} /></Field>
        <Field label="Tags" wide group><Chips label="Tags" value={arr('tags')} options={SPELL_TAGS.map((t) => [t, capital(t)])} onChange={(tags) => set({ tags })} /></Field>
      </Section>

      <Section title="Casting">
        <Field label="Casting time" wide><div className="brew-row">
          <Segments label="Casting time" value={timeKind} options={[['action', 'Action'], ['bonus', 'Bonus Action'], ['reaction', 'Reaction'], ['other', 'Longer']]} onChange={(t) => set({ time: t === 'other' ? '1 minute' : t, ...(t !== 'reaction' ? { trigger: undefined } : {}) })} />
          {timeKind === 'other' && <input aria-label="How long" value={time} placeholder="10 minutes" onChange={(e) => set({ time: e.target.value })} />}</div></Field>
        {timeKind === 'reaction' && <Field label="Taken when" wide><input value={str('trigger')} placeholder="you take damage" onChange={(e) => set({ trigger: e.target.value || undefined })} /></Field>}
        <div className="brew-row">
          <label className="brew-check"><input type="checkbox" checked={!!d.ritual} onChange={(e) => set({ ritual: e.target.checked || undefined })} /> Ritual</label>
          <label className="brew-check"><input type="checkbox" checked={!!d.concentration} onChange={(e) => set({ concentration: e.target.checked || undefined })} /> Concentration</label>
        </div>
        <div className="brew-row">
          <Field label="Range"><ListOrOwn label="Range" value={str('range')} options={RANGES} placeholder="Self (30-foot Cone)" onChange={(range) => set({ range: range || undefined })} /></Field>
          <Field label="Area" group><div className="brew-row">
            <select aria-label="Area shape" value={shape} onChange={(e) => (e.target.value === '*' ? set({ area: str('area') || 'Special' }) : setArea(size, e.target.value))}><option value="">None</option>{SHAPES.map((s) => <option key={s} value={s}>{s}</option>)}{shape === '*' && <option value="*">Other</option>}</select>
            {shape && shape !== '*' && <><input type="number" min={5} step={5} aria-label="Area size in feet" value={size} onChange={(e) => setArea(e.target.value, shape)} /><span className="muted">ft.</span></>}
            {shape === '*' && <input aria-label="Area" value={str('area')} onChange={(e) => set({ area: e.target.value || undefined })} />}</div></Field>
        </div>
        <Field label="Components" wide group><div className="brew-row">
          {([['V', 'Verbal'], ['S', 'Somatic'], ['M', 'Material']] as const).map(([k, n]) => <label key={k} className="brew-check"><input type="checkbox" checked={comps.includes(k)} onChange={(e) => comp(k, e.target.checked)} /> {n}</label>)}
          {comps.includes('M') && <input aria-label="Material" value={str('material')} placeholder="a bit of fleece" onChange={(e) => set({ material: e.target.value || undefined })} />}</div></Field>
        <Field label="Duration" wide><ListOrOwn label="Duration" value={str('duration')} options={DURATIONS} placeholder="2 hours" onChange={(v) => setF((x) => ({ ...x, doc: withDuration(x.doc, v) }))} /></Field>
      </Section>

      <Section title="What it rolls">
        <Field label="Roll" wide><div className="brew-row">
          <Segments label="Roll" value={rolls} options={[['', 'Nothing'], ['attack-ranged', 'Ranged attack'], ['attack-melee', 'Melee attack'], ['save', 'Saving throw']]}
            onChange={(v) => set({ attack: v.startsWith('attack') ? v.slice(7) : undefined, save: v === 'save' ? str('save') || 'dex' : undefined, saved: v === 'save' ? d.saved ?? (hurts ? 'half' : 'none') : undefined })} />
          {rolls === 'save' && <>
            <select aria-label="Saving throw ability" value={str('save')} onChange={(e) => set({ save: e.target.value })}>{reg.rules.abilities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
            {hurts && <select aria-label="On a successful save" value={str('saved') || 'none'} onChange={(e) => set({ saved: e.target.value })}><option value="half">Half damage on a success</option><option value="none">No damage on a success</option></select>}</>}
        </div></Field>
        <Field label="Damage" wide group><DamageRows label="Damage" rows={f.damage} placeholder="2d8" onChange={(damage) => up({ damage })} /></Field>
        {hurts && <Field label="Or a damage type chosen when it's cast" wide group><Chips label="Damage types to choose" value={arr('types')} options={DAMAGE_TYPES.map((t) => [t, capital(t)])} onChange={(types) => set({ types })} /></Field>}
        <div className="brew-row">
          <Field label="Healing"><input value={str('heal')} placeholder="2d8" onChange={(e) => set({ heal: e.target.value || undefined })} /></Field>
          <Field label="Temporary Hit Points"><input value={str('temp')} placeholder="1d4 + 4" onChange={(e) => set({ temp: e.target.value || undefined })} /></Field>
        </div>
        {(hurts || !!d.heal || !!d.temp) && <label className="brew-check"><input type="checkbox" checked={!!d.addMod} onChange={(e) => set({ addMod: e.target.checked || undefined })} /> Add the spellcasting ability modifier</label>}
        {level > 0 ? <Field label="Each slot level above its own adds" wide group><DamageRows label="Higher levels" rows={f.upcast} placeholder="1d6" onChange={(upcast) => up({ upcast })} /></Field>
          : null}
        <div className="brew-row">
          <Field label="Rolled this many times"><input type="number" min={1} value={str('times') || 1} onChange={(e) => set({ times: +e.target.value > 1 ? +e.target.value : undefined })} /></Field>
          {Number(d.times) > 1 && <Field label="Each is a"><input value={str('timesName')} placeholder="ray" onChange={(e) => set({ timesName: e.target.value || undefined })} /></Field>}
          {Number(d.times) > 1 && level > 0 && <Field label="More per level above"><input type="number" min={0} value={str('timesUp') || 0} onChange={(e) => set({ timesUp: +e.target.value || undefined })} /></Field>}
        </div>
        <div className="brew-row">
          <Field label="Targets"><input type="number" min={1} value={str('targets') || 1} onChange={(e) => set({ targets: +e.target.value > 1 ? +e.target.value : undefined })} /></Field>
          {level > 0 && <Field label="More targets per level above"><input type="number" min={0} value={str('targetsUp') || 0} onChange={(e) => set({ targetsUp: +e.target.value || undefined })} /></Field>}
        </div>
        <Field label="Conditions it can give" wide group><Chips label="Conditions it can give" value={arr('inflicts')} options={conditions.map((c) => [c.id.replace(/^condition:/, ''), c.name])} onChange={(inflicts) => set({ inflicts })} /></Field>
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
            <label className="brew-check"><input type="checkbox" checked={l.rolls} onChange={(e) => setLater(i, { rolls: e.target.checked })} /> Rolls the spell again</label>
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

