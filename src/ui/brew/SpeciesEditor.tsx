// The visual form for a species: its type, size, speeds and senses, details and names, what a background can give too, and its traits.
import { useDeferredValue, useMemo, useState } from 'react'
import { stringify } from 'yaml'
import { emptySpecies, SIZES, speciesFile, speciesForm, speciesOf, type SpeciesForm } from '../../engine/brew/species'
import { SENSE_KINDS, SENSE_NAMES, SPEED_KINDS } from '../../engine/compute'
import { allNeeds, autoNeeds, chosenNeeds } from '../../engine/brew/needs'
import { homebrewEntries } from '../../engine/homebrew'
import { buildRegistry, slug, type LocalFile } from '../../engine/loader'
import type { Registry } from '../../engine/types'
import { download } from '../../state'
import { replacesCore } from '../homebrewKinds'
import { RichCtx, RichDoc } from '../RichText'
import { NeedsField } from './Needs'
import { OriginParts } from './OriginParts'
import { Chips, Field, Section, Segments, TextBox, VersionField } from './parts'

const TYPES = ['Humanoid', 'Aberration', 'Beast', 'Celestial', 'Construct', 'Dragon', 'Elemental', 'Fey', 'Fiend', 'Giant', 'Monstrosity', 'Ooze', 'Plant', 'Undead']
const SPEED_NAMES: Record<string, string> = { climb: 'Climb', swim: 'Swim', fly: 'Fly', burrow: 'Burrow' }
const list = (s: string) => s.split(/,\s*|\n/).map((x) => x.trim()).filter(Boolean)

