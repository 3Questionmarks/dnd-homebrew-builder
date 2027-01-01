// The visual form for a tooltip: a word in descriptions that shows its rule when hovered.
import { useDeferredValue, useMemo, useState } from 'react'
import { emptyTip, tagOf, tipFile, tipForm, tipOf, tipSiteText, type TipForm } from '../../engine/brew/tooltip'
import { buildRegistry, slug, type LocalFile } from '../../engine/loader'
import type { Registry } from '../../engine/types'
import { download } from '../../state'
import { RichCtx, RichDoc } from '../RichText'
import { bundled } from '../Sources'
import { Field, Section, Segments, TextBox, VersionField } from './parts'

const CATEGORIES: [string, string][] = [['rule', 'Rule'], ['condition', 'Condition'], ['action', 'Action']]

export function TooltipEditor({ reg, start, others, fileName, onSave, onCancel }: {
  reg: Registry
  start?: Record<string, unknown>
  others: LocalFile[]
  fileName?: string
  onSave: (name: string, text: string) => void
  onCancel: () => void
}) {
  const [f, setF] = useState<TipForm>(() => (start ? tipForm(start) : emptyTip()))
  const up = (p: Partial<TipForm>) => setF((x) => ({ ...x, ...p }))
  const tip = useMemo(() => tipOf(f), [f]), text = tipFile(tip), shown = useDeferredValue(text)
  const cat = String(tip.category), id = `${cat}:${slug(f.name)}`, name = fileName ?? `tooltip-${slug(f.name) || 'new'}.yaml`
  const custom = !CATEGORIES.some(([c]) => c === f.category)
  const view = useMemo(() => {
    const r = buildRegistry([...others.filter((o) => o.name !== name), { name, text: shown }])
    return { r, errors: r.errors.filter((e) => e.file.endsWith(name)) }
  }, [shown, others, name])
  const core = !!f.name.trim() && Object.hasOwn(bundled().glossary, id), tag = tagOf(cat)
  const [aliases, setAliases] = useState(f.aliases.join(', '))
  return <div className="brew-edit">
    <div className="brew-form">
      <Section title="Basics">
        <Field label="Name" wide><input className="brew-name" value={f.name} autoFocus={!start} placeholder="The word it's shown for" onChange={(e) => up({ name: e.target.value })} /></Field>
        {core && <small className="brew-warn">The app has a {cat} called {f.name.trim()}: this one takes its place.</small>}
        <Field label="Kind" wide><div className="brew-row">
          <Segments label="Kind" value={custom ? '' : f.category} options={[...CATEGORIES, ['', 'Other']]} onChange={(category) => up({ category: category || 'term' })} />
          {custom && <input aria-label="Kind name" value={f.category} onChange={(e) => up({ category: slug(e.target.value) || 'term' })} />}</div></Field>
        <Field label="Also found by" wide><input value={aliases} placeholder="Other words for it, with commas: save, saves" onChange={(e) => { setAliases(e.target.value); up({ aliases: e.target.value.split(',') }) }} /></Field>
      </Section>
      <Section title="What it says">
        <TextBox label="Description" value={f.description} rows={6} onChange={(description) => up({ description })} />
        <details open={!!f.short}><summary className="small">Short text</summary>
          <TextBox label="Short text" value={f.short} rows={2} onChange={(short) => up({ short })} placeholder="Only what matters at the table. Without it, the description is used." /></details>
      </Section>
      <Section title="Source">
        <div className="brew-row">
          <VersionField rest={f.rest} onChange={(rest) => up({ rest })} />
          <Field label="Book"><select value={f.book ?? ''} onChange={(e) => up({ book: e.target.value || undefined })}><option value="">Homebrew</option>{(reg.rules.books ?? []).filter((b) => b.name !== "Homebrew").map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}</select></Field>
          <Field label="Page"><input value={f.page ?? ''} onChange={(e) => up({ page: e.target.value || undefined })} /></Field></div>
      </Section>
    </div>

    <aside className="brew-preview">
      <h3>Preview</h3>
      <div className="card brew-tip-preview">{f.name.trim() ? <RichCtx.Provider value={{ reg: view.r, bookText: true }}>
        <div className="tip-inline"><strong>{f.name.trim()}</strong> <span className="tip-cat">{cat}</span>
          <div className="tip-body"><RichDoc text={f.short.trim() || f.description || ''} /></div></div>
        <p className="muted small"><code>[{tag}]{f.name.trim()}[/{tag}]</code> · <RichDoc text={`[${tag}]${f.name.trim()}[/${tag}]`} /></p>
      </RichCtx.Provider> : <span className="muted">Give it a name</span>}</div>
      {view.errors.map((e, i) => <p key={i} className="brew-err">{e.message}</p>)}
      <details className="brew-more"><summary>As YAML</summary><pre className="brew-yaml">{text}</pre></details>
      <div className="brew-actions">
        <button className="good" disabled={!f.name.trim() || !f.description.trim()} onClick={() => onSave(name, text)}>Save to my homebrew</button>
        <button disabled={!f.name.trim() || !f.description.trim()} title="An entry for the end of the site's content/glossary.yaml, to add it for everyone through a pull request" onClick={() => download(`glossary-${slug(f.name)}.yaml`, tipSiteText(tip), 'text/yaml')}>Download for the site</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </aside>
  </div>
}
