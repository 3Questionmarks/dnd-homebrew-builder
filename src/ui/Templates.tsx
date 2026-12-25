import { useState } from 'react'
import { RULE_GROUPS, ruleName, rulesUnder } from '../engine/campaignRules'
import { applyRequired, applyTemplate, makeTemplate, useOf, type RuleTemplate } from '../engine/templates'
import type { CharacterSettings, Registry } from '../engine/types'
import { uid, useStored } from '../state'
import { ask } from './Ask'
import { ruleText } from './ruleText'
import { sameName } from './sameName'

interface Props {
  reg: Registry
  /** the rules on the page, with any unsaved changes */
  st: CharacterSettings
  /** rules the character's campaign sets */
  locked: string[]
  /** editing a campaign: which rules are required */
  required?: string[]
  /** whoever uses the general rules now, and gets their own by using a template */
  getsOwn?: string
  apply: (next: CharacterSettings, required?: string[]) => void
}

/** Rules saved to use again elsewhere: saving the ones on this page, and using saved ones here. */
export function TemplatesCard(p: Props) {
  const [list, setList] = useStored<RuleTemplate[]>('templates', [])
  const [open, setOpen] = useState<{ id: string; as: 'use' | 'rename' } | 'new' | null>(null)
  const { reg, st, required } = p
  const groups = RULE_GROUPS.map((g) => ({ name: g.name, rules: rulesUnder(g, reg) })).filter((g) => g.rules.length)
  const about = (t: RuleTemplate) => {
    const has = groups.filter((g) => g.rules.some((r) => r in t.rules))
    return has.length === groups.length ? 'All rules' : has.map((g) => g.name).join(', ')
  }
  const save = async (name: string, rules: string[]) => {
    const old = list.find((t) => sameName(name, t.name))
    if (old && !await ask({ title: `Replace ${old.name}?`, yes: 'Replace', danger: true, body: <p>The rules saved in it now are lost. Characters and campaigns that used it don't change.</p> })) return
    const made = makeTemplate(old?.id ?? uid(), name, st, rules, reg, required)
    setList((l) => (l.some((t) => t.id === made.id) ? l.map((t) => (t.id === made.id ? made : t)) : [...l, made]))
    setOpen(null)
  }
  const remove = async (t: RuleTemplate) => {
    if (!await ask({ title: `Delete ${t.name}?`, yes: 'Delete template', danger: true, body: <p>This can't be undone. Characters and campaigns that used it keep their rules.</p> })) return
    setList((l) => l.filter((x) => x.id !== t.id)); setOpen(null)
  }
  const rename = (t: RuleTemplate, name: string) => { setList((l) => l.map((x) => (x.id === t.id ? { ...x, name, saved: Date.now() } : x))); setOpen(null) }
  return (
    <section className="card templates">
      <h2>Templates</h2>
      {list.map((t) => {
        const as = open !== 'new' && open?.id === t.id ? open.as : null
        return <div key={t.id} className="template">
          {as === 'rename' ? <Rename t={t} others={list.filter((x) => x.id !== t.id)} save={(n) => rename(t, n)} cancel={() => setOpen(null)} /> : (
            <div className="setting-row">
              <div><strong>{t.name}</strong><div className="muted small">{about(t)}</div></div>
              <div className="row tight">
                <button aria-expanded={as === 'use'} className={as === 'use' ? 'on' : ''} onClick={() => setOpen(as === 'use' ? null : { id: t.id, as: 'use' })}>Use</button>
                <button onClick={() => setOpen({ id: t.id, as: 'rename' })}>Rename</button>
                <button className="danger" onClick={() => void remove(t)}>Delete</button>
              </div>
            </div>
          )}
          {as === 'use' && <Use key={t.saved} t={t} {...p} done={() => setOpen(null)} />}
        </div>
      })}
      {open === 'new' ? <SaveNew groups={groups} save={save} cancel={() => setOpen(null)} />
        : <button className="mt" onClick={() => setOpen('new')}>+ Save these rules as a template</button>}
    </section>
  )
}

function Rename({ t, others, save, cancel }: { t: RuleTemplate; others: RuleTemplate[]; save: (name: string) => void; cancel: () => void }) {
  const [name, setName] = useState(t.name), taken = others.some((x) => sameName(name, x.name))
  return (
    <form className="row wrap template-form" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !taken) save(name.trim()) }}>
      <input autoFocus aria-label="Template name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="on" disabled={!name.trim() || taken}>Rename</button><button type="button" onClick={cancel}>Cancel</button>
      {taken && <span className="err small">Another template has this name.</span>}
    </form>
  )
}

function SaveNew({ groups, save, cancel }: { groups: { name: string; rules: string[] }[]; save: (name: string, rules: string[]) => void; cancel: () => void }) {
  const [name, setName] = useState(''), [off, setOff] = useState<string[]>([])
  const rules = groups.filter((g) => !off.includes(g.name)).flatMap((g) => g.rules)
  return (
    <form className="template-form" onSubmit={(e) => { e.preventDefault(); if (name.trim() && rules.length) save(name.trim(), rules) }}>
      <input autoFocus aria-label="Template name" placeholder="Name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="opt-chips" role="group" aria-label="Rules to save">
        {groups.map((g) => { const on = !off.includes(g.name); return <button key={g.name} type="button" className={`opt-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setOff(on ? [...off, g.name] : off.filter((x) => x !== g.name))}>{g.name}</button> })}
      </div>
      <div className="row tight"><button className="on" disabled={!name.trim() || !rules.length}>Save template</button><button type="button" onClick={cancel}>Cancel</button></div>
    </form>
  )
}

/** What a template would change here, each of which can be left out. */
function Use({ t, reg, st, locked, required, getsOwn, apply, done }: Props & { t: RuleTemplate; done: () => void }) {
  const [skip, setSkip] = useState<string[]>([]), [marks, setMarks] = useState(true)
  const use = useOf(t, st, reg, locked), rules = use.changes.filter((r) => !skip.includes(r))
  const theirs = required && t.required && applyRequired(t, required, use.known.filter((r) => !skip.includes(r)))
  const differs = !!theirs && (theirs.length !== required!.length || theirs.some((r) => !required!.includes(r))), marked = differs && marks
  const says = (r: string) => {
    const was = ruleText(r, st, reg), will = ruleText(r, use.next, reg)
    return was === undefined || was === will ? 'Details change' : <>{was} → <b>{will}</b></>
  }
  return (
    <div className="template-use">
      {use.changes.length === 0 ? !differs && <p className="muted">These rules are already the same.</p> : use.changes.map((r) => {
        const on = !skip.includes(r)
        return <div key={r} className="setting-row">
          <div><strong>{ruleName(r, reg)}</strong><div className="muted small">{says(r)}</div></div>
          <button type="button" className={`switch ${on ? 'on' : ''}`} aria-label={`Use ${ruleName(r, reg)}`} aria-pressed={on} onClick={() => setSkip(on ? [...skip, r] : skip.filter((x) => x !== r))}><span /></button>
        </div>
      })}
      {differs && <div className="setting-row">
        <strong>Require the same rules of players as when it was saved</strong>
        <button type="button" className={`switch ${marks ? 'on' : ''}`} aria-label="Require the same rules of players" aria-pressed={marks} onClick={() => setMarks(!marks)}><span /></button>
      </div>}
      {use.locked.length > 0 && <p className="muted small">Set by {reg.campaign?.name}, so they stay as they are: {use.locked.join(', ')}.</p>}
      {use.missing.length > 0 && <p className="muted small">Left out, as the homebrew they come from isn't here: {use.missing.join(', ')}.</p>}
      {getsOwn && rules.length > 0 && <p className="muted small">{getsOwn} gets custom rules in place of the general ones.</p>}
      <div className="row tight">
        <button className="on" disabled={!rules.length && !marked} onClick={() => { apply(applyTemplate(t, st, rules, reg), marked ? theirs : undefined); done() }}>Use these rules</button>
        <button onClick={done}>Cancel</button>
      </div>
    </div>
  )
}