export function SpeciesEditor({ reg, start, others, fileName, onSave, onCancel }: {
  reg: Registry
  start?: Record<string, unknown>
  others: LocalFile[]
  fileName?: string
  onSave: (name: string, text: string) => void
  onCancel: () => void
}) {
  const entries = useMemo(() => homebrewEntries(others), [others])
  const [f, setF] = useState<SpeciesForm>(() => (start ? { ...speciesForm(start), ...chosenNeeds(start, reg, entries) } : emptySpecies()))
  const up = (p: Partial<SpeciesForm>) => setF((x) => ({ ...x, ...p }))
  const id = String(f.id || slug(f.name)), self = `species:${id}`, name = fileName ?? `species-${id || 'new'}.yaml`
  const auto = useMemo(() => autoNeeds(speciesOf(f, reg), reg, entries, self), [f, reg, entries, self])
  const sp = useMemo(() => speciesOf({ ...f, ...allNeeds(auto, f.needs, f.needsBooks) }, reg), [f, auto, reg])
  const text = speciesFile(sp), shown = useDeferredValue(text)
  const view = useMemo(() => {
    const r = buildRegistry([...others.filter((o) => o.name !== name), { name, text: shown }])
    return { r, def: Object.hasOwn(r.species, id) ? r.species[id] : undefined, errors: r.errors.filter((e) => e.file.endsWith(name)) }
  }, [shown, others, name, id])
  const core = !!f.name.trim() && replacesCore({ kind: 'species', key: self })
  const [tagDraft, setTagDraft] = useState('')
  const [names, setNames] = useState({ first: f.first.join(', '), last: f.last.join(', ') })
  const allTags = [...new Set([...Object.values(reg.species).flatMap((b) => b.tags ?? []), ...f.tags])]
  const setDetail = (i: number, d: [string, string]) => up({ details: f.details.map((x, j) => (j === i ? d : x)) })
  const def = view.def
  return <div className="brew-edit">
    <div className="brew-form">
      <Section title="Basics">
        <Field label="Name" wide><input className="brew-name" value={f.name} autoFocus={!start} placeholder="New Species" onChange={(e) => up({ name: e.target.value })} /></Field>
        {core && <small className="brew-warn">The app has a species called {f.name.trim()}: this one takes its place.</small>}
        <Field label="Type" wide><div className="brew-row">
          <Segments label="Type" value={f.swap} options={[['', 'New'], ['replaces', 'Replacement'], ['alongside', 'Choice']]} onChange={(swap) => up({ swap: swap as SpeciesForm['swap'] })} />
          {f.swap && <select aria-label="Which species" value={f.of} onChange={(e) => up({ of: e.target.value })}><option value="">Which species?</option>
            {Object.values(reg.species).filter((x) => x.id !== id).sort((a, b) => a.name.localeCompare(b.name)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</div></Field>
        <Field label="Tags" wide group><Chips label="Tags" value={f.tags} options={allTags.map((t) => [t, t.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase())])} onChange={(tags) => up({ tags })} />
          <input aria-label="Add your own tag" placeholder="+ Your own tag (Enter)" value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && slug(tagDraft)) { e.preventDefault(); up({ tags: [...new Set([...f.tags, slug(tagDraft)])] }); setTagDraft('') } }} /></Field>
        <TextBox label="Description" value={f.description} rows={4} onChange={(description) => up({ description })} />
      </Section>

      <Section title="Body">
        <div className="brew-row">
          <Field label="Creature type"><input list="species-types" value={f.creatureType} placeholder="Humanoid" onChange={(e) => up({ creatureType: e.target.value })} />
            <datalist id="species-types">{TYPES.map((t) => <option key={t} value={t} />)}</datalist></Field>
          <Field label="Speed"><input type="number" min={0} step={5} value={f.speed} onChange={(e) => up({ speed: Math.max(0, +e.target.value || 0) })} /></Field>
        </div>
        <Field label="Size" wide group><Chips label="Size" value={f.sizes} options={SIZES.map((s): [string, string] => [s, s])} onChange={(v) => up({ sizes: SIZES.filter((s) => v.includes(s)) })} /></Field>
        <Field label="About its size" wide><input value={f.sizeNote} placeholder="about 4–5 feet tall" onChange={(e) => up({ sizeNote: e.target.value })} /></Field>
        <div className="brew-row">
          {SPEED_KINDS.map((k) => <Field key={k} label={`${SPEED_NAMES[k]} speed`}><span className="brew-row">
            <select aria-label={`${SPEED_NAMES[k]} speed`} value={f.speeds[k] === undefined ? '' : f.speeds[k] === 'speed' ? 'speed' : 'feet'}
              onChange={(e) => { const { [k]: _, ...rest } = f.speeds; up({ speeds: e.target.value === '' ? rest : { ...rest, [k]: e.target.value === 'speed' ? 'speed' : String(f.speed || 30) } }) }}>
              <option value="">None</option><option value="speed">Equal to Speed</option><option value="feet">Feet</option></select>
            {f.speeds[k] !== undefined && f.speeds[k] !== 'speed' && <input type="number" aria-label={`${SPEED_NAMES[k]} speed in feet`} min={0} step={5} value={f.speeds[k]} onChange={(e) => up({ speeds: { ...f.speeds, [k]: String(Math.max(0, +e.target.value || 0)) } })} />}
          </span></Field>)}
        </div>
        <div className="brew-row">
          {SENSE_KINDS.map((k) => <Field key={k} label={SENSE_NAMES[k]}><input type="number" min={0} step={10} placeholder="None" value={f.senses[k] || ''} onChange={(e) => up({ senses: { ...f.senses, [k]: Math.max(0, +e.target.value || 0) } })} /></Field>)}
        </div>
      </Section>

      <OriginParts f={f} up={up} reg={reg} r={view.r} kind="species" />

      <Section title="Details" sub="Facts shown with it, such as Lifespan and Height">
        {f.details.map(([k, v], i) => <div key={i} className="brew-row">
          <input aria-label="Fact" value={k} placeholder="Lifespan" onChange={(e) => setDetail(i, [e.target.value, v])} />
          <input aria-label="Value" value={v} placeholder="About 80 years" onChange={(e) => setDetail(i, [k, e.target.value])} />
          <button type="button" className="linkish danger" aria-label="Remove" title="Remove" onClick={() => up({ details: f.details.filter((_, j) => j !== i) })}>✕</button></div>)}
        <button type="button" onClick={() => up({ details: [...f.details, f.details.length ? ['', ''] : ['Lifespan', '']] })}>+ A fact</button>
        <TextBox label="Lore" value={f.lore} rows={5} onChange={(lore) => up({ lore })} />
      </Section>

      <Section title="Names" sub="For the random name button, separated by commas">
        <Field label="First names" wide><textarea rows={2} value={names.first} onChange={(e) => { setNames({ ...names, first: e.target.value }); up({ first: list(e.target.value) }) }} /></Field>
        <Field label="Family names" wide><textarea rows={2} value={names.last} onChange={(e) => { setNames({ ...names, last: e.target.value }); up({ last: list(e.target.value) }) }} /></Field>
      </Section>

      <Section title="Source">
        <NeedsField auto={auto} needs={f.needs} needsBooks={f.needsBooks} entries={entries} self={self} reg={reg} onChange={(needs, needsBooks) => up({ needs, needsBooks })} />
        <div className="brew-row">
          <VersionField rest={f.rest} onChange={(rest) => up({ rest })} />
          <Field label="Book"><select value={f.book ?? ''} onChange={(e) => up({ book: e.target.value || undefined })}><option value="">Homebrew</option>{(reg.rules.books ?? []).filter((b) => b.name !== 'Homebrew').map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}</select></Field>
          <Field label="Page"><input value={f.page ?? ''} onChange={(e) => up({ page: e.target.value || undefined })} /></Field></div>
      </Section>
    </div>

    <aside className="brew-preview">
      <h3>Preview</h3>
      <div className="card">{def ? <RichCtx.Provider value={{ reg: view.r, bookText: true }}>
        <h3>{def.name}</h3>
        {def.description && <div className="entry-desc"><RichDoc text={def.description} /></div>}
        <p><strong>Creature Type:</strong> {def.creatureType ?? 'Humanoid'}</p>
        {def.size && <p><strong>Size:</strong> {def.size}{def.sizeNote ? ` (${def.sizeNote})` : ''}</p>}
        <p><strong>Speed:</strong> {[`${def.speed ?? 30} feet`, ...Object.entries(def.speeds ?? {}).map(([k, v]) => `${SPEED_NAMES[k] ?? k} ${v === 'speed' ? 'equal to your Speed' : `${v} feet`}`)].join(', ')}</p>
        {Object.entries(def.senses ?? {}).map(([k, v]) => <p key={k}><strong>{SENSE_NAMES[k] ?? k}:</strong> {String(v)} feet</p>)}
        {def.features.map((x, i) => <p key={i}><strong>{x.name}:</strong> <RichDoc text={x.description ?? ''} /></p>)}
      </RichCtx.Provider> : <span className="muted">Give it a name</span>}</div>
      {view.errors.map((e, i) => <p key={i} className="brew-err">{e.message}</p>)}
      <details className="brew-more"><summary>As YAML</summary><pre className="brew-yaml">{text}</pre></details>
      <div className="brew-actions">
        <button className="good" disabled={!f.name.trim()} onClick={() => onSave(name, text)}>Save to my homebrew</button>
        <button disabled={!f.name.trim()} title="A file for the site's content/species/ folder, to add it for everyone through a pull request" onClick={() => download(`${id}.yaml`, `# Made with the Homebrew editor. Goes in content/species/, and needs no "kind".\n${stringify(sp, { lineWidth: 0 })}`, 'text/yaml')}>Download for the site</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </aside>
  </div>
}
