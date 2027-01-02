import { SpellEditor } from './brew/SpellEditor'
import { emptySpell, spellOf } from '../engine/brew/spell'
import { useEffect, useMemo, useRef, useState } from 'react'
import { parseAllDocuments, parseDocument, stringify } from 'yaml'
import { homebrewEntries, withBook, withBookRenamed, type HomebrewEntry } from '../engine/homebrew'
import { slug, type LocalFile } from '../engine/loader'
import { bookIn } from '../engine/brew/book'
import { BookEditor } from './brew/BookEditor'
import { NewStart, type Begin } from './brew/NewStart'
import { markUse } from '../engine/marks'
import type { Registry } from '../engine/types'
import { download } from '../state'
import { ask } from './Ask'
import { BackgroundEditor } from './brew/BackgroundEditor'
import { SpeciesEditor } from './brew/SpeciesEditor'
import { emptySpecies, speciesOf } from '../engine/brew/species'
import { bgOf, emptyBackground } from '../engine/brew/background'
import { EffectEditor } from './brew/EffectEditor'
import { FeatEditor } from './brew/FeatEditor'
import { effectIn } from '../engine/effectDoc'
import { TooltipEditor } from './brew/TooltipEditor'
import { ExportPicker, ImportPreview } from './brew/Transfer'
import { Icon, type IconName } from './Icon'
import { KIND, kindName, replacesCore } from './homebrewKinds'
import { Link } from './Link'
import { go } from '../route'
import { appHomebrewGroups } from './RulesPage'
import { useSelected } from './useSelected'

/** What each kind starts as, written by hand. */
export const TEMPLATES: Record<string, string> = {
  class: `kind: class\nname: My Class\nhitDie: 8\nsavingThrows: [dex, wis]\nfeatures:\n  - level: 1\n    name: First Feature\n    description: What it does.\n`,
  subclass: `kind: subclass\nclass: fighter\nname: Rune Knight\nfeatures:\n  - level: 3\n    name: Giant's Might\n    description: Bonus action to become Large; extra 1d6 damage once per turn.\n    effects:\n      - resource: { name: Giant's Might, max: prof, reset: long rest }\n`,
  species: `kind: species\nname: My Species\nsize: Medium\nspeed: 30\nfeatures:\n  - name: A Trait\n    description: What it does.\n`,
  background: `kind: background\nname: My Background\nfeatures:\n  - name: Skill Proficiencies\n    effects: [{ proficiency: [skill.insight, skill.religion] }]\n`,
  item: `kind: item\nname: My Item\ntype: wondrous\nrarity: uncommon\ndescription: What it does.\n`,
  spell: `kind: spell\nname: My Spell\nlevel: 1\nschool: evocation\nclasses: [wizard]\ntime: action\nrange: 60 feet\ncomponents: VS\nduration: Instantaneous\ndescription: What it does.\n`,
  creature: `kind: creature\nname: My Creature\nsize: Medium\ntype: Beast\nac: 12\nhp: 11\nspeed: 30 ft.\nscores: {str: 12, dex: 14, con: 12, int: 2, wis: 12, cha: 6}\ncr: '1/4'\n`,
  option: `kind: option\nlist: Fighting Style\nname: My Style\ndescription: What it does.\nfeatures:\n  - name: My Style\n    effects: [{ add: { ac: 1 } }]\n`,
  rules: `# Changes a core rule for everyone using this homebrew\nkind: rules\nformulas:\n  # Proficiency bonus that grows every 3 levels instead of 4\n  proficiencyBonus: "2 + floor((level - 1) / 3)"\n`,
}
const TILES: [string, IconName, boolean][] = [
  ['book', 'roleBook', true], ['feat', 'roleQuill', true], ['option', 'cardShield', true], ['class', 'roleFlag', false], ['subclass', 'roleHood', false], ['species', 'roleLeaves', true], ['background', 'roleCompass', true],
  ['item', 'bag', false], ['spell', 'spellBook', true], ['creature', 'rolePaw', false], ['glossary', 'roleLantern', true], ['effect', 'effect', true], ['rules', 'roleScales', false],
]
/** the kinds with a form of their own, and what it's called */
const FORMS = { feat: 'feat', option: 'option', glossary: 'tooltip', effect: 'effect', background: 'background', species: 'species', book: 'book', spell: 'spell' } as const
/** an entry's kind as the page shows it: an effect of your own is a rules file underneath */
const kindOf = (e: { kind: string; key: string }) => (e.key.startsWith('rules:effect-') ? 'effect' : e.key.startsWith('rules:book-') ? 'book' : e.kind)
const tileName = (kind: string) => (kind === 'effect' ? 'Effect' : kind === 'book' ? 'Book' : KIND[kind])
const iconOf = (kind: string): IconName => TILES.find((t) => t[0] === kind)?.[1] ?? 'roleBook'

