import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { offered } from '../engine/sources'
import { moreNames, randomName } from '../engine/names'
import { holdImages } from '../engine/images'
import type { Character, Registry } from '../engine/types'
import { Portrait } from './Portrait'
import { RichText } from './RichText'

/** Picture, name, species and class for a new character, asked before the Builder opens. */
export function NewCharacter({ blank, reg, create, close }: { blank: Character; reg: Registry; create: (c: Character) => void; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), id = useId()
  const [char, setChar] = useState<Character>({ ...blank, name: '' }), { name, speciesId, classId, portrait } = char
  const set = (part: Partial<Character>) => setChar((c) => ({ ...c, ...part }))
  useEffect(() => { holdImages(JSON.stringify(portrait ?? '')); return () => holdImages('') }, [portrait])
  useLayoutEffect(() => {
    const d = box.current!
    d.showModal()
    return () => d.close()   // gives the focus back to the button that opened it
  }, [])
  const missing = [!name.trim() && 'a name', !speciesId && 'a species', !classId && 'a class'].filter(Boolean) as string[]
  const start = () => create({ ...char, name: name.trim() || blank.name })
  const species = speciesId ? reg.species[speciesId] : undefined
  const more = moreNames(species)
  return (
    <dialog ref={box} className="ask new-char" aria-labelledby={`${id}t`} onCancel={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); close() } }}
      onClose={() => { if (!box.current?.open) close() /* the browser can close it without asking */ }}>
      <form onSubmit={(e) => { e.preventDefault(); if (!missing.length) start() }}>
        <h3 id={`${id}t`}>Create a character</h3>
        <p className="muted">You can change any of this later in the Builder.</p>
        <div className="nc-top">
          <Portrait char={char} update={(f) => setChar(f)} />
          <div className="nc-who">
            <div className="nc-name">
              <label>Name<input autoFocus autoComplete="off" value={name} onChange={(e) => set({ name: e.target.value })} /></label>
              <button type="button" title={species ? `A random name for this species: ${species.name}` : 'A random fantasy name. Choose a species first for one that suits it.'}
                onClick={() => set({ name: randomName(speciesId, reg, name) })}>Random name</button>
            </div>
            <a className="ext-link nc-more" href={more.url} target="_blank" rel="noreferrer">More {more.page && species ? `${species.name} names` : 'names'} on Fantasy Name Generators ↗</a>
          </div>
        </div>
        <Pick label="Species" items={reg.species} value={speciesId} onPick={(v) => set({ speciesId: v })} />
        <Pick label="Starting class" items={reg.classes} value={classId} onPick={(v) => set({ classId: v })} />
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
  label: string; items: Record<string, { id: string; name: string; description?: string; switchedOff?: boolean }>; value?: string; onPick: (id: string | undefined) => void
}) {
  const id = useId(), cur = value ? items[value] : undefined
  return (
    <div className="nc-pick" role="group" aria-labelledby={id}>
      <span id={id} className="field-label">{label}</span>
      <div className="opt-chips">
        {offered(items).sort((a, b) => a.name.localeCompare(b.name)).map((it) => (
          <button key={it.id} type="button" aria-pressed={value === it.id} className={`opt-chip ${value === it.id ? 'on' : ''}`}
            onClick={() => onPick(value === it.id ? undefined : it.id)}>{it.name}</button>
        ))}
      </div>
      {cur?.description && <div className="nc-about"><RichText text={cur.description} /></div>}
    </div>
  )
}
