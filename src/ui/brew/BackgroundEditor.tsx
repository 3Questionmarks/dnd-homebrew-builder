// The visual form for a background: the abilities it raises, its skills, tool, origin feat and equipment, and any more features.
import { useDeferredValue, useMemo, useState } from 'react'
import { stringify } from 'yaml'
import { bgFile, bgForm, bgOf, emptyBackground, type BgForm } from '../../engine/brew/background'
import { allNeeds, autoNeeds, chosenNeeds } from '../../engine/brew/needs'
import { homebrewEntries } from '../../engine/homebrew'
import { buildRegistry, slug, type LocalFile } from '../../engine/loader'
import type { Registry } from '../../engine/types'
import { download } from '../../state'
import { replacesCore } from '../homebrewKinds'
import { RichCtx, RichDoc } from '../RichText'
import { ItemSearch } from './ItemSearch'
import { OriginParts } from './OriginParts'
import { NeedsField } from './Needs'
import { Chips, Field, Section, Segments, TextBox, VersionField } from './parts'

export function BackgroundEditor({ reg, start, others, fileName, onSave, onCancel }: {
  reg: Registry
  start?: Record<string, unknown>
  others: LocalFile[]
  fileName?: string
  onSave: (name: string, text: string) => void
  onCancel: () => void
}) {
  const entries = useMemo(() => homebrewEntries(others), [others])
  const [f, setF] = useState<BgForm>(() => (start ? { ...bgForm(start), ...chosenNeeds(start, reg, entries) } : emptyBackground()))
  const up = (p: Partial<BgForm>) => setF((x) => ({ ...x, ...p }))
  const id = String(f.id || slug(f.name)), self = `background:${id}`, name = fileName ?? `background-${id || 'new'}.yaml`
  const auto = useMemo(() => autoNeeds(bgOf(f, reg), reg, entries, self), [f, reg, entries, self])
  const bg = useMemo(() => bgOf({ ...f, ...allNeeds(auto, f.needs, f.needsBooks) }, reg), [f, auto, reg])
  const text = bgFile(bg), shown = useDeferredValue(text)
  const view = useMemo(() => {
    const r = buildRegistry([...others.filter((o) => o.name !== name), { name, text: shown }])
    return { r, def: Object.hasOwn(r.backgrounds, id) ? r.backgrounds[id] : undefined, errors: r.errors.filter((e) => e.file.endsWith(name)) }
  }, [shown, others, name, id])
  const core = !!f.name.trim() && replacesCore({ kind: 'background', key: self })
  const [tagDraft, setTagDraft] = useState('')
  const allTags = [...new Set([...Object.values(reg.backgrounds).flatMap((b) => b.tags ?? []), ...f.tags])]
  const setEq = (i: number, o: BgForm['equipment'][number]) => up({ equipment: f.equipment.map((x, j) => (j === i ? o : x)) })
  return <div className="brew-edit">
    <div className="brew-form">
      <Section title="Basics">
        <Field label="Name" wide><input className="brew-name" value={f.name} autoFocus={!start} placeholder="New Background" onChange={(e) => up({ name: e.target.value })} /></Field>
        {core && <small className="brew-warn">The app has a background called {f.name.trim()}: this one takes its place.</small>}
        <Field label="Type" wide><div className="brew-row">
          <Segments label="Type" value={f.swap} options={[['', 'New'], ['replaces', 'Replacement'], ['alongside', 'Choice']]} onChange={(swap) => up({ swap: swap as BgForm['swap'] })} />
          {f.swap && <select aria-label="Which background" value={f.of} onChange={(e) => up({ of: e.target.value })}><option value="">Which background?</option>
            {Object.values(reg.backgrounds).filter((x) => x.id !== id).sort((a, b) => a.name.localeCompare(b.name)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</div></Field>
        <Field label="Tags" wide group><Chips label="Tags" value={f.tags} options={allTags.map((t) => [t, t.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase())])} onChange={(tags) => up({ tags })} />
          <input aria-label="Add your own tag" placeholder="+ Your own tag (Enter)" value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && slug(tagDraft)) { e.preventDefault(); up({ tags: [...new Set([...f.tags, slug(tagDraft)])] }); setTagDraft('') } }} /></Field>
        <TextBox label="Description" value={f.description} rows={5} onChange={(description) => up({ description })} />
      </Section>

      <OriginParts f={f} up={up} reg={reg} r={view.r} kind="background" more={<>
      <Section title="Starting Equipment" sub={f.equipment.length > 1 ? `Choose ${f.equipment.map((_, i) => String.fromCharCode(65 + i)).join(' or ')}` : undefined}>
        {f.keptEquipment ? <small className="muted">Written in YAML; change it there.</small> : <>
          {f.equipment.map((o, i) => <div key={i} className="brew-group">
            <div className="brew-row"><strong>{String.fromCharCode(65 + i)}</strong>
              <Field label="GP"><input type="number" min={0} value={o.gold} onChange={(e) => setEq(i, { ...o, gold: Math.max(0, +e.target.value || 0) })} /></Field>
              <button type="button" className="linkish danger" aria-label={`Remove option ${String.fromCharCode(65 + i)}`} title="Remove" onClick={() => up({ equipment: f.equipment.filter((_, j) => j !== i) })}>✕</button></div>
            <ItemSearch label={`Add items to ${String.fromCharCode(65 + i)}`} items={o.items} onChange={(items) => setEq(i, { ...o, items })} reg={view.r} />
          </div>)}
          <button type="button" onClick={() => up({ equipment: [...f.equipment, { items: [], gold: 0 }] })}>+ Add an option</button></>}
      </Section>
      </>} />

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
      <div className="card">{view.def ? <RichCtx.Provider value={{ reg: view.r, bookText: true }}>
        <h3>{view.def.name}</h3>
        {view.def.description && <div className="entry-desc"><RichDoc text={view.def.description} /></div>}
        {view.def.features.map((x, i) => <p key={i}><strong>{x.name}:</strong> <RichDoc text={x.description ?? ''} /></p>)}
        {view.def.startingEquipment?.length ? <p><strong>Equipment:</strong> {view.def.startingEquipment.map((o) => `${view.def!.startingEquipment!.length > 1 ? `(${o.label}) ` : ""}${[...(o.items ?? []).map((x) => (typeof x === 'string' ? x : x.item)), o.gold ? `${o.gold} GP` : ''].filter(Boolean).join(', ')}`).join('; or ')}</p> : null}
      </RichCtx.Provider> : <span className="muted">Give it a name</span>}</div>
      {view.errors.map((e, i) => <p key={i} className="brew-err">{e.message}</p>)}
      <details className="brew-more"><summary>As YAML</summary><pre className="brew-yaml">{text}</pre></details>
      <div className="brew-actions">
        <button className="good" disabled={!f.name.trim()} onClick={() => onSave(name, text)}>Save to my homebrew</button>
        <button disabled={!f.name.trim()} title="A file for the site's content/backgrounds/ folder, to add it for everyone through a pull request" onClick={() => download(`${id}.yaml`, `# Made with the Homebrew editor. Goes in content/backgrounds/, and needs no "kind".\n${stringify([bg], { lineWidth: 0 })}`, 'text/yaml')}>Download for the site</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </aside>
  </div>
}
