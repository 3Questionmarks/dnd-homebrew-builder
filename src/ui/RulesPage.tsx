import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { parse } from 'yaml'
import { RULE_GROUPS, rulesIn } from '../engine/campaignRules'
import { describeFeature, languageName, statName } from '../engine/describe'
import { homebrewEntries, isHomebrew, type HomebrewEntry } from '../engine/homebrew'
import { buildRegistry, slug, type LocalFile } from '../engine/loader'
import { standardSettings } from '../engine/settings'
import { levelName } from '../engine/spells'
import { optionLists, takerName } from '../engine/optionLists'
import { optionsIn } from '../engine/compute'
import type { CreatureDef, BackgroundDef, Choice, ClassDef, FeatDef, Feature, OptionDef, GlossaryEntry, ItemDef, Registry, RuleOption, SpeciesDef, SpellDef, SubclassDef } from '../engine/types'
import { campaignRegistry, useCampaigns } from '../online/campaigns'
import { ItemDetails, ItemMeta } from './EquipmentTab'
import { categoryName, featType } from './FeatPicker'
import { Link } from './Link'
import { resolveBlock } from '../engine/extras'
import { StatBlock } from './extras/StatBlock'
import { className, kindText, timeOf } from './spells/show'
import { anchorOf, bookLabel, glossLink, refUrl, RichCtx, RichDoc, RichText } from './RichText'

export const SECTIONS = [
  { id: 'homebrew', name: 'Homebrew' }, { id: 'classes', name: 'Classes' }, { id: 'species', name: 'Species' }, { id: 'backgrounds', name: 'Backgrounds' },
  { id: 'feats', name: 'Feats' }, { id: 'spells', name: 'Spells' }, { id: 'creatures', name: 'Creatures' }, { id: 'equipment', name: 'Equipment' }, { id: 'magic-items', name: 'Magic items' },
  { id: 'glossary', name: 'Actions, conditions & terms' }, { id: 'options', name: 'Optional & house rules' },
] as const
type Section = (typeof SECTIONS)[number]['id']

type Any = (ClassDef | SubclassDef | SpeciesDef | BackgroundDef | FeatDef | OptionDef | ItemDef | CreatureDef | SpellDef | GlossaryEntry) & { source?: string }
interface Entry { key: string; kind: string; section: Section; name: string; def: Any; /** explained here in full, rather than linked to a book */ homebrew: boolean; /** the player's (or campaign's) own, not the app's */ own: boolean }

const KIND: Record<string, string> = { class: 'Class', subclass: 'Subclass', species: 'Species', background: 'Background', feat: 'Feat', option: 'Option', item: 'Item', spell: 'Spell', creature: 'Creature', glossary: 'Term' }
const isMagic = (it: ItemDef) => !!it.rarity || !!it.tags?.includes('magic')

