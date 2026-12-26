import { useEffect, useRef, useState } from 'react'
import { homebrewEntries } from '../engine/homebrew'
import type { LocalFile } from '../engine/loader'
import { markUse } from '../engine/marks'
import type { Registry } from '../engine/types'
import { download } from '../state'
import { ask } from './Ask'
import { Link } from './Link'
import { useSelected } from './useSelected'

const TEMPLATE = `# Browser homebrew: saved in this browser only.
# For permanent content, put the same YAML in a file under content/ in the repo.
# Each entry needs a kind: class | subclass | species | background | feat | item | rules
kind: subclass
class: fighter
name: Rune Knight
features:
  - level: 3
    name: Giant's Might
    description: Bonus action to become Large; extra 1d6 damage once per turn.
    effects:
      - resource: { name: Giant's Might, max: prof, reset: long rest }
---
# Example of overriding a core mechanic for everyone:
kind: rules
formulas:
  # Proficiency bonus that grows every 3 levels instead of 4
  proficiencyBonus: "2 + floor((level - 1) / 3)"
`

/** What's being written, kept while another page is open. */
let kept: { editing: number | null; name: string; text: string } = { editing: null, name: '', text: '' }

export function HomebrewTab({ reg, files, setFiles }: {
  reg: Registry
  files: LocalFile[]
  setFiles: (fn: (f: LocalFile[]) => LocalFile[]) => void
}) {
  const [editing, setEditing] = useState(kept.editing)
  const [name, setName] = useState(kept.name)
  const [text, setText] = useState(kept.text)
  const area = useRef<HTMLTextAreaElement>(null), picked = useSelected(area, editing !== null), [action, setAction] = useState('')

  useEffect(() => { kept = { editing, name, text } }, [editing, name, text])

  const startNew = () => { setEditing(-1); setName('my-homebrew.yaml'); setText(TEMPLATE) }
  const save = () => {
    setFiles((fs) => {
      const next = [...fs]
      if (editing === -1 || editing === null) next.push({ name, text })
      else next[editing] = { name, text }
      return next
    })
    setEditing(null)
  }

  const counts = {
    classes: Object.keys(reg.classes).length, subclasses: Object.keys(reg.subclasses).length,
    species: Object.keys(reg.species).length, backgrounds: Object.keys(reg.backgrounds).length,
    feats: Object.keys(reg.feats).length, items: Object.keys(reg.items).length,
  }

  const remove = async (f: LocalFile) => {
    if (!await ask({ title: `Delete ${f.name}?`, yes: 'Delete file', danger: true, body: <p>This can't be undone. Characters using what's in it lose it. Download it first if you might want it back.</p> })) return
    setFiles((fs) => fs.filter((x) => x !== f)); setEditing(null)
  }

  return (
    <div className="homebrew">
      <div className="page-head"><h1>Homebrew</h1><span className="spacer" /><Link to={['rules', 'homebrew']}>See it explained under Rules →</Link></div>
      {reg.errors.length > 0 && (
        <section className="card warn">
          <h2>Content errors</h2>
          {reg.errors.map((e, i) => <div key={i} className="err"><code>{e.file}</code>: {e.message}</div>)}
        </section>
      )}

      <section className="card">
        <h2>Your homebrew files</h2>
        <p className="muted">Each file can hold classes, subclasses, species, backgrounds, feats, items, glossary terms and changes to the core rules. An entry with the same id as one in the app replaces it.</p>
        {files.map((f, i) => (
          <div key={i} className="row file">
            <code>{f.name}</code>
            <span className="small file-has">{homebrewEntries([f]).map((e) => <Link key={e.key} to={['rules', 'homebrew', e.key.replace(':patch-', ':').replace(/^glossary:(.*?)-/, 'glossary:$1:')]}>{e.name}</Link>)}</span>
            <span className="spacer" />
            <button onClick={() => { setEditing(i); setName(f.name); setText(f.text) }}>Edit</button>
            <button onClick={() => download(f.name, f.text, 'text/yaml')}>Download</button>
            <button className="danger" onClick={() => void remove(f)}>Delete</button>
          </div>
        ))}
        {editing === null ? (
          <div className="row tight">
          <button onClick={startNew}>+ New homebrew file</button>
          <label className="button-like">Import file
            <input type="file" accept=".yaml,.yml,.json" multiple hidden onChange={async (e) => {
              const picked = [...(e.target.files ?? [])]
              const loaded = await Promise.all(picked.map(async (f) => ({ name: f.name, text: await f.text() })))
              // re-importing a file with the same name replaces it
              setFiles((fs) => [...fs.filter((f) => !loaded.some((l) => l.name === f.name)), ...loaded])
              e.target.value = ''
            }} />
          </label>
          </div>
        ) : (
          <div className="editor">
            <input value={name} onChange={(e) => setName(e.target.value)} />
            <textarea ref={area} rows={20} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
            <form className="row tight" onSubmit={(e) => { e.preventDefault(); setText(markUse(text, picked[0], picked[1], action)); setAction('') }}>
              <input aria-label="Action name" placeholder="Action name" maxLength={80} value={action} onChange={(e) => setAction(e.target.value.replace(/[[\]]/g, ''))} />
              <button disabled={!action.trim() || !text.slice(...picked).trim()} title="Select the part of an item's description that says what the action does">Make selection an item action</button>
            </form>
            <div className="row">
              <button className="good" onClick={save}>Save</button>
              <button onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </div>
        )}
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
  )
}
