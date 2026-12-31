import { homebrewEntries } from '../../engine/homebrew'
// The homebrew editor's form for a feat, with how it will look beside it.
import { useDeferredValue, useMemo, useState } from 'react'
import { emptyFeat, emptyOption, featFile, featForm, featOf, featSiteFile, prerequisiteOf, type FeatForm } from '../../engine/brew/feat'
import { compute } from '../../engine/compute'
import { buildRegistry, slug, type LocalFile } from '../../engine/loader'
import type { FeatDef, Registry } from '../../engine/types'
import type { Mod } from '../../engine/brew/mods'
import { optionLists, takerName, takers } from '../../engine/optionLists'
import { download, newCharacter } from '../../state'
import { FeatDetail } from '../FeatPicker'
import { ModTable, Options } from './Mods'
import { SpellGrants } from './SpellGrants'
import { SPELL_TYPES } from './spellMenu'
import { ScaleEditor, ScalesCtx } from './Values'
import { Actions, UseFields } from './Actions'
import { emptyAction, emptyParts, type ActionParts } from '../../engine/brew/actions'
import { Chips, Field, Section, Segments, TextBox } from './parts'
import { Prereqs } from './Prereqs'
import { FEAT_TAGS } from '../../engine/featTags'
import { kindName, replacesCore } from '../homebrewKinds'
import { autoNeeds } from '../../engine/brew/needs'

const CATEGORIES: [string, string][] = [['general', 'General'], ['origin', 'Origin'], ['racial', 'Racial'], ['epic_boon', 'Epic Boon']]

