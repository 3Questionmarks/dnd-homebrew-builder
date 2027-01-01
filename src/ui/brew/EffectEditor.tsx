// The visual form for an effect of your own: its name, icon, text, how long it lasts and what it does while it's on.
import { useDeferredValue, useMemo, useState } from 'react'
import { effectFile, effectForm, emptyEffect, type EffectForm } from '../../engine/brew/effect'
import { buildRegistry, slug, type LocalFile } from '../../engine/loader'
import type { Registry } from '../../engine/types'
import { Icon, IconPicker, type IconName } from '../Icon'
import { RichCtx, RichDoc } from '../RichText'
import { bundled } from '../Sources'
import { LastsField } from './Actions'
import { ModTable } from './Mods'
import { Chips, Field, Section, TextBox, VersionField } from './parts'

export function EffectEditor({ reg, start, others, fileName, onSave, onCancel }: {
  reg: Registry
  start?: Record<string, unknown>
  others: LocalFile[]
  fileName?: string
  onSave: (name: string, text: string) => void
  onCancel: () => void
}) {
  const [f, setF] = useState<EffectForm>(() => (start ? effectForm(start) : emptyEffect()))
  const up = (p: Partial<EffectForm>) => setF((x) => ({ ...x, ...p }))
  const text = useMemo(() => effectFile(f), [f]), shown = useDeferredValue(text)
  const id = f.id || slug(f.name.trim()), name = fileName ?? `effect-${id || 'new'}.yaml`
  const view = useMemo(() => {
    const r = buildRegistry([...others.filter((o) => o.name !== name), { name, text: shown }])
    return { r, errors: r.errors.filter((e) => e.file.endsWith(name)) }
  }, [shown, others, name])
  const conditions = Object.values(reg.glossary).filter((g) => g.category === 'condition' && !g.switchedOff).sort((a, b) => a.name.localeCompare(b.name))
  const effects = (reg.rules.effects ?? []).filter((e) => !e.auto && e.id !== id).sort((a, b) => a.name.localeCompare(b.name))
  const core = !!f.name.trim() && (bundled().rules.effects ?? []).some((e) => e.id === id)
  return <div className="brew-edit">
    <div className="brew-form">
      <Section title="Basics">
        <Field label="Name" wide><input className="brew-name" value={f.name} autoFocus={!start} placeholder="e.g. Stoneskin" onChange={(e) => up({ name: e.target.value })} /></Field>
        {core && <small className="brew-warn">The app has an effect called {f.name.trim()}: this one takes its place.</small>}
        <Field label="Icon" wide><IconPicker label="Icon" value={f.icon} onChange={(icon) => up({ icon })} /></Field>
      </Section>
      <Section title="What it says" sub="Shown when it's hovered on the sheet">
        <TextBox label="Description" value={f.description} rows={4} onChange={(description) => up({ description })} />
      </Section>
      <Section title="How long">
        <div className="brew-row">
          <LastsField t={f} set={(t) => up({ duration: t.duration, untilTurn: t.untilTurn, rest: t.rest, lasts: t.lasts })} />
          <label className="brew-check"><input type="checkbox" checked={f.stacks} onChange={(e) => up({ stacks: e.target.checked })} /> Can be on more than once, adding up</label>
        </div>
      </Section>
      <Section title="While it's on">
        <ModTable mods={f.gives.mods} onChange={(mods) => up({ gives: { ...f.gives, mods } })} reg={reg} />
        <Field label="Gives the conditions" wide><Chips label="Conditions" value={f.conditions} options={conditions.map((c) => [c.id.replace(/^condition:/, ''), c.name])} onChange={(conditions) => up({ conditions })} /></Field>
        <Field label="Ends these when it comes on" wide><div className="brew-row">
          <Chips label="Ends" value={f.ends} options={f.ends.map((x) => [x, effects.find((e) => e.id === x)?.name ?? x])} onChange={(ends) => up({ ends })} />
          <select aria-label="Add an effect it ends" value="" onChange={(e) => e.target.value && up({ ends: [...f.ends, e.target.value] })}><option value="">Add…</option>
            {effects.filter((e) => !f.ends.includes(e.id)).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></div></Field>
      </Section>
      <Section title="Source">
        <VersionField rest={f.rest2} onChange={(rest2) => up({ rest2 })} />
          <Field label="Book"><select value={f.book ?? ''} onChange={(e) => up({ book: e.target.value || undefined })}><option value="">Homebrew</option>{(reg.rules.books ?? []).filter((b) => b.name !== 'Homebrew').map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}</select></Field>
      </Section>
    </div>

    <aside className="brew-preview">
      <h3>Preview</h3>
      <div className="card brew-tip-preview">{f.name.trim() ? <RichCtx.Provider value={{ reg: view.r, bookText: true }}>
        <div className="tip-inline"><strong>{f.icon && <Icon name={f.icon as IconName} />} {f.name.trim()}</strong>
          <div className="tip-body"><RichDoc text={f.description || ''} /></div></div>
      </RichCtx.Provider> : <span className="muted">Give it a name</span>}</div>
      {view.errors.map((e, i) => <p key={i} className="brew-err">{e.message}</p>)}
      <details className="brew-more"><summary>As YAML</summary><pre className="brew-yaml">{text}</pre></details>
      <div className="brew-actions">
        <button className="good" disabled={!f.name.trim()} onClick={() => onSave(name, text)}>Save to my homebrew</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </aside>
  </div>
}
