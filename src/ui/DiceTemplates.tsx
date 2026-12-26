import { useState } from 'react'
import { skinOf } from '../dice3d/skin'
import { DEFAULT_DICE, DICE_KINDS, type DiceLook } from '../engine/diceLook'
import { DICE_FILE_LIMIT, diceTemplateFile, lookOf, readDiceTemplate, applyLook, withPictures, type DiceTemplate } from '../engine/diceTemplates'
import { getImage, newImageId, putImage, shrinkImage } from '../engine/images'
import { same } from '../online/merge'
import { download, uid, useStored } from '../state'
import { ask, tell } from './Ask'
import { FACE_ICONS, PICTURE, Swatch } from './DiceSettings'
import { sameName } from './sameName'

const MOST = 100
/** Whether the browser can show it. */
export const isPicture = (src: string) => new Promise<boolean>((done) => { const i = new Image(); i.onload = () => done(true); i.onerror = () => done(false); i.src = src })

/** Dice looks saved under a name, to use again, or on someone else's dice through a file. */
export function DiceTemplates({ value: d, theme, onChange }: { value: DiceLook; theme: Record<string, string>; onChange: (d: DiceLook) => void }) {
  const [list, setList] = useStored<DiceTemplate[]>('diceTemplates', [])
  const [naming, setNaming] = useState<string | null>(null) // a template's id, or 'new'
  const now = lookOf(d), inUse = (t: DiceTemplate) => same(lookOf(applyLook(d, t)), now)
  const fits = (more: DiceTemplate) => {
    if (list.length < MOST || list.some((t) => t.id === more.id)) return true
    void tell("There isn't room for this template", <p>You can have {MOST}. Delete one first.</p>)
    return false
  }
  const save = async (name: string) => {
    const old = list.find((t) => sameName(name, t.name))
    if (old && !await ask({ title: `Replace ${old.name}?`, yes: 'Replace', danger: true, body: <p>The look saved in it now is lost.</p> })) return
    const made: DiceTemplate = { id: old?.id ?? uid(), name, saved: Date.now(), look: now }
    if (!fits(made)) return
    setList((l) => (l.some((t) => t.id === made.id) ? l.map((t) => (t.id === made.id ? made : t)) : [...l, made]))
    setNaming(null)
  }
  const use = async (t: DiceTemplate) => {
    // a look that's neither saved nor the usual one can't be had back
    const lost = !same(now, lookOf(DEFAULT_DICE)) && !list.some(inUse)
    if (lost && !await ask({ title: `Use ${t.name}?`, yes: 'Use it', danger: true, body: <p>How your dice look now isn't saved as a template, so it's lost.</p> })) return
    onChange(applyLook(d, t))
  }
  const send = async (t: DiceTemplate) => {
    const { text, missing } = await diceTemplateFile(t, getImage)
    download(`${t.name.replace(/[\\/:*?"<>|]/g, '-')}.dice.json`, text)
    if (missing) void tell('Some pictures were left out', <p>{missing === 1 ? "One picture isn't" : `${missing} pictures aren't`} on this computer, so {missing === 1 ? "it isn't" : "they aren't"} in the file.</p>)
  }
  const remove = async (t: DiceTemplate) => {
    if (await ask({ title: `Delete ${t.name}?`, yes: 'Delete template', danger: true, body: <p>This can't be undone. Dice that use it keep their look.</p> })) setList((l) => l.filter((x) => x.id !== t.id))
  }
  const load = async (file: File) => {
    try {
      if (file.size > DICE_FILE_LIMIT) throw new Error('This file is too big to be a dice template.')
      const got = readDiceTemplate(await file.text(), FACE_ICONS), ids: Record<string, string> = {}
      let name = got.name
      for (let n = 2; list.some((t) => sameName(name, t.name)); n++) name = `${got.name.slice(0, 54)} (${n})`
      const id = uid()
      if (!fits({ id, name, saved: 0, look: got.look })) return
      for (const [k, src] of Object.entries(got.pictures)) if (await isPicture(src)) { ids[k] = newImageId(); await putImage(ids[k], await shrinkImage(src, PICTURE)) }
      const look = withPictures(got.look, ids), count = (l: typeof look) => Object.values(l.faces).flat().length, left = got.left + count(got.look) - count(look)
      setList((l) => [...l, { id, name, saved: Date.now(), look }])
      if (left) void tell(`Part of ${name} was left out`, <p>{left === 1 ? "One icon or picture couldn't" : `${left} icons and pictures couldn't`} be read.</p>)
    } catch (e) { void tell("That file couldn't be imported", <p>{(e as Error).message}</p>) }
  }
  return (
    <section className="card templates">
      <h2>Dice templates</h2>
      {list.map((t) => (
        <div key={t.id} className="template">
          {naming === t.id ? <Name start={t.name} yes="Rename" taken={(n) => list.some((x) => x.id !== t.id && sameName(n, x.name))} done={(name) => { setList((l) => l.map((x) => (x.id === t.id ? { ...x, name, saved: Date.now() } : x))); setNaming(null) }} cancel={() => setNaming(null)} /> : (
            <div className="setting-row">
              <div className="row tight dice-template"><Swatches t={t} theme={theme} /><strong>{t.name}</strong></div>
              <div className="row tight">
                {inUse(t) ? <button className="on" disabled>In use</button> : <button onClick={() => void use(t)}>Use</button>}
                <button onClick={() => void send(t)}>Download</button>
                <button onClick={() => setNaming(t.id)}>Rename</button>
                <button className="danger" onClick={() => void remove(t)}>Delete</button>
              </div>
            </div>
          )}
        </div>
      ))}
      {naming === 'new' ? <Name start="" yes="Save template" taken={() => false} done={(n) => void save(n)} cancel={() => setNaming(null)} />
        : <div className="row wrap mt">
          <button onClick={() => setNaming('new')}>+ Save this look as a template</button>
          <label className="button-like">Import a template<input type="file" accept=".json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void load(f) }} /></label>
        </div>}
    </section>
  )
}

/** The set's colours, then those of the dice with their own. */
function Swatches({ t, theme }: { t: DiceTemplate; theme: Record<string, string> }) {
  const own = DICE_KINDS.filter((k) => t.look.own[k])
  return <>{own.length < DICE_KINDS.length && <Swatch skin={skinOf({ all: t.look.all, own: {} }, '20', theme)} text={own.includes('20') ? '' : '20'} />}{own.map((k) => <Swatch key={k} skin={skinOf(t.look, k, theme)} text={k} />)}</>
}

function Name({ start, yes, taken, done, cancel }: { start: string; yes: string; taken: (name: string) => boolean; done: (name: string) => void; cancel: () => void }) {
  const [name, setName] = useState(start), bad = taken(name)
  return (
    <form className="row wrap template-form" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !bad) done(name.trim()) }}>
      <input autoFocus aria-label="Template name" placeholder="Name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="on" disabled={!name.trim() || bad}>{yes}</button><button type="button" onClick={cancel}>Cancel</button>
      {bad && <span className="err small">Another template has this name.</span>}
    </form>
  )
}
