import { useId, useLayoutEffect, useRef, useState } from 'react'
import { randomName } from '../engine/names'
import type { Registry } from '../engine/types'
import { RichText } from './RichText'

export interface Start { name: string; speciesId?: string; classId?: string }

/** Name, species and class for a new character, asked before the Builder opens. */
export function NewCharacter({ reg, create, close }: { reg: Registry; create: (s: Start) => void; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), id = useId()
  const [name, setName] = useState(''), [speciesId, setSpecies] = useState<string>(), [classId, setClass] = useState<string>()
  useLayoutEffect(() => {
    const d = box.current!
    d.showModal()
    return () => d.close()   // gives the focus back to the button that opened it
  }, [])
  const missing = [!name.trim() && 'a name', !speciesId && 'a species', !classId && 'a class'].filter(Boolean) as string[]
  const start = () => create({ name: name.trim(), speciesId, classId })
  const species = speciesId ? reg.species[speciesId] : undefined
  return (
    <dialog ref={box} className="ask new-char" aria-labelledby={`${id}t`} onCancel={(e) => { e.preventDefault(); close() }}>
      <form onSubmit={(e) => { e.preventDefault(); if (!missing.length) start() }}>
        <h3 id={`${id}t`}>Create a character</h3>
        <p className="muted">You can change any of this later in the Builder.</p>
        <div className="nc-name">
          <label>Name<input autoFocus autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <button type="button" title={species ? `A random name for this species: ${species.name}` : 'A random fantasy name. Choose a species first for one that suits it.'}
            onClick={() => setName(randomName(speciesId, reg, name))}>Random name</button>
        </div>
        <Pick label="Species" items={reg.species} value={speciesId} onPick={setSpecies} />
        <Pick label="Starting class" items={reg.classes} value={classId} onPick={setClass} />
        <div className="ask-acts">
          {missing.length > 0 && <small className="muted nc-missing">Still needs {new Intl.ListFormat('en').format(missing)}</small>}
          <button type="button" onClick={close}>Cancel</button>
          {missing.length > 0 && <button type="button" title="Go to the Builder now and choose the rest there" onClick={start}>Skip</button>}
          <button className="on" disabled={missing.length > 0}>Create character</button>
        </div>
      </form>
    </dialog>
  )
}

function Pick({ label, items, value, onPick }: {
  label: string; items: Record<string, { id: string; name: string; description?: string }>; value?: string; onPick: (id: string | undefined) => void
}) {
  const id = useId(), cur = value ? items[value] : undefined
  return (
    <div className="nc-pick" role="group" aria-labelledby={id}>
      <span id={id} className="field-label">{label}</span>
      <div className="opt-chips">
        {Object.values(items).sort((a, b) => a.name.localeCompare(b.name)).map((it) => (
          <button key={it.id} type="button" aria-pressed={value === it.id} className={`opt-chip ${value === it.id ? 'on' : ''}`}
            onClick={() => onPick(value === it.id ? undefined : it.id)}>{it.name}</button>
        ))}
      </div>
      {cur?.description && <div className="nc-about"><RichText text={cur.description} /></div>}
    </div>
  )
}