export function FeatEditor({ reg, start, others, fileName, onSave, onCancel, option }: {
  reg: Registry
  /** a new option in a list (a fighting style…), not a feat */
  option?: boolean
  /** the feat as its file has it, or nothing for a new one */
  start?: Record<string, unknown>
  /** the other homebrew files, for the preview */
  others: LocalFile[]
  fileName?: string
  onSave: (name: string, text: string) => void
  onCancel: () => void
}) {
  const ability = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id
  const [f, setF] = useState<FeatForm>(() => {
    if (!start) return option ? emptyOption(optionLists(reg)[0]?.name) : emptyFeat()
    // what's worked out from what it uses isn't kept as chosen, so it goes when that does
    const g = featForm(start, reg), was = autoNeeds(start, reg, homebrewEntries(others))
    return { ...g, needs: g.needs.filter((k) => !was.homebrew.includes(k)), needsBooks: g.needsBooks?.filter((b) => !was.books.includes(b)) }
  })
  // an option is a feat in all but where it's offered: in a list, to what can take it
  const isOpt = f.list !== undefined, coll: Record<string, FeatDef> = isOpt ? reg.options as unknown as Record<string, FeatDef> : reg.feats, what = isOpt ? 'option' : 'feat'
  const lists = optionLists(reg)
  const up = (p: Partial<FeatForm>) => setF((x) => ({ ...x, ...p })), [tagDraft, setTagDraft] = useState('')
  const entries = useMemo(() => homebrewEntries(others), [others])
  const id = String(f.id || slug(f.name)), name = fileName ?? `${what}-${id || 'new'}.yaml`
  const auto = useMemo(() => autoNeeds(featOf(f), reg, entries, `${what}:${id}`), [f, reg, entries, what, id])
  const feat = useMemo(() => featOf({ ...f, needs: [...new Set([...auto.homebrew, ...f.needs])], needsBooks: [...new Set([...auto.books, ...f.needsBooks ?? []])] }), [f, auto])
  const text = featFile(feat), shown = useDeferredValue(text)
  // the feat as the app reads it, with the rest of this browser's homebrew
  const view = useMemo(() => {
    const r = buildRegistry([...others.filter((o) => o.name !== name), { name, text: shown }])
    return { r, def: (isOpt ? r.options[id] : r.feats[id]) as FeatDef | undefined, errors: r.errors.filter((e) => e.file.endsWith(name)), comp: compute(newCharacter(r.rules.abilities.map((a) => a.id)), r) }
  }, [shown, others, name, id, isOpt])
  const core = !!id && replacesCore({ kind: what, key: `${what}:${id}` })
  // the other homebrew there is, that this can need
  const hb = useMemo(() => entries.filter((e) => e.key !== `${what}:${id}` && (e.kind !== 'rules' || e.key.startsWith('rules:effect-')) && !e.key.includes(':patch-')).sort((a, b) => a.name.localeCompare(b.name)), [entries, id, what])
  const custom = !CATEGORIES.some(([c]) => c === f.category)
  const pre = prerequisiteOf(f, view.r)
  /** what the player picks when taking it */
  const picks = (view.def?.features ?? []).flatMap((x) => x.choices ?? []).map((c) => {
    const n = c.choose ?? 1, from = c.from === 'abilities' ? (c.filter?.length ? c.filter.map(ability).join(' or ') : 'any score') : c.from === 'skills' ? (c.filter?.length ? `of ${c.filter.length} skills` : 'skills') : ''
    return c.from === 'abilities' ? `${c.name ?? 'Ability Score Increase'}, +${c.amount ?? 1} to ${from}` : c.from === 'skills' ? `${n} ${from}${c.grant === 'expertise' ? ', Expertise' : ''}` : c.name ?? c.id
  })

  return <ScalesCtx.Provider value={f.scales}><div className="brew-edit">
    <div className="brew-form">
      <Section title="Basics">
        <Field label="Name" wide><input className="brew-name" value={f.name} autoFocus={!start} placeholder={isOpt ? 'New Option' : 'New Feat'} onChange={(e) => up({ name: e.target.value })} /></Field>
        {core && <small className="brew-warn">The app has {isOpt ? 'an option' : 'a feat'} called {f.name.trim()}: this one takes its place.</small>}
        {isOpt ? <>
          <Field label="In the list" wide><input list="brew-opt-lists" value={f.list} placeholder="Fighting Style" onChange={(e) => up({ list: e.target.value })} />
            <datalist id="brew-opt-lists">{lists.map((l) => <option key={l.id} value={l.name}>{l.n} options</option>)}</datalist>
            {f.list?.trim() && !lists.some((l) => l.id === slug(f.list!)) && <small className="muted">A new list. A feature offers it with "Options from a list" under Modifiers.</small>}</Field>
          <Field label="Who can take it" wide><div className="brew-row">
            <Chips label="Who can take it" value={f.for ?? []} options={(f.for ?? []).map((k): [string, string] => [k, takerName(reg, k)])} onChange={(v) => up({ for: v })} />
            <select aria-label="Add who can take it" value="" onChange={(e) => e.target.value && up({ for: [...(f.for ?? []), e.target.value] })}><option value="">{f.for?.length ? 'Add…' : 'Anything with the list. Only…'}</option>
              {takers(reg).map(([g, l]) => <optgroup key={g} label={g}>{l.filter(([k]) => !f.for?.includes(k)).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</optgroup>)}</select></div>
            {(f.for?.length ?? 0) > 0 && <small className="muted">A subclass counts as its class. A feature can also pick as something else.</small>}</Field>
        </> : <Field label="Category" wide><div className="brew-row">
          <Segments label="Category" value={custom ? '' : f.category} options={[...CATEGORIES, ['', 'Other']]} onChange={(category) => up({ category: category || 'homebrew' })} />
          {custom && <input aria-label="Category name" value={f.category} onChange={(e) => up({ category: slug(e.target.value) || 'homebrew' })} />}</div></Field>}
        <Field label="Type" wide><div className="brew-row">
          <Segments label="Type" value={f.swap} options={[['', 'New'], ['replaces', 'Replacement'], ['alongside', 'Choice']]} onChange={(swap) => up({ swap: swap as FeatForm['swap'] })} />
          {f.swap && <select aria-label={`Which ${what}`} value={f.of} onChange={(e) => up({ of: e.target.value })}><option value="">Which {what}?</option>
            {Object.values(coll).filter((x) => x.id !== (f.id ?? slug(f.name))).sort((a, b) => a.name.localeCompare(b.name)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}</div></Field>
        <label className="brew-check"><input type="checkbox" checked={f.repeatable} onChange={(e) => up({ repeatable: e.target.checked })} /> Can be taken multiple times</label>
        {f.repeatable && <label className="brew-check brew-sub"><input type="checkbox" checked={f.different} onChange={(e) => up({ different: e.target.checked })} /> Must choose different options each time it's taken</label>}
        <Field label="Tags" wide><Chips label="Tags" value={f.tags} options={[...new Set([...(isOpt ? [] : FEAT_TAGS), ...Object.values(coll).flatMap((x) => x.tags ?? []), ...f.tags])].map((t) => [t, t.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())])} onChange={(tags) => up({ tags })} />
          <input aria-label="Add your own tag" placeholder="+ Your own tag (Enter)" value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && slug(tagDraft)) { e.preventDefault(); up({ tags: [...new Set([...f.tags, slug(tagDraft)])] }); setTagDraft('') } }} /></Field>
      </Section>

      <Section title="Prerequisite" sub={pre.text ? `Reads: ${pre.text}` : 'None'}>
        <Prereqs value={f.requires} onChange={(requires) => up({ requires })} reg={view.r} />
        <Field label="Prerequisite description" wide><input value={f.preText} placeholder={pre.text ?? ''} onChange={(e) => up({ preText: e.target.value })} /></Field>
      </Section>

      <Section title="Description" sub="The whole text, as in the book">
        <TextBox label="Description" value={f.description} rows={8} onChange={(description) => up({ description })} placeholder="You gain the following benefits." />
        <details className="brew-more" open={!!f.short}><summary>Shorter text for the sheet</summary>
          <TextBox label="Short text" value={f.short} rows={3} onChange={(short) => up({ short })} placeholder="Only what matters when using it. Without it, the description is used." /></details>
      </Section>

      <Section title="Scaling values" sub={f.scales.length ? f.scales.map((s) => s.name).filter(Boolean).join(', ') : 'Numbers of its own that change as you level'}>
        <ScaleEditor list={f.scales} onChange={(scales) => up({ scales })} />
      </Section>

      <Section title="Modifiers" sub="What the sheet works out by itself">
        <ModTable mods={f.gives.mods} onChange={(mods) => up({ gives: { ...f.gives, mods } })} reg={reg} />
      </Section>

      <Section title="Spells" sub={spellsSub(f.gives.mods, reg)}>
        <SpellGrants mods={f.gives.mods} onChange={(mods) => up({ gives: { ...f.gives, mods } })} reg={reg} />
      </Section>

      <Section title="Choices" sub="The player picks from named options, each with its own modifiers and actions">
        <Options groups={f.gives.groups} onChange={(groups) => up({ gives: { ...f.gives, groups } })} reg={reg} />
      </Section>

      <Section title="Actions" sub="What it lets the character do as an Action, Bonus Action or Reaction">
        {acts(f.act) && <MainAction p={f.act} feat={f.name} set={(act) => up({ act })}
          split={(name, description) => up({ act: emptyParts(), actions: [{ ...emptyAction(), ...f.act, ...(f.act.uses?.name === f.name ? { uses: { ...f.act.uses, name } } : {}), name, description }, ...f.actions] })}
          remove={() => up({ act: emptyParts() })} reg={view.r} />}
        <Actions list={f.actions} onChange={(actions) => up({ actions })} reg={view.r} feat={f.name} />
      </Section>

      <Section title="Source">
        <Field label="Needs" wide><div className="brew-row brew-needs">
          {auto.homebrew.map((k) => <span key={k} className="chip auto" title="It uses this">{entries.find((e) => e.key === k)?.name ?? k}</span>)}
          {auto.books.map((b) => <span key={b} className="chip auto" title="It uses this">{b}</span>)}
          <Chips label="Needs" value={[...f.needs, ...(f.needsBooks ?? []).map((b) => `book:${b}`)]} options={[...f.needs.map((k): [string, string] => [k, hb.find((e) => e.key === k)?.name ?? k]), ...(f.needsBooks ?? []).map((b): [string, string] => [`book:${b}`, b])]}
            onChange={(v) => up({ needs: v.filter((k) => !k.startsWith('book:')), needsBooks: v.filter((k) => k.startsWith('book:')).map((k) => k.slice(5)) })} />
          <select aria-label="Add something it needs" value="" onChange={(e) => { const v = e.target.value; if (v.startsWith('book:')) up({ needsBooks: [...f.needsBooks ?? [], v.slice(5)] }); else if (v) up({ needs: [...f.needs, v] }) }}><option value="">Add…</option>
            <optgroup label="Books">{(reg.rules.books ?? []).filter((b) => !b.required && b.name !== 'Homebrew' && !auto.books.includes(b.name) && !f.needsBooks?.includes(b.name)).map((b) => <option key={b.name} value={`book:${b.name}`}>{b.name}</option>)}</optgroup>
            {hb.length > 0 && <optgroup label="Homebrew">{hb.filter((e) => !f.needs.includes(e.key) && !auto.homebrew.includes(e.key)).map((e) => <option key={e.key} value={e.key}>{e.name} ({kindName(e)})</option>)}</optgroup>}</select></div></Field>
        <div className="brew-row">
          <Field label="Book"><select value={f.book ?? ''} onChange={(e) => up({ book: e.target.value || undefined })}><option value="">Homebrew</option>{(reg.rules.books ?? []).filter((b) => b.name !== "Homebrew").map((b) => <option key={b.name} value={b.name}>{b.name}</option>)}</select></Field>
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
        <button disabled={!f.name.trim()} title={`A file for the site's content/${isOpt ? 'options' : 'feats'}/ folder, to add it for everyone through a pull request`} onClick={() => { const s = featSiteFile(feat); download(s.path.split('/').pop()!, s.text, 'text/yaml') }}>Download for the site</button>
        <button onClick={onCancel}>Cancel</button>
      </div>
    </aside>
  </div></ScalesCtx.Provider>
}