type Form = 'feat' | 'option' | 'tooltip' | 'effect' | 'background' | 'species' | 'book' | 'spell'
type Open = { as: 'yaml'; file: number } | { as: Form; file: number; doc: number; start?: Record<string, unknown> }
/** What's open, kept while another page is open; and the kind of thing being started */
let kept: { open: Open | null; name: string; text: string; starting: string | null } = { open: null, name: '', text: '', starting: null }
/** what a copy leaves behind: where the original is from, and what the app works out */
const INTERNAL = ['source', 'switchedOff', 'book', 'page', 'link', 'replacedBy', 'alongsideBy', 'id']

/** The document a feat or tooltip is in, if it has one of its own the form can replace. */
function featDoc(f: LocalFile, name: string, kind = 'feat'): { doc: number; start: Record<string, unknown> } | undefined {
  if (f.name.endsWith('.json')) return undefined
  const docs = parseAllDocuments(f.text)
  if (docs.some((d) => d.errors.length)) return undefined
  const i = docs.findIndex((d) => { const v = d.toJS() as Record<string, unknown> | null; return !!v && !Array.isArray(v) && (kind === 'effect' ? effectIn(v)?.name === name : kind === 'book' ? bookIn(v)?.name === name : v.kind === kind && !v.patch && v.name === name) })
  return i < 0 ? undefined : { doc: i, start: docs[i].toJS() as Record<string, unknown> }
}
/** The file with one of its documents replaced, or added at the end. */
function withDoc(f: LocalFile, doc: number, text: string): string {
  if (doc < 0) return text
  const docs = parseAllDocuments(f.text).map((d) => String(d).replace(/^---\s*\n/, ''))
  docs[doc] = text
  return docs.map((d) => (d.endsWith('\n') ? d : `${d}\n`)).join('---\n')
}