function entriesOf(reg: Registry): Entry[] {
  const out: Entry[] = []
  const add = (kind: string, all: Record<string, Any>, section: (d: Any) => Section) => {
    for (const [id, def] of Object.entries(all)) out.push({ key: `${kind}:${id}`, kind, section: section(def), name: def.name, def, homebrew: isHomebrew(def, reg), own: !!def.source?.startsWith('Homebrew') })
  }
  add('class', reg.classes, () => 'classes'); add('subclass', reg.subclasses, () => 'classes'); add('species', reg.species, () => 'species')
  add('background', reg.backgrounds, () => 'backgrounds'); add('feat', reg.feats, () => 'feats'); add('option', reg.options, () => 'classes')
  add('spell', reg.spells, () => 'spells'); add('creature', Object.fromEntries(Object.entries(reg.creatures).filter(([, d]) => !d.spellOnly)), () => 'creatures'); add('item', reg.items, (d) => (isMagic(d as ItemDef) ? 'magic-items' : 'equipment')); add('glossary', reg.glossary, () => 'glossary')
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

/** Everything the app has: homebrew in full, and what's in the books as links to them. */
export function RulesPage({ reg: ownReg, homebrew, section, entry }: { reg: Registry; homebrew: LocalFile[]; section?: string; entry?: string }) {
  const { campaigns } = useCampaigns(), [from, setFrom] = useState(''), [find, setFind] = useState('')
  const campaign = campaigns.find((c) => c.id === from && c.full)
  const reg = campaign ? campaignRegistry(campaign) : ownReg
  const files = useMemo(() => (campaign ? campaign.full!.homebrew.filter((h) => h.approved).map((h) => ({ name: `${h.name}, by ${h.author}`, text: h.approved! })) : homebrew), [campaign, homebrew])
  const all = useMemo(() => entriesOf(reg), [reg]), own = useMemo(() => homebrewEntries(files), [files])
  // the player's changes to something from a book
  const changes = useMemo(() => new Map(own.filter((e) => /^\w+:patch-/.test(e.key)).map((e) => [e.key.replace(':patch-', ':'), e])), [own])
  const at = SECTIONS.find((s) => s.id === section), words = find.toLowerCase().split(/\s+/).filter(Boolean)
  const hits = words.length ? all.filter((e) => words.every((w) => e.name.toLowerCase().includes(w))) : []
  const count = (id: Section) => (id === 'homebrew' ? all.filter((e) => e.homebrew).length + own.filter((e) => e.kind === 'rules').length + changes.size : id === 'options' ? topOptions(reg).length : all.filter((e) => e.section === id).length)
  const ctx = useMemo(() => ({ reg, bookText: true }), [reg])
  return (
    <RichCtx.Provider value={ctx}>
      <div className="rules-page">
        <aside>
          <h1><Link to={['rules']}>Rules</Link></h1>
          <input type="search" aria-label="Search the rules" placeholder="Search everything" value={find} onChange={(e) => setFind(e.target.value)} />
          {campaigns.some((c) => c.full) && <label>Show the content of<select value={campaign ? from : ''} onChange={(e) => setFrom(e.target.value)}><option value="">My own characters</option>{campaigns.filter((c) => c.full).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
          <nav aria-label="Rules sections">{SECTIONS.map((s) => <Link key={s.id} to={['rules', s.id]} current={!words.length && at?.id === s.id} onGo={() => setFind('')}><span>{s.name}</span><small>{count(s.id)}</small></Link>)}</nav>
        </aside>
        <div>
          {words.length > 0 ? <section className="card"><h2>Found {hits.length}</h2>{hits.length ? <List entries={hits.slice(0, 200)} kinds changes={changes} reg={reg} /> : <p className="muted">Nothing has that in its name.</p>}{hits.length > 200 && <p className="muted">Showing the first 200. Type more to narrow it down.</p>}</section>
            : !at ? <Overview count={count} reg={reg} />
            : at.id === 'options' ? <Options reg={reg} />
            : at.id === 'homebrew' ? <HomebrewSection key={entry} reg={reg} all={all} own={own} changes={changes} open={entry} campaign={campaign?.name} />
            : <SectionList section={at.id} name={at.name} all={all.filter((e) => e.section === at.id)} changes={changes} reg={reg} />}
        </div>
      </div>
    </RichCtx.Provider>
  )
}

function Overview({ count, reg }: { count: (id: Section) => number; reg: Registry }) {
  return (
    <>
      <section className="card">
        <h2>What's in the app</h2>
        <p>Homebrew is explained here in full. Anything from a published book is listed with a link to its page on D&D Beyond, where you need to have the book.</p>
        <div className="home-tiles">{SECTIONS.map((s) => <Link key={s.id} to={['rules', s.id]} className={`card ${s.id === 'homebrew' ? 'hb' : ''}`}><strong>{s.name}</strong><span>{count(s.id)}</span></Link>)}</div>
      </section>
      <section className="card">
        <h2>The books</h2>
        <ul className="join-notes">{(reg.rules.books ?? []).filter((b) => b.url).map((b) => <li key={b.name}><a href={b.url} target="_blank" rel="noreferrer">{b.name} on D&D Beyond ↗</a></li>)}</ul>
      </section>
    </>
  )
}

// ---------- lists ----------

const bookUrl = (e: Entry, reg: Registry) => {
  const link = e.kind === 'glossary' ? glossLink(e.def as GlossaryEntry) : e.def.link === 'magic-items-a-z' ? `${e.def.link}#${anchorOf(e.name)}` : e.def.link
  return refUrl(reg, e.def.book, link) ?? reg.rules.books?.find((b) => b.name === e.def.book)?.url
}

function List({ entries, kinds, changes, reg }: { entries: Entry[]; kinds?: boolean; changes: Map<string, HomebrewEntry>; reg: Registry }) {
  return (
    <ul className="rules-list">{entries.map((e) => {
      const url = bookUrl(e, reg), page = e.def.page
      return (
        <li key={e.key}>
          <span className="rl-name">{e.homebrew ? <Link to={['rules', 'homebrew', e.key]}>{e.name}</Link> : <a href={url} target="_blank" rel="noreferrer" title={`Open in ${e.def.book} on D&D Beyond`}>{e.name}</a>}
            {' '}{kinds ? <small className="muted">{KIND[e.kind]}</small> : e.kind === 'item' ? <ItemMeta it={e.def as ItemDef} /> : e.kind === 'feat' && (e.def as FeatDef).category ? <small className="muted">{categoryName((e.def as FeatDef).category!)}</small> : null}</span>
          <span className="rl-from">{changes.has(e.key) && <Link to={['rules', 'homebrew', e.key]} className="hb-tag">Changed</Link>}
            {e.homebrew ? <span className="hb-tag">Homebrew</span> : <small className="muted">{bookLabel(reg, e.def.book)}{page ? ` p. ${page}` : ''} ↗</small>}</span>
        </li>
      )
    })}</ul>
  )
}

function SectionList({ section, name, all, changes, reg }: { section: Section; name: string; all: Entry[]; changes: Map<string, HomebrewEntry>; reg: Registry }) {
  const groups: [string, Entry[]][] = section === 'classes'
    ? [...all.filter((e) => e.kind === 'class').map((c): [string, Entry[]] => [c.name, [c, ...all.filter((s) => s.kind === 'subclass' && (s.def as SubclassDef).class === c.def.id)]]),
      ...optionLists(reg).map((l): [string, Entry[]] => [l.name, all.filter((e) => e.kind === 'option' && (e.def as OptionDef).list === l.id)])].filter(([, l]) => l.length)
    : section === 'spells' ? [...new Set(all.map((e) => (e.def as SpellDef).level))].sort((a, b) => a - b).map((l) => [l ? levelName(l) : 'Cantrips', all.filter((e) => (e.def as SpellDef).level === l)])
    : section === 'glossary' ? [...new Set(all.map((e) => (e.def as GlossaryEntry).category))].map((k) => [`${k[0].toUpperCase()}${k.slice(1)}s`, all.filter((e) => (e.def as GlossaryEntry).category === k)])
    : [['', all]]
  return (
    <section className="card">
      <h2>{name}</h2>
      {all.length === 0 && <p className="muted">None yet.</p>}
      {groups.map(([g, list]) => <div key={g}>{g && <h3>{g}</h3>}<List entries={list} changes={changes} reg={reg} /></div>)}
    </section>
  )
}

// ---------- homebrew, in full ----------

function HomebrewSection({ reg, all, own, changes, open, campaign }: { reg: Registry; all: Entry[]; own: HomebrewEntry[]; changes: Map<string, HomebrewEntry>; open?: string; campaign?: string }) {
  const fileOf = new Map(own.map((e) => [e.key, e.file])), rules = own.filter((e) => e.kind === 'rules')
  const mine = all.filter((e) => e.own)
  const patched = [...changes].flatMap(([key, e]) => { const was = all.find((x) => x.key === key); return was ? [{ key, e, was }] : [] })
  return (
    <>
      <section className="card">
        <h2>{campaign ? `Homebrew in ${campaign}` : 'Your homebrew'}</h2>
        {!mine.length && !rules.length && !patched.length && <p className="muted">{campaign ? 'The DM hasn\'t approved any yet.' : <>None yet. Make some on the <Link to={['homebrew']}>Homebrew page</Link>, and it's explained here.</>}</p>}
        {rules.map((e) => <Fold key={e.key} id={e.key} open={open === e.key} name={e.name} what={`Core rules · ${e.file}`}><CoreRules text={e.text} reg={reg} /></Fold>)}
        {patched.map(({ key, e, was }) => <Fold key={key} id={key} open={open === key} name={was.name} what={`Changes to a ${KIND[was.kind].toLowerCase()} · ${e.file}`}><Changed e={e} was={was} reg={reg} /></Fold>)}
        {mine.filter((e) => !changes.has(e.key)).map((e) => <Fold key={e.key} id={e.key} open={open === e.key} name={e.name} what={[KIND[e.kind], fileOf.get(e.kind === 'glossary' ? e.key.replace(/^glossary:(.*?):/, 'glossary:$1-') : e.key)].filter(Boolean).join(' · ')}><Detail e={e} reg={reg} /></Fold>)}
      </section>
      <AppHomebrew reg={reg} all={all} open={open} />
    </>
  )
}

/** The house rules and homebrew that come with the app, in full. */
function AppHomebrew({ reg, all, open }: { reg: Registry; all: Entry[]; open?: string }) {
  const builtIn = all.filter((e) => e.homebrew && !e.own), rules = topOptions(reg).filter(([, o]) => saysHomebrew(o))
  const groups = [...new Set(builtIn.map(groupOf))]
  return (
    <>
      <section className="card">
        <h2>Homebrew that comes with the app</h2>
        {rules.length > 0 && <details className="rules-group" open={open?.startsWith('rules:')}><summary>Rules <small className="muted">{rules.length}</small></summary>
          <p className="muted small">Switch them on under <Link to={['settings', 'rules']}>Settings → General rules</Link>, or for one character under Build → Rules.</p>
          {rules.map(([, o, more]) => <Fold key={o.id} id={`rules:${o.id}`} open={open === `rules:${o.id}`} name={o.name} what="Rule"><Option o={o} more={more} homebrewOnly /></Fold>)}</details>}
        {groups.map((g) => { const list = builtIn.filter((e) => groupOf(e) === g); return (
          <details key={g} className="rules-group" open={list.some((e) => e.key === open)}><summary>{g} <small className="muted">{list.length}</small></summary>
            {list.map((e) => <Fold key={e.key} id={e.key} open={open === e.key} name={e.name} what={KIND[e.kind]}><Detail e={e} reg={reg} /></Fold>)}</details>) })}
        {!rules.length && !groups.length && <p className="muted">None.</p>}
      </section>
    </>
  )
}
const groupOf = (e: Entry) => (e.kind === 'item' ? ((e.def as ItemDef).food !== undefined ? 'Food & drink' : (e.def as ItemDef).tags?.includes('generic') ? 'Generic forms' : 'Items') : KIND[e.kind])
/** The house rules and homebrew that come with the app, by group: how many, and a few names */
export function appHomebrewGroups(reg: Registry): { name: string; n: number; some: { key: string; name: string }[] }[] {
  const rules = topOptions(reg).filter(([, o]) => saysHomebrew(o)).map(([, o]) => ({ key: `rules:${o.id}`, name: o.name })), built = entriesOf(reg).filter((e) => e.homebrew && !e.own)
  return [{ name: 'Rules', n: rules.length, some: rules }, ...[...new Set(built.map(groupOf))].map((g) => { const l = built.filter((e) => groupOf(e) === g); return { name: g, n: l.length, some: l.map((e) => ({ key: e.key, name: e.name })) } })].filter((g) => g.n)
}

/** One thing, opened to read it. */
function Fold({ id, name, what, open, children }: { id: string; name: string; what: string; open: boolean; children: ReactNode }) {
  const [on, setOn] = useState(open), box = useRef<HTMLDetailsElement>(null)
  useEffect(() => { if (open) box.current?.scrollIntoView({ block: 'center' }) }, [open])
  return <details ref={box} className="rules-fold" open={on} onToggle={(e) => { if (e.target === e.currentTarget) setOn(e.currentTarget.open) }} data-key={id}><summary><strong>{name}</strong><small className="muted">{what}</small></summary>{on && <div className="rules-body">{children}</div>}</details>
}

function Facts({ list }: { list: [string, ReactNode][] }) {
  const shown = list.filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== false)
  return shown.length ? <dl className="rules-facts">{shown.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null
}
const feet = (o?: Record<string, unknown>) => Object.entries(o ?? {}).map(([k, v]) => `${k} ${v}${typeof v === 'number' ? ' ft' : ''}`).join(', ')

/** A spell's facts and text, as the Rules page has them. */
export function SpellInfo({ s, reg }: { s: SpellDef; reg: Registry }) {
  const about = <div className="entry-desc"><RichDoc text={s.description} /></div>
  return <><Facts list={[['', kindText(s)], ['Casting time', s.time && timeOf(s) + (s.ritual ? ' or Ritual' : '')], ['Range', s.range], ['Area', s.area], ['Components', s.components?.split('').join(', ')], ['Material', s.material], ['Duration', s.duration && `${s.concentration ? 'Concentration, ' : ''}${s.duration}`], ['Classes', s.classes?.map((c) => className(reg, c)).join(', ')]]} />{about}</>
}

function Detail({ e, reg }: { e: Entry; reg: Registry }) {
  if (e.kind === 'item') return <ItemDetails item={e.def as ItemDef} />
  const about = <div className="entry-desc"><RichDoc text={e.def.description} /></div>
  const ability = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id
  if (e.kind === 'glossary') return about
  if (e.kind === 'creature') { const d = e.def as CreatureDef; return <>{about}{d.forms ? d.forms.map((f) => <div key={f.name}><h4>{f.name}</h4><StatBlock b={resolveBlock(d, f.name)} reg={reg} /></div>) : <StatBlock b={resolveBlock(d)} reg={reg} />}</> }
  if (e.kind === 'spell') return <SpellInfo s={e.def as SpellDef} reg={reg} />
  if (e.kind === 'class') {
    const c = e.def as ClassDef, subs = Object.values(reg.subclasses).filter((s) => s.class === c.id)
    return <>{about}<Facts list={[['Hit die', `d${c.hitDie}`], ['Primary ability', c.multiclass?.abilities?.map((any) => any.map(ability).join(' or ')).join(' and ')], ['Saving throws', c.savingThrows?.map(ability).join(', ')], [c.subclassLabel ?? 'Subclass', `Level ${c.subclassLevel ?? 3}${subs.length ? `: ${subs.map((s) => s.name).join(', ')}` : ''}`]]} /><Features list={c.features} reg={reg} levels /></>
  }
  if (e.kind === 'subclass') { const s = e.def as SubclassDef; return <>{about}<Facts list={[['Class', reg.classes[s.class]?.name ?? s.class]]} /><Features list={s.features} reg={reg} levels /></> }
  if (e.kind === 'species') {
    const s = e.def as SpeciesDef
    return <>{about}<Facts list={[['Type', s.creatureType], ['Size', [s.size, s.sizeNote].filter(Boolean).join(', ')], ['Speed', s.speed && `${s.speed} ft`], ['Other speeds', feet(s.speeds)], ['Senses', feet(s.senses)], ['Languages', s.languages?.map((l) => languageName(l, reg)).join(', ')], ...Object.entries(s.details ?? {})]} /><Features list={s.features} reg={reg} />{s.lore && <><h4>Lore</h4><RichDoc text={s.lore} /></>}</>
  }
  if (e.kind === 'feat' || e.kind === 'option') {
    // as a book has it: the prerequisite, what kind it is, then its text
    const f = e.def as FeatDef, o = e.def as OptionDef, type = featType(f, reg)
    return <><div className="feat-detail">
      {f.prerequisite && <div className="feat-prereq lined"><strong>Prerequisite:</strong> {f.prerequisite}</div>}
      {o.for?.length ? <div className="feat-prereq lined"><strong>Only for:</strong> {o.for.map((k) => takerName(reg, k)).join(', ')}</div> : null}
      {type && <div className="feat-type">{type}</div>}</div>
      {about}<Facts list={[['Repeatable', f.repeatable && (f.differentChoices ? 'Yes, with different choices each time' : 'Yes')]]} /><Features list={f.features} reg={reg} /></>
  }
  const b = e.def as BackgroundDef
  return <>{about}<Features list={b.features} reg={reg} /><Facts list={(b.startingEquipment ?? []).map((o): [string, ReactNode] => [`Equipment ${o.label}`, [...(o.items ?? []).map((i) => (typeof i === 'string' ? i : `${i.qty ?? 1} ${i.item}`)), o.gold !== undefined && `${o.gold} GP`, o.description].filter(Boolean).join(', ')])} /></>
}

function Features({ list = [], reg, levels }: { list?: Feature[]; reg: Registry; levels?: boolean }) {
  return <>{[...list].filter((f) => !f.hidden).sort((a, b) => (levels ? (a.level ?? 1) - (b.level ?? 1) : 0)).map((f, i) => {
    const grants = describeFeature(f, reg)
    return (
      <div key={f.id ?? `${f.name}${i}`} className="rules-feature">
        <h4>{(levels || f.level) && <span className="lv">Level {f.level ?? 1}</span>} {f.name}</h4>
        <RichDoc text={f.description} />
        {grants.length > 0 && <div className="opt-grants">{grants.map((g, j) => <span key={j} className="pill"><RichText text={g} /></span>)}</div>}
        {f.choices?.map((c) => <Choose key={c.id} c={c} reg={reg} />)}
      </div>
    )
  })}</>
}

function Choose({ c, reg }: { c: Choice; reg: Registry }) {
  const n = c.choose ?? 1, names = c.from === 'skills' ? (c.filter ?? []).map((id) => statName(`skill.${id}`, reg)) : c.from === 'abilities' ? (c.filter ?? []).map((id) => statName(`mod.${id}`, reg).replace(/ modifier$/, '')) : c.filter ?? []
  return (
    <div className="rules-choice">
      <strong>{c.name ?? 'Choose'}: pick {n}{c.from ? ` ${names.length ? `of ${names.join(', ')}` : `from ${c.from}`}` : ''}</strong>
      {c.options && <ul className="join-notes">{c.options.map((o) => <li key={o.id ?? o.name}><b>{o.name}</b>{o.description && <> · <RichText text={o.description} /></>}</li>)}</ul>}
      {c.from === 'options' && <ul className="join-notes">{optionsIn(c, reg).filter((o) => !o.switchedOff).map((o) => <li key={o.id}><Link to={['rules', 'classes', `option:${o.id}`]}><b>{o.name}</b></Link>{o.for?.length ? <small className="muted"> ({o.for.map((k) => takerName(reg, k)).join(', ')} only)</small> : null}{o.description && <> · <RichText text={o.description} /></>}</li>)}</ul>}
    </div>
  )
}

const core = () => (coreReg ??= buildRegistry())
let coreReg: Registry | undefined

/** What a `kind: rules` entry changes: each formula beside the app's own. */
function CoreRules({ text, reg }: { text: string; reg: Registry }) {
  const d = parse(text) as Record<string, unknown>, formulas = Object.entries((d.formulas ?? {}) as Record<string, string | number>)
  const rest = Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'kind' && k !== 'formulas' && k !== 'options'))
  const options = Array.isArray(d.options) ? (d.options as RuleOption[]) : []
  return (
    <>
      {formulas.length > 0 && <table className="rules-formulas"><thead><tr><th>Formula</th><th>Homebrew</th><th>Normally</th></tr></thead><tbody>{formulas.map(([k, v]) => <tr key={k}><td>{k.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase())}{reg.rules.formulas[k] !== v && <small className="muted"> (a later file changes it again)</small>}</td><td><code>{String(v)}</code></td><td><code>{String(core().rules.formulas[k] ?? 'new')}</code></td></tr>)}</tbody></table>}
      {options.map((o) => <div key={o.id} className="rules-feature"><h4>{o.name}</h4><Option o={o} more={[]} /></div>)}
      {Object.keys(rest).length > 0 && <Raw text={text} />}
    </>
  )
}

/** Only what the homebrew changes; the rest is still as in the book. */
function Changed({ e, was, reg }: { e: HomebrewEntry; was: Entry; reg: Registry }) {
  const { kind: _k, patch: _p, book: _b, ...fields } = parse(e.text) as Record<string, unknown>
  void _k; void _p; void _b
  const url = bookUrl(was, reg), plain = Object.entries(fields).filter(([k, v]) => !['description', 'lore', 'features'].includes(k) && typeof v !== 'object')
  return (
    <>
      {url && <p className="muted small">Everything not listed here is as in D&D 2024: <a href={url} target="_blank" rel="noreferrer">{was.name} on D&D Beyond ↗</a></p>}
      <Facts list={plain.map(([k, v]) => [k.replace(/([A-Z])/g, ' $1').replace(/^./, (x) => x.toUpperCase()), String(v)])} />
      {typeof fields.description === 'string' && <RichDoc text={fields.description} />}
      {typeof fields.lore === 'string' && <><h4>Lore</h4><RichDoc text={fields.lore} /></>}
      {Array.isArray(fields.features) && <Features list={fields.features as Feature[]} reg={reg} levels={was.kind.endsWith('class')} />}
      <Raw text={e.text} />
    </>
  )
}
const Raw = ({ text }: { text: string }) => <details><summary>As it's written in the file</summary><pre className="hb-text">{text}</pre></details>

// ---------- optional and house rules ----------

const HB = /homebrew/i
const saysHomebrew = (o: RuleOption) => HB.test(`${o.name} ${o.description ?? ''} ${(o.values ?? []).map((v) => `${v.name} ${v.description ?? ''}`).join(' ')}`)
/** Each rule the app has a setting for, with the settings that depend on it. */
function topOptions(reg: Registry): [group: string, option: RuleOption, more: RuleOption[]][] {
  return RULE_GROUPS.flatMap((g) => g.cards.flatMap(([id, title]) => rulesIn(id, reg).map(([, os]): [string, RuleOption, RuleOption[]] => {
    const top = os.find((o) => !o.showIf) ?? os[0]
    return [title, top, os.filter((o) => o !== top)]
  })))
}

function Option({ o, more, homebrewOnly }: { o: RuleOption; more: RuleOption[]; homebrewOnly?: boolean }) {
  // when only some of its choices are homebrew, the homebrew list shows those
  const some = (o.values ?? []).filter((v) => HB.test(`${v.name} ${v.description ?? ''}`)), values = homebrewOnly && some.length ? some : o.values ?? []
  const parts = more.filter((m) => !homebrewOnly || !some.length || Object.entries(m.showIf ?? {}).every(([k, v]) => k !== o.id || [v].flat().some((x) => some.some((s) => s.id === x))))
  return (
    <>
      <RichDoc text={o.description} />
      {values.length > 0 && <ul className="join-notes">{values.map((v) => <li key={v.id}><b>{v.name}</b>{v.description && <> · <RichText text={v.description} /></>}</li>)}</ul>}
      {parts.length > 0 && <details><summary>{parts.length} setting{parts.length === 1 ? '' : 's'} to adjust it</summary><ul className="join-notes">{parts.map((m) => <li key={m.id}><b>{m.name}</b>{m.description && <> · <RichText text={m.description} /></>}</li>)}</ul></details>}
    </>
  )
}

function Options({ reg }: { reg: Registry }) {
  const list = topOptions(reg), st = standardSettings(reg)
  const say = (o: RuleOption) => { const v = st.options[o.id]; return o.type === 'select' ? o.values?.find((x) => x.id === v)?.name ?? '' : typeof v === 'boolean' ? (v ? 'On' : 'Off') : v === null ? (o.default != null && o.placeholder) || 'As in D&D 2024' : String(v) }
  return (
    <section className="card">
      <h2>Optional & house rules</h2>
      <p className="muted">Change them under <Link to={['settings', 'rules']}>Settings → General rules</Link>, or for one character under Build → Rules.</p>
      {[...new Set(list.map(([g]) => g))].map((g) => <div key={g}><h3>{g}</h3>{list.filter(([x]) => x === g).map(([, o, more]) => (
        <Fold key={slug(o.id)} id={o.id} open={false} name={o.name} what={say(o)}><Option o={o} more={more} /></Fold>
      ))}</div>)}
    </section>
  )
}
