import { useState } from 'react'
import type { LocalFile } from '../engine/loader'
import type { Registry } from '../engine/types'
import { download } from '../state'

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

export function HomebrewTab({ reg, files, setFiles }: {
  reg: Registry
  files: LocalFile[]
  setFiles: (fn: (f: LocalFile[]) => LocalFile[]) => void
}) {
  const [editing, setEditing] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [text, setText] = useState('')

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

  return (
    <div className="homebrew">
      {reg.errors.length > 0 && (
        <section className="card warn">
          <h2>Content errors</h2>
          {reg.errors.map((e, i) => <div key={i} className="err"><code>{e.file}</code>: {e.message}</div>)}
        </section>
      )}

      <section className="card">
        <h2>Browser homebrew</h2>
        <p className="muted">Quick way to try content without editing the repo. Entries here replace bundled content with the same id.</p>
        {files.map((f, i) => (
          <div key={i} className="row file">
            <code>{f.name}</code>
            <span className="spacer" />
            <button onClick={() => { setEditing(i); setName(f.name); setText(f.text) }}>Edit</button>
            <button onClick={() => download(f.name, f.text, 'text/yaml')}>Download</button>
            <button className="danger" onClick={() => confirm(`Delete ${f.name}?`) && setFiles((fs) => fs.filter((_, j) => j !== i))}>Delete</button>
          </div>
        ))}
        {editing === null ? (
          <div className="row tight">
          <button onClick={startNew}>+ New homebrew file</button>
          <label className="button-like">Import file…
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
            <textarea rows={20} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="row">
              <button className="good" onClick={save}>Save</button>
              <button onClick={() => setEditing(null)}>Cancel</button>
            </div>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Loaded content</h2>
        <p className="small">{Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(' · ')}</p>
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
        </table>
      </section>
    </div>
  )
}