export function HomebrewTab({ reg, files, setFiles, part }: {
  reg: Registry
  files: LocalFile[]
  setFiles: (fn: (f: LocalFile[]) => LocalFile[]) => void
  /** mine, app or new; none for the menu */
  part?: string
}) {
  const [open, setOpen] = useState<Open | null>(kept.open)
  const [name, setName] = useState(kept.name)
  const [text, setText] = useState(kept.text)
  const [shown, setShown] = useState('all')
  const [starting, setStarting] = useState<string | null>(kept.starting)
  // files picked to import, shown before they're added; or the export open
  const [incoming, setIncoming] = useState<LocalFile[] | null>(null), [exporting, setExporting] = useState(false)
  const importInput = (label: string) => <label className="button-like">{label}
    <input type="file" accept=".yaml,.yml,.json" multiple hidden onChange={async (e) => {
      const picked = [...(e.target.files ?? [])]
      e.target.value = ''
      if (!picked.length) return
      setIncoming(await Promise.all(picked.map(async (f) => ({ name: f.name, text: await f.text() })))); setExporting(false)
      if (part !== 'mine') go('homebrew', 'mine')
    }} /></label>
  const appGroups = useMemo(() => appHomebrewGroups(reg), [reg]), appCount = appGroups.reduce((n, g) => n + g.n, 0)
  // a new thing, once saved, is with the rest of yours
  const done = (wasNew: boolean) => { setOpen(null); if (wasNew) go('homebrew', 'mine') }
  const area = useRef<HTMLTextAreaElement>(null), picked = useSelected(area, open?.as === 'yaml'), [action, setAction] = useState('')

  useEffect(() => { kept = { open, name, text, starting } }, [open, name, text, starting])
  // the app's homebrew is read on the Rules page; an old link to it here goes there
  useEffect(() => { if (part === 'app') go('rules', 'homebrew') }, [part])

  /** a new thing, from the start menu: its form, or its YAML */
  const begin = (kind: string, b: Begin) => {
    setStarting(null)
    const name = b.name.trim(), version = b.version.trim(), book = b.book
    const copy = b.copy ? Object.fromEntries(Object.entries(b.copy).filter(([k]) => !INTERNAL.includes(k))) : {}
    const own = { ...(name ? { name } : {}), ...(version ? { version } : {}) }, inBook = book ? { book } : {}
    if (kind === 'book') return setOpen({ as: 'book', file: -1, doc: -1, start: { kind: 'rules', books: [{ name, ...(version ? { version } : {}) }] } })
    if (kind === 'effect') return setOpen({ as: 'effect', file: -1, doc: -1, start: { kind: 'rules', ...inBook, effects: [{ ...copy, ...own, name: name || 'New Effect' }] } })
    const form = FORMS[kind as keyof typeof FORMS]
    // from scratch: what the blank form has (a species' size and speed, a background's equipment options)
    const blank = b.copy ? {} : kind === 'species' ? speciesOf(emptySpecies(), reg) : kind === 'background' ? bgOf(emptyBackground(), reg) : kind === 'spell' ? spellOf(emptySpell()) : {}
    if (form) return setOpen({ as: form, file: -1, doc: -1, start: { ...blank, ...copy, kind, ...own, ...inBook } })
    const text = b.copy ? stringify({ kind, ...copy, ...own, ...inBook }, { lineWidth: 0 })
      : (TEMPLATES[kind] ?? `kind: ${kind}\n`).replace(/^name: .*$/m, (l) => `${name ? `name: ${JSON.stringify(name)}` : l}${version ? `\nversion: ${JSON.stringify(version)}` : ''}${book ? `\nbook: ${JSON.stringify(book)}` : ''}`)
    setOpen({ as: 'yaml', file: -1 }); setName(`my-${kind}${name ? `-${slug(name)}` : ''}.yaml`); setText(text)
  }
  const saveYaml = () => {
    setFiles((fs) => (open?.as === 'yaml' && open.file >= 0 ? fs.map((f, i) => (i === open.file ? { name, text } : f)) : [...fs, { name, text }]))
    done(open?.as === 'yaml' && open.file < 0)
  }
  const saveFeat = (o: Extract<Open, { as: Form }>) => (fileName: string, featText: string) => {
    // a book renamed: what was in it goes with it
    const was = o.as === 'book' && o.start ? bookIn(o.start)?.name : undefined, now = o.as === 'book' ? bookIn(parseDocument(featText).toJS())?.name : undefined
    if (was && now && was !== now) setFiles((fs) => fs.map((f) => ({ ...f, text: withBookRenamed(f.text, was, now) })))
    setFiles((fs) => {
      if (o.file >= 0) return fs.map((f, i) => (i === o.file ? { ...f, text: withDoc(f, o.doc, featText) } : f))
      let n = fileName, k = 1
      while (fs.some((f) => f.name === n)) n = fileName.replace(/(\.ya?ml)$/, `-${++k}$1`)
      return [...fs, { name: n, text: featText }]
    })
    done(o.file < 0)
  }
  const edit = (e: HomebrewEntry) => {
    const k = kindOf(e), form = FORMS[k as keyof typeof FORMS], i = files.findIndex((f) => f.name === e.file), at = form && i >= 0 ? featDoc(files[i], e.name, k) : undefined
    if (at) return setOpen({ as: form, file: i, ...at })
    setOpen({ as: 'yaml', file: i }); setName(files[i].name); setText(files[i].text)
  }
  const remove = async (f: LocalFile) => {
    const has = homebrewEntries([f])
    if (!await ask({ title: `Delete ${has.length === 1 ? has[0].name : f.name}?`, yes: 'Delete', danger: true, body: <p>{has.length > 1 ? `Everything in ${f.name} goes: ${has.map((e) => e.name).join(', ')}. ` : ''}This can't be undone. Characters using it lose it. Download it first if you might want it back.</p> })) return
    setFiles((fs) => fs.filter((x) => x !== f)); setOpen(null)
  }

  if (open?.as === 'feat' || open?.as === 'option') return <div className="homebrew">
    <div className="page-head"><h1>{open.file >= 0 && open.start ? `Edit ${String(open.start.name)}` : `New ${open.as}`}</h1></div>
    <FeatEditor key={open.as} option={open.as === 'option'} reg={reg} start={open.start} others={files} fileName={open.file >= 0 ? files[open.file]?.name : undefined} onSave={saveFeat(open)} onCancel={() => setOpen(null)} />
  </div>
  if (open?.as === 'species') return <div className="homebrew">
    <div className="page-head"><h1>{open.file >= 0 && open.start ? `Edit ${String(open.start.name)}` : 'New species'}</h1></div>
    <SpeciesEditor reg={reg} start={open.start} others={files} fileName={open.file >= 0 ? files[open.file]?.name : undefined} onSave={saveFeat(open)} onCancel={() => setOpen(null)} />
  </div>
  if (open?.as === 'background') return <div className="homebrew">
    <div className="page-head"><h1>{open.file >= 0 && open.start ? `Edit ${String(open.start.name)}` : 'New background'}</h1></div>
    <BackgroundEditor reg={reg} start={open.start} others={files} fileName={open.file >= 0 ? files[open.file]?.name : undefined} onSave={saveFeat(open)} onCancel={() => setOpen(null)} />
  </div>
  if (open?.as === 'spell') return <div className="homebrew">
    <div className="page-head"><h1>{open.file >= 0 && open.start ? `Edit ${String(open.start.name)}` : 'New spell'}</h1></div>
    <SpellEditor reg={reg} start={open.start} others={files} fileName={open.file >= 0 ? files[open.file]?.name : undefined} onSave={saveFeat(open)} onCancel={() => setOpen(null)} />
  </div>
  if (open?.as === 'book') return <div className="homebrew">
    <div className="page-head"><h1>{open.file >= 0 && open.start ? `Edit ${String(bookIn(open.start)?.name ?? '')}` : 'New book'}</h1></div>
    <BookEditor reg={reg} start={open.start} fileName={open.file >= 0 ? files[open.file]?.name : undefined} onSave={saveFeat(open)} onCancel={() => setOpen(null)} />
  </div>
  if (open?.as === 'effect') return <div className="homebrew">
    <div className="page-head"><h1>{open.file >= 0 && open.start ? `Edit ${String(effectIn(open.start)?.name ?? '')}` : 'New effect'}</h1></div>
    <EffectEditor reg={reg} start={open.start} others={files} fileName={open.file >= 0 ? files[open.file]?.name : undefined} onSave={saveFeat(open)} onCancel={() => setOpen(null)} />
  </div>
  if (open?.as === 'tooltip') return <div className="homebrew">
    <div className="page-head"><h1>{open.file >= 0 && open.start ? `Edit ${String(open.start.name)}` : 'New tooltip'}</h1></div>
    <TooltipEditor reg={reg} start={open.start} others={files} fileName={open.file >= 0 ? files[open.file]?.name : undefined} onSave={saveFeat(open)} onCancel={() => setOpen(null)} />
  </div>

  const entries = homebrewEntries(files), kinds = [...new Set(entries.map(kindOf))]
  const list = entries.filter((e) => shown === 'all' || kindOf(e) === shown)
  const counts = {
    classes: Object.keys(reg.classes).length, subclasses: Object.keys(reg.subclasses).length,
    species: Object.keys(reg.species).length, backgrounds: Object.keys(reg.backgrounds).length,
    feats: Object.keys(reg.feats).length, items: Object.keys(reg.items).length,
  }

  // My homebrew, by book: each of your books, then books named that aren't yours, then what's in none
  const myBooks = entries.filter((e) => kindOf(e) === 'book')
  const inList = list.filter((e) => kindOf(e) !== 'book')
  const groups = [...myBooks.map((e) => e.name), ...new Set(inList.map((e) => e.book ?? '').filter((b) => b && !myBooks.some((x) => x.name === b))), '']
    .map((name) => ({ name, entry: myBooks.find((x) => x.name === name), def: reg.rules.books?.find((b) => b.name === name), list: inList.filter((e) => (e.book ?? '') === name) }))
    .filter((g) => g.list.length || (g.entry && (shown === 'all' || shown === 'book')))
  const card = (e: HomebrewEntry) => { const f = files.find((x) => x.name === e.file)!
    return <article key={`${e.file}/${e.key}`} className="brew-card">
      <Icon name={iconOf(kindOf(e))} />
      <div className="brew-card-main"><strong>{e.name}</strong>
        <small className="muted">{kindName(e)}{e.version ? ` · v${e.version}` : ''}{replacesCore(e) ? ' · replaces the app\'s' : ''} · {e.file}</small></div>
      <div className="brew-card-acts">
        <button onClick={() => edit(e)}>Edit</button>
        {kindOf(e) in FORMS && featDoc(f, e.name, kindOf(e)) && <button className="linkish" onClick={() => { const i = files.indexOf(f); setOpen({ as: 'yaml', file: i }); setName(f.name); setText(f.text) }}>YAML</button>}
        {myBooks.length > 0 && <select className="brew-move" aria-label={`Book for ${e.name}`} title="The book it's in" value={e.book ?? ''}
          onChange={(ev) => { const b = ev.target.value || undefined; setFiles((fs) => fs.map((x) => (x.name === e.file ? { ...x, text: withBook(x.text, e.key, b) } : x))) }}>
          <option value="">No book</option>{myBooks.map((b) => <option key={b.key} value={b.name}>{b.name}</option>)}
          {e.book && !myBooks.some((b) => b.name === e.book) && <option value={e.book}>{e.book}</option>}</select>}
        <button className="linkish" onClick={() => download(f.name, f.text, 'text/yaml')}>Download</button>
        <button className="linkish danger" onClick={() => void remove(f)}>Delete</button>
      </div>
    </article> }
  const back = <Link to={['homebrew']} className="src-back">‹ Homebrew</Link>
  if (open?.as === 'yaml') return <div className="homebrew">

        <section className="card">
          <h2>{open.file >= 0 ? `Edit ${name}` : 'New homebrew file'}</h2>
          <div className="editor">
            <input value={name} aria-label="File name" onChange={(e) => setName(e.target.value)} />
            <textarea ref={area} rows={20} spellCheck={false} value={text} aria-label="YAML" onChange={(e) => setText(e.target.value)} />
            <form className="row tight" onSubmit={(e) => { e.preventDefault(); setText(markUse(text, picked[0], picked[1], action)); setAction('') }}>
              <input aria-label="Action name" placeholder="Action name" maxLength={80} value={action} onChange={(e) => setAction(e.target.value.replace(/[[\]]/g, ''))} />
              <button disabled={!action.trim() || !text.slice(...picked).trim()} title="Select the part of an item's description that says what the action does">Make selection an item action</button>
            </form>
            <div className="row">
              <button className="good" onClick={saveYaml}>Save</button>
              <button onClick={() => setOpen(null)}>Cancel</button>
            </div>
          </div>
        </section>
  </div>
  if (part === 'new') return <div className="homebrew">
    {back}<div className="page-head"><h1>Create homebrew</h1></div>
      {reg.errors.length > 0 && (
        <section className="card warn">
          <h2>Content errors</h2>
          {reg.errors.map((e, i) => <div key={i} className="err"><code>{e.file}</code>: {e.message}</div>)}
        </section>
      )}

        <section className="card">
          <div className="brew-tiles">
            {TILES.map(([kind, icon, visual]) => <button key={kind} type="button" className={`brew-tile ${starting === kind ? 'on' : ''}`} aria-expanded={starting === kind} onClick={() => setStarting(starting === kind ? null : kind)}>
              <Icon name={icon} /><strong>{tileName(kind)}</strong>{!visual && <small className="muted">In YAML</small>}</button>)}
          </div>
        </section>
        {starting && <NewStart key={starting} kind={starting} title={tileName(starting)} reg={reg} onStart={(b) => begin(starting, b)} onCancel={() => setStarting(null)} />}

  </div>
  if (part === 'app') return null
  if (part === 'mine') return <div className="homebrew">
    {back}<div className="page-head"><h1>My homebrew</h1><span className="spacer" /><Link to={['homebrew', 'new']} className="button-like">+ Create</Link></div>
      {reg.errors.length > 0 && (
        <section className="card warn">
          <h2>Content errors</h2>
          {reg.errors.map((e, i) => <div key={i} className="err"><code>{e.file}</code>: {e.message}</div>)}
        </section>
      )}
    {incoming && <ImportPreview incoming={incoming} files={files} setFiles={setFiles} done={() => setIncoming(null)} />}
    {exporting && !incoming && <ExportPicker files={files} done={() => setExporting(false)} />}
        <section className="card">
          <div className="brew-head"><span className="spacer" />
            {importInput('Import…')}
            <button type="button" disabled={!entries.length} onClick={() => { setExporting(true); setIncoming(null) }}>Export…</button></div>
          {kinds.length > 1 && <div className="brew-chips">{['all', ...kinds].map((k) => <button key={k} type="button" className={`chip ${shown === k ? 'on' : ''}`} onClick={() => setShown(k)}>{k === 'all' ? 'All' : tileName(k) ?? k}</button>)}</div>}
          {!entries.length && !files.length && <p className="muted">Nothing yet. <Link to={['homebrew', 'new']}>Create something</Link>, or import a file.</p>}
          {groups.map((g) => <div key={g.name || '-'} className="brew-book">
            {g.name && <div className="brew-book-head"><Icon name="roleBook" /><div className="brew-card-main"><strong>{g.name}</strong>
              <small className="muted">{[g.entry?.version && `v${g.entry.version}`, `${g.list.length} thing${g.list.length === 1 ? '' : 's'}`, !g.entry && 'not one of yours'].filter(Boolean).join(' · ')}</small>
              {g.def?.description && <small>{g.def.description}</small>}</div>
              {g.entry && <div className="brew-card-acts"><button onClick={() => edit(g.entry!)}>Edit</button>
                <button className="linkish" onClick={() => download(`${slug(g.name)}.yaml`, [g.entry!, ...g.list].map((e) => e.text.trimEnd()).join('\n---\n') + '\n', 'text/yaml')}>Download the book</button>
                <button className="linkish danger" onClick={() => void remove(files.find((x) => x.name === g.entry!.file)!)}>Delete</button></div>}</div>}
            {!g.name && groups.length > 1 && g.list.length > 0 && <h3 className="brew-book-none">Not in a book</h3>}
            <div className="brew-cards">{g.list.map(card)}</div>
          </div>)}
          <div className="brew-cards">
            {/* files with nothing the app can read */}
            {shown === 'all' && files.filter((f) => !entries.some((e) => e.file === f.name)).map((f) => <article key={f.name} className="brew-card">
              <Icon name="roleBook" /><div className="brew-card-main"><strong>{f.name}</strong><small className="muted">Nothing the app can read yet</small></div>
              <div className="brew-card-acts"><button onClick={() => { setOpen({ as: 'yaml', file: files.indexOf(f) }); setName(f.name); setText(f.text) }}>Edit</button>
                <button className="linkish danger" onClick={() => void remove(f)}>Delete</button></div></article>)}
          </div>
        </section>
      <section className="card">
        <h2>Loaded content</h2>
        <details><summary className="small">{Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(' · ')}</summary>
        <table className="files">
          <tbody>
            {reg.files.map((f) => (
              <tr key={f.file}>
                <td><code>{f.file.replace(/^\/content\//, 'content/')}</code></td>
                <td>{f.kind}</td>
                <td className="muted small">{f.ids.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table></details>
      </section>
  </div>

  return (
    <div className="homebrew">
      <div className="page-head"><h1>Homebrew</h1></div>
      {reg.errors.length > 0 && (
        <section className="card warn">
          <h2>Content errors</h2>
          {reg.errors.map((e, i) => <div key={i} className="err"><code>{e.file}</code>: {e.message}</div>)}
        </section>
      )}

      <p className="hb-lead">Make your own feats, rules and things, or change the app's. They're kept in this browser, can be switched on and off in the rules, and can be shared with a campaign.</p>
      <div className="hb-menu">
        <section className="card hb-tile">
          <Link to={['homebrew', 'mine']} className="hb-tile-head"><Icon name="roleChest" /><span><strong>My homebrew</strong><small>{entries.length ? `${entries.length} thing${entries.length === 1 ? '' : 's'} you've made or imported` : 'Nothing yet'}</small></span></Link>
          {entries.length ? <ul className="hb-peek">{[...entries].reverse().slice(0, 5).map((e) => <li key={`${e.file}/${e.key}`}><Icon name={iconOf(kindOf(e))} /><button type="button" className="linkish" onClick={() => edit(e)}>{e.name}</button><small className="muted">{KIND[e.kind] ?? e.kind}</small></li>)}
            {entries.length > 5 && <li><Link to={['homebrew', 'mine']}>and {entries.length - 5} more ›</Link></li>}</ul>
            : <p className="muted small">What you make or import shows here. You can also import a file someone sent you.</p>}
          <div className="row tight hb-tile-acts"><Link to={['homebrew', 'mine']} className="button-like">Open my homebrew</Link>
            {importInput('Import…')}
            {entries.length > 0 && <button type="button" onClick={() => { setExporting(true); setIncoming(null); go('homebrew', 'mine') }}>Export…</button>}</div>
        </section>
        <section className="card hb-tile">
          <Link to={['rules', 'homebrew']} className="hb-tile-head"><Icon name="roleBook" /><span><strong>Comes with the app</strong><small>{appCount} house rules and homebrew things, in full</small></span></Link>
          <ul className="hb-peek">{appGroups.map((g) => <li key={g.name}><strong>{g.n}</strong><span>{g.name}</span><small className="muted">{g.some.slice(0, 2).map((x, i) => <span key={x.key}>{i ? ', ' : ''}<Link to={['rules', 'homebrew', x.key]}>{x.name}</Link></span>)}{g.n > 2 ? '…' : ''}</small></li>)}</ul>
          <Link to={['rules', 'homebrew']} className="button-like">Read them under Rules</Link>
        </section>
        <section className="card hb-tile">
          <Link to={['homebrew', 'new']} className="hb-tile-head"><Icon name="roleQuill" /><span><strong>Create new</strong><small>Pick what to make: from scratch or from a copy</small></span></Link>
          <div className="hb-kinds">{TILES.map(([kind, icon, visual]) => <button key={kind} type="button" title={visual ? `New ${tileName(kind).toLowerCase()}` : `New ${tileName(kind).toLowerCase()}, in YAML`} onClick={() => { setStarting(kind); kept.starting = kind; go('homebrew', 'new') }}><Icon name={icon} /><small>{tileName(kind)}</small></button>)}</div>
        </section>
      </div>
      <section className="card hb-share">
        <h2>Using it</h2>
        <div className="hb-ways">
          <div><Icon name="roleScales" /><span><strong>Switch it on or off</strong><small>In <Link to={['settings', 'rules']}>Settings → General rules</Link>, or for one character under Build → Rules.</small></span></div>
          <div><Icon name="roleFlag" /><span><strong>Share it with a campaign</strong><small>Send it from the campaign's Homebrew tab in <Link to={['campaigns']}>My Campaigns</Link>. The DM approves it.</small></span></div>
          <div><Icon name="roleCompass" /><span><strong>Keep it in a template</strong><small>Rule templates can take your homebrew with them, to use again or send as a file.</small></span></div>
          <div><Icon name="roleLantern" /><span><strong>Read it under Rules</strong><small>Everything is explained in full on the <Link to={['rules', 'homebrew']}>Rules page</Link>.</small></span></div>
        </div>
      </section>
    </div>
  )
}