/** what the Spells section gives, in a few words */
function spellsSub(mods: Mod[], reg: Registry): string {
  const out = mods.filter((m) => SPELL_TYPES.includes(m.type)).map((m) => m.type === 'chooseSpell' ? `${m.count === 0 ? 'Any number' : m.count ?? 1} to choose` : (m.ids ?? [m.sub]).map((id) => reg.spells[id]?.name ?? id).join(', '))
  return out.filter(Boolean).join('; ') || 'Spells it gives, or lets the player choose'
}

/** whether the feat itself does anything when used */
const acts = (p: ActionParts) => !!(p.trigger || p.with !== undefined || p.action || p.uses || p.spends !== undefined || p.roll !== undefined || p.tempHp !== undefined || p.applies || p.own || p.takes.length || p.attack || p.target.length || p.rider)

/** The feat itself as an action, as some are written: given a name or text of its own, it becomes an action of its own */
function MainAction({ p, feat, set, split, remove, reg }: { p: ActionParts; feat: string; set: (p: ActionParts) => void; split: (name: string, description: string) => void; remove: () => void; reg: Registry }) {
  const [name, setName] = useState(''), [text, setText] = useState('')
  const done = () => { if (name.trim() || text.trim()) split(name.trim() || feat, text) }
  return <article className="brew-action" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) done() }}>
    <header className="brew-row"><Field label="Name" wide><input value={name} placeholder={feat || "The feat's name"} onChange={(e) => setName(e.target.value)} /></Field>
      <button type="button" className="linkish danger" aria-label="Remove" title="Remove" onClick={remove}>✕</button></header>
    <UseFields p={p} set={set} reg={reg} name={feat ?? ''} />
    <TextBox label="What it says" value={text} rows={3} placeholder="The feat's text" onChange={setText} />
  </article>
}
