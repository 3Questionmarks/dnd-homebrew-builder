import { useMemo, useState } from 'react'
import { setCurrencies } from '../engine/coins'
import { homebrewEntries, withNeeds, type HomebrewEntry } from '../engine/homebrew'
import { buildRegistry, bookOffKey, isOff, type LocalFile } from '../engine/loader'
import { viewFor } from '../engine/settings'
import { asFile, FILE_LIMIT, readTemplate, templateFile } from '../engine/templateFile'
import { requiredRules, RULE_GROUPS, ruleName, rulesUnder } from '../engine/campaignRules'
import { addEntries, applyRequired, applyTemplate, homebrewUse, makeTemplate, useOf, type RuleTemplate, type TemplateHomebrew } from '../engine/templates'
import type { CharacterSettings, Registry } from '../engine/types'
import { download, setStored, uid, useStored } from '../state'
import { ask, tell } from './Ask'
import { KIND, replacesCore } from './homebrewKinds'
import { ruleText } from './ruleText'
import { sameName } from './sameName'
import { useTask } from './useTask'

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
  /** editing a campaign: adds homebrew to it, as its DM */
  addToCampaign?: (entries: TemplateHomebrew[]) => Promise<void>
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
    const n = t.homebrew?.length ?? 0
    return [has.length === groups.length ? 'All rules' : has.map((g) => g.name).join(', '), n > 0 && `${n} homebrew ${n === 1 ? 'entry' : 'entries'}`].filter(Boolean).join(' · ')
  }
  /** Whether there's room for it. Templates share the space an account has online with homebrew. */
  const fits = (t: RuleTemplate) => {
    if (JSON.stringify([...list.filter((x) => x.id !== t.id), t]).length <= FILE_LIMIT) return true
    void tell("There isn't room for this template", <p>Templates can take up 1 MB altogether. Delete one, or save this one with less homebrew.</p>)
    return false
  }
  const save = async (name: string, rules: string[], homebrew: HomebrewEntry[]) => {
    const old = list.find((t) => sameName(name, t.name))
    if (old && !await ask({ title: `Replace ${old.name}?`, yes: 'Replace', danger: true, body: <p>What's saved in it now is lost. Characters and campaigns that used it don't change.</p> })) return
    const made = makeTemplate(old?.id ?? uid(), name, st, rules, reg, required, homebrew)
    if (!fits(made)) return
    setList((l) => (l.some((t) => t.id === made.id) ? l.map((t) => (t.id === made.id ? made : t)) : [...l, made]))
    setOpen(null)
  }
  const remove = async (t: RuleTemplate) => {
    if (!await ask({ title: `Delete ${t.name}?`, yes: 'Delete template', danger: true, body: <p>This can't be undone. Characters and campaigns that used it keep their rules.</p> })) return
    setList((l) => l.filter((x) => x.id !== t.id)); setOpen(null)
  }
  const load = async (file: File) => {
    try {
      if (file.size > FILE_LIMIT * 4) throw new Error('This file is too big to be a template.')
      const { template, left } = readTemplate(await file.text(), reg)
      setCurrencies(st.currencyDefs, st.currencyLook) // checking it worked out characters with the usual coins
      let name = template.name
      for (let n = 2; list.some((t) => sameName(name, t.name)); n++) name = `${template.name.slice(0, 54)} (${n})`
      const made = { ...template, name, id: uid(), saved: Date.now() }
      if (!fits(made)) return
      setList((l) => [...l, made]); setOpen({ id: made.id, as: 'use' })
      if (left.length) void tell(`Part of ${name} was left out`, <p>These couldn't be read, or would stop the app from working: {left.slice(0, 20).join(', ')}{left.length > 20 && ` and ${left.length - 20} more`}.</p>)
    } catch (e) { void tell("That file couldn't be imported", <p>{(e as Error).message}</p>) }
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
                <button onClick={() => download(`${t.name.replace(/[\\/:*?"<>|]/g, '-')}.template.json`, templateFile(t))}>Download</button>
                <button onClick={() => setOpen({ id: t.id, as: 'rename' })}>Rename</button>
                <button className="danger" onClick={() => void remove(t)}>Delete</button>
              </div>
            </div>
          )}
          {as === 'use' && <Use key={t.saved} t={t} {...p} done={() => setOpen(null)} />}
        </div>
      })}
      {open === 'new' ? <SaveNew groups={groups} homebrew={homebrewEntries(reg.local ?? [])} off={st.homebrewOff} save={save} cancel={() => setOpen(null)} />
        : <div className="row wrap mt">
          <button onClick={() => setOpen('new')}>+ Save these rules as a template</button>
          <label className="button-like">Import a template<input type="file" accept=".json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f) }} /></label>
        </div>}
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

