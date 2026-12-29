// Importing homebrew files, after a look at what's in them, and exporting any of yours as one file.
import { useMemo, useState } from 'react'
import { homebrewEntries, withNeeds } from '../../engine/homebrew'
import { applyImport, exportText, importPlan, MAX_IMPORT } from '../../engine/homebrewTransfer'
import type { LocalFile } from '../../engine/loader'
import { download } from '../../state'
import { KIND, replacesCore } from '../homebrewKinds'

const IS = { new: 'New', yours: 'In place of yours', app: "In place of the app's" }

export function ImportPreview({ incoming, files, setFiles, done }: { incoming: LocalFile[]; files: LocalFile[]; setFiles: (fn: (f: LocalFile[]) => LocalFile[]) => void; done: () => void }) {
  const plan = useMemo(() => importPlan(incoming, files, replacesCore), [incoming, files])
  const usable = plan.filter((p) => !p.tooBig && !p.same && p.entries.length)
  const [skip, setSkip] = useState<string[]>([]), taken = usable.filter((p) => !skip.includes(p.file.name))
  return <section className="card brew-import">
    <h2>Import {incoming.length === 1 ? incoming[0].name : `${incoming.length} files`}</h2>
    {plan.map((p) => <div key={p.file.name} className={`brew-import-file ${skip.includes(p.file.name) || !usable.includes(p) ? 'off' : ''}`}>
      <div className="row wrap">
        {usable.includes(p) && <input type="checkbox" aria-label={`Import ${p.file.name}`} checked={!skip.includes(p.file.name)} onChange={(e) => setSkip(e.target.checked ? skip.filter((x) => x !== p.file.name) : [...skip, p.file.name])} />}
        <strong>{p.file.name}</strong>
        <small className="muted">{p.tooBig ? `Too big to be homebrew (over ${MAX_IMPORT / 1024 / 1024} MB): left out` : p.same ? 'You have this already, just the same' : !p.entries.length ? 'Nothing the app can read: left out' : p.replaces ? `Takes the place of your file ${p.replaces}` : `${p.entries.length} thing${p.entries.length === 1 ? '' : 's'}`}</small>
      </div>
      {p.entries.length > 0 && <ul className="brew-import-list">{p.entries.map((e) => <li key={e.key}><span>{e.name}</span><small className="muted">{KIND[e.kind] ?? e.kind}</small><span className={`hb-tag ${e.is === 'new' ? '' : 'warn'}`} title={e.in ? `Now in ${e.in}` : undefined}>{IS[e.is]}</span></li>)}</ul>}
      {p.errors.map((m, i) => <p key={i} className="brew-err">{m}</p>)}
    </div>)}
    <div className="row tight">
      <button className="good" disabled={!taken.length} onClick={() => { setFiles((fs) => applyImport(fs, taken.map((p) => p.file))); done() }}>Import {taken.reduce((n, p) => n + p.entries.length, 0) || ''}</button>
      <button onClick={done}>Cancel</button>
    </div>
  </section>
}

export function ExportPicker({ files, done }: { files: LocalFile[]; done: () => void }) {
  const all = useMemo(() => homebrewEntries(files), [files]), [off, setOff] = useState<string[]>([])
  const chosen = all.filter((e) => !off.includes(e.key)), going = withNeeds(chosen, all)
  const kinds = [...new Set(all.map((e) => e.kind))]
  return <section className="card brew-export">
    <h2>Export</h2>
    <div className="row wrap"><span className="muted small">{going.length} of {all.length}{going.length > chosen.length ? `, with ${going.length - chosen.length} they need` : ''}</span>
      <button type="button" onClick={() => setOff([])}>All</button><button type="button" onClick={() => setOff(all.map((e) => e.key))}>None</button></div>
    {kinds.map((k) => <div key={k}><h3>{KIND[k] ?? k}</h3><div className="opt-chips">{all.filter((e) => e.kind === k).map((e) => {
      const on = going.some((g) => g.key === e.key), needed = on && off.includes(e.key)
      return <button key={e.key} type="button" className={`opt-chip ${on ? 'on' : ''}`} aria-pressed={on} title={needed ? 'Something picked needs it' : undefined}
        onClick={() => setOff(on && !needed ? [...off, e.key] : off.filter((x) => x !== e.key))}>{e.name}{needed ? ' *' : ''}</button>
    })}</div></div>)}
    <div className="row tight">
      <button className="good" disabled={!going.length} onClick={() => { download(`homebrew-${new Date().toLocaleDateString('en-CA')}.yaml`, exportText(chosen, all), 'text/yaml'); done() }}>Download {going.length}</button>
      <button onClick={done}>Cancel</button>
    </div>
  </section>
}
