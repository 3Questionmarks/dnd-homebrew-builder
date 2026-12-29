// The homebrew editor's form for a feat, with how it will look beside it.
import { useDeferredValue, useMemo, useState } from 'react'
import { emptyFeat, featFile, featForm, featOf, featSiteFile, prerequisiteOf, type FeatForm } from '../../engine/brew/feat'
import { compute } from '../../engine/compute'
import { buildRegistry, slug, type LocalFile } from '../../engine/loader'
import type { Registry } from '../../engine/types'
import { download, newCharacter } from '../../state'
import { FeatDetail } from '../FeatPicker'
import { Benefits } from './Benefits'
import { Field, Section, Segments, TextBox } from './parts'
import { replacesCore } from '../homebrewKinds'

const CATEGORIES: [string, string][] = [['origin', 'Origin'], ['general', 'General'], ['fighting_style', 'Fighting Style'], ['epic_boon', 'Epic Boon']]

export function FeatEditor({ reg, start, others, fileName, onSave, onCancel }: {
  reg: Registry
  /** the feat as its file has it, or nothing for a new one */
  start?: Record<string, unknown>
  /** the other homebrew files, for the preview */
  others: LocalFile[]
  fileName?: string
  onSave: (name: string, text: string) => void
  onCancel: () => void
}) {
  const ability = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id
  const [f, setF] = useState<FeatForm>(() => (start ? featForm(start, ability) : emptyFeat()))
  const up = (p: Partial<FeatForm>) => setF((x) => ({ ...x, ...p }))
  const feat = useMemo(() => featOf(f, ability), [f]) // eslint-disable-line react-hooks/exhaustive-deps
  const id = String(feat.id ?? slug(f.name)), name = fileName ?? `feat-${id || 'new'}.yaml`
  const text = featFile(feat), shown = useDeferredValue(text)
  // the feat as the app reads it, with the rest of this browser's homebrew
  const view = useMemo(() => {
    const r = buildRegistry([...others.filter((o) => o.name !== name), { name, text: shown }])
    return { r, def: r.feats[id], errors: r.errors.filter((e) => e.file.endsWith(name)), comp: compute(newCharacter(r.rules.abilities.map((a) => a.id)), r) }
  }, [shown, others, name, id])
  const core = !!id && replacesCore({ kind: 'feat', key: `feat:${id}` })
  const custom = !CATEGORIES.some(([c]) => c === f.category)
  const pre = prerequisiteOf(f, ability)
  /** what the player picks when taking it */
  const picks = (view.def?.features ?? []).flatMap((x) => x.choices ?? []).map((c) => {
    const n = c.choose ?? 1, from = c.from === 'abilities' ? (c.filter?.length ? c.filter.map(ability).join(' or ') : 'any score') : c.from === 'skills' ? (c.filter?.length ? `of ${c.filter.length} skills` : 'skills') : ''
    return c.from === 'abilities' ? `${c.name ?? 'Ability Score Increase'}, +${c.amount ?? 1} to ${from}` : c.from === 'skills' ? `${n} ${from}${c.grant === 'expertise' ? ', Expertise' : ''}` : c.name ?? c.id
  })

  return <div className="brew-edit">
    <div className="brew-form">
      <Section title="Basics">
        <Field label="Name" wide><input className="brew-name" value={f.name} autoFocus={!start} placeholder="Name of the feat" onChange={(e) => up({ name: e.target.value })} /></Field>
        {core && <small className="brew-warn">The app has a feat called {f.name.trim()}: this one takes its place.</small>}
        <Field label="Category" wide><div className="brew-row">
          <Segments label="Category" value={custom ? '' : f.category} options={[...CATEGORIES, ['', 'Other']]} onChange={(category) => up({ category: category || 'homebrew' })} />
          {custom && <input aria-label="Category name" value={f.category} onChange={(e) => up({ category: slug(e.target.value) || 'homebrew' })} />}</div></Field>
        <label className="brew-check"><input type="checkbox" checked={f.repeatable} onChange={(e) => up({ repeatable: e.target.checked })} /> Can be taken more than once</label>
        <Field label="Tags" wide><input value={f.tags.join(', ')} placeholder="e.g. dwarf, racial" onChange={(e) => up({ tags: e.target.value.split(',').map((t) => t.trim()).filter(Boolean) })} /></Field>
      </Section>

      <Section title="Prerequisite" sub={pre.text ? `Reads: ${pre.text}` : 'None'}>
        {f.rawPre ? <>
          <Field label="Shown as" wide><input value={f.rawPre.text} onChange={(e) => up({ rawPre: { ...f.rawPre!, text: e.target.value } })} /></Field>
          <Field label="Checked with (a formula)" wide><input value={f.rawPre.check} onChange={(e) => up({ rawPre: { ...f.rawPre!, check: e.target.value } })} /></Field>
          <button type="button" className="linkish" onClick={() => up({ rawPre: undefined })}>Build it from the parts instead</button>
        </> : <>
          <div className="brew-row"><Field label="Level"><select value={f.level ?? 1} onChange={(e) => up({ level: +e.target.value > 1 ? +e.target.value : undefined })}>
            <option value={1}>Any</option>{Array.from({ length: 19 }, (_, i) => i + 2).map((l) => <option key={l} value={l}>{l}+</option>)}</select></Field></div>
          {f.abilities.map((a, i) => <div key={i} className="brew-row">
            <Field label="Ability"><select value={a.id} onChange={(e) => up({ abilities: f.abilities.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)) })}>{reg.rules.abilities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
            <Field label="At least"><input type="number" min={1} max={30} value={a.min} onChange={(e) => up({ abilities: f.abilities.map((x, j) => (j === i ? { ...x, min: +e.target.value || 13 } : x)) })} /></Field>
            <button type="button" className="linkish danger" aria-label="Remove" onClick={() => up({ abilities: f.abilities.filter((_, j) => j !== i) })}>✕</button></div>)}
          <div className="brew-row">
            <button type="button" onClick={() => up({ abilities: [...f.abilities, { id: reg.rules.abilities.find((a) => !f.abilities.some((x) => x.id === a.id))?.id ?? 'str', min: 13 }] })}>+ Ability score</button>
            {f.abilities.length > 1 && <Segments label="Needs" value={f.anyAbility ? 'any' : 'all'} options={[['all', 'All of them'], ['any', 'One of them']]} onChange={(v) => up({ anyAbility: v === 'any' })} />}</div>
          <Field label="Anything else (not checked)" wide><input value={f.otherPre} placeholder="e.g. Spellcasting or Pact Magic Feature" onChange={(e) => up({ otherPre: e.target.value })} /></Field>
        </>}
      </Section>

      <Section title="Description" sub="The whole text, as in the book">
        <TextBox label="Description" value={f.description} rows={8} onChange={(description) => up({ description })} placeholder="You gain the following benefits." />
        <details className="brew-more" open={!!f.short}><summary>Shorter text for the sheet</summary>
          <TextBox label="Short text" value={f.short} rows={3} onChange={(short) => up({ short })} placeholder="Only what matters when using it. Without it, the description is used." /></details>
      </Section>

      <Section title="What it gives" sub="What the sheet works out by itself">
        <Field label="Used as" wide><Segments label="Used as" value={f.action ?? ''} options={[['', 'Not an action'], ['action', 'Action'], ['bonus', 'Bonus Action'], ['reaction', 'Reaction']]} onChange={(v) => up({ action: (v || undefined) as FeatForm['action'] })} /></Field>
        <Benefits list={f.benefits} onChange={(benefits) => up({ benefits })} reg={reg} />
        {f.more.length > 0 && <small className="muted">It has {f.more.length} more feature{f.more.length > 1 ? 's' : ''}, kept as they are. Edit them as YAML.</small>}
      </Section>

      <Section title="Source">
        <div className="brew-row">
          <Field label="Book"><select value={f.book ?? ''} onChange={(e) => up({ book: e.target.value || undefined })}><option value="">Homebrew</option>{(reg.rules.books ?? []).map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}</select></Field>
          <Field label="Page"><input value={f.page ?? ''} onChange={(e) => up({ page: e.target.value || undefined })} /></Field></div>
      </Section>
    </div>

    <aside className="brew-preview">
      <h3>Preview</h3>
      <div className="card">{view.def ? <><FeatDetail ft={view.def} reg={view.r} comp={view.comp} met />
        {picks.length > 0 && <div className="brew-picks">{picks.map((p, i) => <span key={i} className="pill">Choose: {p}</span>)}</div>}</> : <span className="muted">Give it a name</span>}</div>
      {view.errors.map((e, i) => <p key={i} className="brew-err">{e.message}</p>)}
      <details className="brew-more"><summary>As YAML</summary><pre className="brew-yaml">{text}</pre></details>
      <div className="brew-actions">
        <button className="good" disabled={!f.name.trim()} onClick={() => onSave(name, text)}>Save to my homebrew</button>
        <button disabled={!f.name.trim()} title="A file for the site's content/feats/ folder, to add it for everyone through a pull request" onClick={() => { const s = featSiteFile(feat); download(s.path.split('/').pop()!, s.text, 'text/yaml') }}>Download for the site</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </aside>
  </div>
}