function SaveNew({ groups, homebrew, off: switchedOff, save, cancel }: { groups: { name: string; rules: string[] }[]; homebrew: HomebrewEntry[]; /** homebrew that isn't in use */ off: string[]
  save: (name: string, rules: string[], homebrew: HomebrewEntry[]) => void; cancel: () => void }) {
  const [name, setName] = useState(''), [off, setOff] = useState<string[]>([])
  // everything in use goes along until it's left out
  const [without, setWithout] = useState<string[]>(() => { const set = new Set(switchedOff); return homebrew.filter((e) => isOff(set, '', e.key) || (!!e.book && set.has(bookOffKey(e.book)))).map((e) => e.key) })
  // what's taken brings along what it needs
  const rules = groups.filter((g) => !off.includes(g.name)).flatMap((g) => g.rules), taken = withNeeds(homebrew.filter((e) => !without.includes(e.key)), homebrew)
  const chip = (key: string, label: string, list: string[], set: (l: string[]) => void, title?: string) => {
    const on = !list.includes(key)
    return <button key={key} type="button" title={title} className={`opt-chip ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set(on ? [...list, key] : list.filter((x) => x !== key))}>{label}</button>
  }
  return (
    <form className="template-form" onSubmit={(e) => { e.preventDefault(); if (name.trim() && (rules.length || taken.length)) save(name.trim(), rules, taken) }}>
      <input autoFocus aria-label="Template name" placeholder="Name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      {homebrew.length > 0 && <strong>Rules</strong>}
      <div className="opt-chips" role="group" aria-label="Rules to save">{groups.map((g) => chip(g.name, g.name === 'Homebrew' ? 'Homebrew in use' : g.name, off, setOff))}</div>
      {homebrew.length > 0 && <>
        <div className="row wrap"><strong>Homebrew to include</strong><span className="muted small">{taken.length} of {homebrew.length}</span>
          <button type="button" onClick={() => setWithout([])}>All</button><button type="button" onClick={() => setWithout(homebrew.map((e) => e.key))}>None</button></div>
        <div className="opt-chips template-hb" role="group" aria-label="Homebrew to include">{homebrew.map((e) => chip(e.key, e.name, without.filter((k) => !taken.some((t) => t.key === k)), setWithout, KIND[e.kind]))}</div>
      </>}
      <div className="row tight"><button className="on" disabled={!name.trim() || (!rules.length && !taken.length)}>Save template</button><button type="button" onClick={cancel}>Cancel</button></div>
    </form>
  )
}

/** What a template would change here, each of which can be left out. */
function Use({ t, reg, st, locked, required, getsOwn, addToCampaign, apply, done }: Props & { t: RuleTemplate; done: () => void }) {
  const task = useTask(), [skip, setSkip] = useState<string[]>([]), [marks, setMarks] = useState(true)
  const [files] = useStored<LocalFile[]>('homebrew', [])
  // a character in a campaign uses the campaign's homebrew, so what's added to the player's own has to be approved there first
  const inCampaign = !addToCampaign && reg.campaign?.name, there = addToCampaign ? reg.local ?? [] : files
  const homebrew = useMemo(() => homebrewUse(t, there), [t, there]), fresh = homebrew.filter((h) => h.state !== 'same')
  const errors = useMemo(() => {
    const out: Record<string, string[]> = {}
    if (!t.homebrew?.length) return out
    for (const e of buildRegistry([...there, ...t.homebrew.map(asFile)]).errors) (out[e.file.replace(/^local:(.*)\.yaml$/, '$1')] ??= []).push(e.message)
    return out
  }, [t, there])
  // replacing something, or adding what has a mistake in it, takes a press
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const adding = (h: (typeof homebrew)[number]) => picked[h.entry.key] ?? (h.state === 'new' && !errors[h.entry.key])
  const entries = fresh.filter(adding).map((h) => h.entry), added = JSON.stringify(entries.map((e) => e.key))
  // the rules that come with the homebrew can be set along with it
  const after = useMemo(() => {
    if (inCampaign || !entries.length) return reg
    try { return viewFor({ ...reg, ...buildRegistry([...(reg.local ?? []), ...entries.map(asFile)]) }, st) } catch { return reg }
  }, [reg, st, inCampaign, added]) // eslint-disable-line react-hooks/exhaustive-deps
  const use = useOf(t, st, after, locked), rules = use.changes.filter((r) => !skip.includes(r))
  const theirs = required && t.required && requiredRules(applyRequired(t, required, use.known.filter((r) => !skip.includes(r))), reg)
  const differs = !!theirs && (theirs.length !== required!.length || theirs.some((r) => !required!.includes(r))), marked = differs && marks
  const says = (r: string) => {
    const was = ruleText(r, use.now, after), will = ruleText(r, use.next, after)
    return was === undefined || was === will ? 'Details change' : <>{was} → <b>{will}</b></>
  }
  const go = () => void task.run(async () => {
    if (entries.length) {
      if (addToCampaign) await addToCampaign(entries)
      else if (!setStored<LocalFile[]>('homebrew', (fs) => addEntries(fs, t.name, entries), [])) throw new Error("This browser's storage is full, so the homebrew wasn't added.")
    }
    if (rules.length || marked) apply(applyTemplate(t, st, rules, after), marked ? theirs : undefined)
    done()
  })
  const whose = addToCampaign ? 'everyone in the campaign' : 'all your characters'
  return (
    <div className="template-use">
      {!use.changes.length && !differs && !fresh.length && <p className="muted">{Object.keys(t.rules).length ? 'These rules are already the same.' : 'You already have everything in it.'}</p>}
      {fresh.length > 0 && <>
        <h3>Homebrew</h3>
        {fresh.map((h) => {
          const e = h.entry, on = adding(h)
          return <div key={e.key} className="setting-row">
            <div className="grow"><strong>{e.name}</strong>{e.kind !== 'rules' && <span className="muted small"> {KIND[e.kind]}</span>}
              {h.state === 'differs' && <p className="warn-text small">{addToCampaign ? "The campaign has a different version, which this replaces." : "You have a different version. This one is used instead of yours, which stays in its file."}</p>}
              {e.kind === 'rules' && <p className="warn-text small">This changes the core rules for {whose}.</p>}
              {replacesCore(e) && <p className="warn-text small">This replaces the app's own version for {whose}.</p>}
              {errors[e.key]?.map((m) => <p key={m} className="err small">It has a mistake in it: {m}</p>)}
              <details><summary>What's in it</summary><pre className="hb-text">{e.text}</pre></details></div>
            <button type="button" className={`switch ${on ? 'on' : ''}`} aria-label={`Add ${e.name}`} aria-pressed={on} onClick={() => setPicked({ ...picked, [e.key]: !on })}><span /></button>
          </div>
        })}
        {use.changes.length > 0 && <h3>Rules</h3>}
      </>}
      {use.changes.map((r) => {
        const on = !skip.includes(r)
        return <div key={r} className="setting-row">
          <div><strong>{ruleName(r, after)}</strong><div className="muted small">{says(r)}</div></div>
          <button type="button" className={`switch ${on ? 'on' : ''}`} aria-label={`Use ${ruleName(r, after)}`} aria-pressed={on} onClick={() => setSkip(on ? [...skip, r] : skip.filter((x) => x !== r))}><span /></button>
        </div>
      })}
      {differs && <div className="setting-row">
        <strong>Require the same rules of players as when it was saved</strong>
        <button type="button" className={`switch ${marks ? 'on' : ''}`} aria-label="Require the same rules of players" aria-pressed={marks} onClick={() => setMarks(!marks)}><span /></button>
      </div>}
      {use.locked.length > 0 && <p className="muted small">Set by {reg.campaign?.name}, so they stay as they are: {use.locked.join(', ')}.</p>}
      {use.missing.length > 0 && <p className="muted small">Left out, as the homebrew they come from isn't here: {use.missing.join(', ')}.</p>}
      {getsOwn && rules.length > 0 && <p className="muted small">{getsOwn} gets custom rules in place of the general ones.</p>}
      {entries.length > 0 && <p className="muted small">{addToCampaign ? 'The homebrew is added to the campaign straight away.' : inCampaign ? `The homebrew is added to your own straight away. To use it in ${inCampaign}, send it in from the campaign's Homebrew page for the DM to approve.` : 'The homebrew is added to your own straight away, for all your characters.'}</p>}
      {task.error && <p className="err" role="alert">{task.error}</p>}
      <div className="row tight">
        <button className="on" disabled={task.busy || (!rules.length && !marked && !entries.length)} onClick={go}>{task.busy ? 'Adding…' : rules.length || marked || !entries.length ? 'Use these rules' : 'Add the homebrew'}</button>
        <button disabled={task.busy} onClick={done}>Cancel</button>
      </div>
    </div>
  )
}
