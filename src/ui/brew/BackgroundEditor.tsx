// The visual form for a background: the abilities it raises, its skills, tool, origin feat and equipment, and any more features.
import { useDeferredValue, useMemo, useState } from 'react'
import { stringify } from 'yaml'
import { bgFile, bgForm, bgOf, emptyBackground, toolKindName, type BgForm } from '../../engine/brew/background'
import { allNeeds, autoNeeds, chosenNeeds } from '../../engine/brew/needs'
import { homebrewEntries } from '../../engine/homebrew'
import { buildRegistry, slug, type LocalFile } from '../../engine/loader'
import type { Registry } from '../../engine/types'
import { download } from '../../state'
import { replacesCore } from '../homebrewKinds'
import { RichCtx, RichDoc } from '../RichText'
import { Actions } from './Actions'
import { ItemSearch } from './ItemSearch'
import { AbilityWays } from './AbilityWays'
import { waysText } from '../../engine/brew/abilities'
import { ModTable, Options } from './Mods'
import { SpellGrants } from './SpellGrants'
import { NeedsField } from './Needs'
import { Chips, Field, Section, Segments, TextBox } from './parts'

const KINDS: [string, string][] = [['artisan', "Artisan's Tools"], ['gaming', 'Gaming Set'], ['musical', 'Musical Instrument'], ['', 'Any tool']]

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
  const abilities = reg.rules.abilities, skills = [...reg.rules.skills].sort((a, b) => a.name.localeCompare(b.name))
  const tools = Object.values(reg.items).filter((i) => i.type === 'tool').flatMap((i) => i.variants?.length ? i.variants.map((v) => ({ id: v.id, name: v.name ?? v.label })) : [{ id: i.id, name: i.name }]).sort((a, b) => a.name.localeCompare(b.name))
  const feats = Object.values(reg.feats).sort((a, b) => (a.category === 'origin' ? 0 : 1) - (b.category === 'origin' ? 0 : 1) || a.name.localeCompare(b.name))
  const toolWay = !f.tool ? '' : 'one' in f.tool ? 'one' : 'choice'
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
        <Field label="Tags" wide><Chips label="Tags" value={f.tags} options={allTags.map((t) => [t, t.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase())])} onChange={(tags) => up({ tags })} />
          <input aria-label="Add your own tag" placeholder="+ Your own tag (Enter)" value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && slug(tagDraft)) { e.preventDefault(); up({ tags: [...new Set([...f.tags, slug(tagDraft)])] }); setTagDraft('') } }} /></Field>
        <TextBox label="Description" value={f.description} rows={5} onChange={(description) => up({ description })} />
      </Section>

      <Section title="Ability Scores">
        <Segments label="Ability Scores" value={f.abilityMode} options={[['standard', '+2 and +1, or +1 to each'], ['own', 'Your own']]} onChange={(v) => up({ abilityMode: v as BgForm['abilityMode'] })} />
        {f.abilityMode === 'standard' ? <>
          <Chips label="Abilities it raises" value={f.abilities} options={abilities.map((a): [string, string] => [a.id, a.name])} onChange={(v) => up({ abilities: abilities.map((a) => a.id).filter((a) => v.includes(a)) })} />
          {f.abilities.length > 0 && f.abilities.length !== 3 && <small className="brew-warn">A background normally has three.</small>}
        </> : <>
          <AbilityWays ways={f.abilityWays} onChange={(abilityWays) => up({ abilityWays })} reg={view.r} />
          <Field label="Description" wide><input value={f.abilityText} placeholder={waysText(f.abilityWays.filter((w) => w.length), view.r) || 'Made from the above'} onChange={(e) => up({ abilityText: e.target.value })} /></Field>
        </>}
      </Section>

      <Section title="Proficiencies">
        <Field label="Skills" wide><Chips label="Skills" value={f.skills} options={skills.map((s): [string, string] => [s.id, s.name])} onChange={(v) => up({ skills: skills.map((s) => s.id).filter((s) => v.includes(s)) })} /></Field>
        <Field label="Tool" wide><div className="brew-row">
          <Segments label="Tool" value={toolWay} options={[['', 'None'], ['one', 'One tool'], ['choice', 'A choice']]}
            onChange={(v) => up({ tool: v === 'one' ? { one: tools[0]?.id ?? '' } : v === 'choice' ? { kind: 'artisan' } : undefined })} />
          {f.tool && 'one' in f.tool && <select aria-label="Which tool" value={f.tool.one} onChange={(e) => up({ tool: { one: e.target.value } })}>{tools.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>}
          {f.tool && 'kind' in f.tool && <select aria-label="Of which kind" value={f.tool.kind} onChange={(e) => up({ tool: { kind: e.target.value } })}>{KINDS.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}
        </div></Field>
        {f.tool && 'kind' in f.tool && <small className="muted">Choose one kind of {toolKindName(f.tool.kind, f.tool.name)}.</small>}
      </Section>

      <Section title="Feat">
        <Segments label="Feat" value={f.featWay} options={[['', 'None'], ['one', 'One feat'], ['choice', 'A choice of feats'], ['any', 'Any Origin feat']]} onChange={(v) => up({ featWay: v as BgForm['featWay'] })} />
        {(f.featWay === 'one' || f.featWay === 'choice') && <div className="brew-row">
          {f.featWay === 'choice' && <Chips label="Feats to choose from" value={f.feats} options={f.feats.map((x): [string, string] => [x, reg.feats[x]?.name ?? x])} onChange={(feats) => up({ feats })} />}
          <select aria-label={f.featWay === 'one' ? 'Which feat' : 'Add a feat to choose from'} value={f.featWay === 'one' ? f.feats[0] ?? '' : ''} onChange={(e) => e.target.value && up({ feats: f.featWay === 'one' ? [e.target.value] : [...f.feats, e.target.value] })}>
            <option value="">{f.featWay === 'one' ? 'Which feat?' : 'Add…'}</option>
            {['origin', ''].map((c) => <optgroup key={c} label={c ? 'Origin feats' : 'Other feats'}>{feats.filter((x) => (x.category === 'origin') === !!c && !(f.featWay === 'choice' && f.feats.includes(x.id))).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</optgroup>)}</select></div>}
      </Section>

      <Section title="Starting Equipment" sub={f.equipment.length > 1 ? `Choose ${f.equipment.map((_, i) => String.fromCharCode(65 + i)).join(' or ')}` : undefined}>
        {f.keptEquipment ? <small className="muted">Written in YAML; change it there.</small> : <>
          {f.equipment.map((o, i) => <div key={i} className="brew-group">
            <div className="brew-row"><strong>{String.fromCharCode(65 + i)}</strong>
              <Field label="GP"><input type="number" min={0} value={o.gold} onChange={(e) => setEq(i, { ...o, gold: Math.max(0, +e.target.value || 0) })} /></Field>
              <button type="button" className="linkish danger" aria-label={`Remove option ${String.fromCharCode(65 + i)}`} title="Remove" onClick={() => up({ equipment: f.equipment.filter((_, j) => j !== i) })}>✕</button></div>
            <ItemSearch label={`Items in option ${String.fromCharCode(65 + i)}`} items={o.items} onChange={(items) => setEq(i, { ...o, items })} reg={view.r} />
          </div>)}
          <button type="button" onClick={() => up({ equipment: [...f.equipment, { items: [], gold: 0 }] })}>+ Add an option</button></>}
      </Section>

      <Section title="Benefits" sub="Anything else it gives: modifiers, spells and choices">
        <ModTable mods={f.gives.mods} onChange={(mods) => up({ gives: { ...f.gives, mods } })} reg={view.r} />
        <SpellGrants mods={f.gives.mods} onChange={(mods) => up({ gives: { ...f.gives, mods } })} reg={view.r} />
        <Options groups={f.gives.groups} onChange={(groups) => up({ gives: { ...f.gives, groups } })} reg={view.r} />
      </Section>

      <Section title="More features">
        <Actions list={f.actions} onChange={(actions) => up({ actions })} reg={view.r} feat={f.name} />
      </Section>

      <Section title="Source">
        <NeedsField auto={auto} needs={f.needs} needsBooks={f.needsBooks} entries={entries} self={self} reg={reg} onChange={(needs, needsBooks) => up({ needs, needsBooks })} />
        <div className="brew-row">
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
