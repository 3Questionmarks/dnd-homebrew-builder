import { useEffect, useState } from 'react'
import { fileToDataUrl, imageIdsIn, newImageId, putImage, shrinkImage } from '../engine/images'
import type { Campaign } from '../online/campaigns'
import { setBaseHp } from '../online/party'
import { sendPictures, showPicture, showPictures, storagePictures } from '../online/pictures'
import { may, storageData, type Base, type Picture, type StorageData, type StorageSheet } from '../online/stash'
import { uid } from '../state'
import { AccessCtx } from './access'
import { NotesAbout } from './DmNotes'
import { SidePanel, useCampaignView } from './PartyStash'
import { RichEditor } from './RichEditor'
import { usePicture } from './usePicture'
import { useTask } from './useTask'

/** A storage's own picture, fetched when it's first shown. */
export function BasePicture({ pic, className }: { pic?: Picture; className?: string }) {
  const src = usePicture(pic?.img), { img, file } = pic ?? {}
  useEffect(() => { if (img && file) showPicture(img, file) }, [img, file])
  return src ? <img className={className} src={src} alt="" /> : null
}

export const hasSheet = (b: Base) => { const d = storageData(b); return !!(d.sheet || d.pic) }
const mod = (n: number) => { const m = Math.floor((n - 10) / 2); return m < 0 ? `−${-m}` : `+${m}` }

/** Everything there is to know about a cart, an animal or a place. */
export function StorageSheetPanel({ campaign: c, base, onClose, edit }: { campaign: Campaign; base: Base; onClose: () => void; edit?: () => void }) {
  const d = storageData(base), s = d.sheet, { reg } = useCampaignView(c), pictures = JSON.stringify(s?.pictures ?? {})
  useEffect(() => showPictures(JSON.parse(pictures)), [pictures])
  const scores = reg.rules.abilities.filter((a) => s?.abilities?.[a.id] !== undefined)
  return (
    <SidePanel title={base.name} onClose={onClose}>
      <BasePicture pic={d.pic} className="place-pic" />
      {s?.what && <p className="muted">{s.what}</p>}
      {s?.type === 'creature' && <>
        <div className="pc-stats place-stats">{s.ac !== undefined && <span><small>AC</small><b>{s.ac}</b></span>}{s.max !== undefined && <span><small>Hit Points</small><Hp campaign={c} base={base} sheet={s} /></span>}{s.speed && <span><small>Speed</small><b>{s.speed}</b></span>}</div>
        {scores.length > 0 && <div className="pc-scores place-stats">{scores.map((a) => <span key={a.id} title={a.name} style={{ '--ab': a.color } as React.CSSProperties}><small>{a.abbr}</small><b>{mod(s.abilities![a.id])}</b><small>{s.abilities![a.id]}</small></span>)}</div>}
      </>}
      {d.text && <p className="place-text">{d.text}</p>}
      {s?.html && <AccessCtx.Provider value={{ readOnly: true, hidden: [] }}><RichEditor id={base.id} value={s.html} minRows={1} onChange={() => {}} /></AccessCtx.Provider>}
      {s?.who && s.who.length > 0 && <><h4>Who is there</h4><ul className="join-notes">{s.who.map((w) => <li key={w.id}><b>{c.members.find((m) => m.character === w.character)?.name ?? w.name}</b>{w.note && ` · ${w.note}`}</li>)}</ul></>}
      {c.is_dm && <NotesAbout campaign={c} link={{ kind: 'storage', id: base.id }} />}
      {edit && <p><button onClick={edit}>Edit</button></p>}
    </SidePanel>
  )
}
function Hp({ campaign: c, base, sheet: s }: { campaign: Campaign; base: Base; sheet: StorageSheet }) {
  const t = useTask(), [text, setText] = useState<string>(), hp = s.hp ?? s.max!
  if (!may(c, 'storage')) return <b>{hp} / {s.max}</b>
  const save = () => { const n = Math.round(+(text ?? '')); if (text?.trim() && n >= 0 && n !== hp) void t.run(() => setBaseHp(c.id, base.id, n)).then(() => setText(undefined)); else setText(undefined) }
  return <b><input className="num-box" type="number" min={0} aria-label={`${base.name}'s Hit Points`} title={t.error || undefined} disabled={t.busy} value={text ?? hp} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /> / {s.max}</b>
}

type Num = 'ac' | 'hp' | 'max'
const num = (v: string) => (v === '' ? undefined : Math.min(100000, Math.max(0, Math.round(+v) || 0)))
/** The part of storage's form for its picture and sheet. */
export function SheetFields({ campaign: c, data: d, put }: { campaign: Campaign; data: StorageData; put: (p: Partial<StorageData>) => void }) {
  const { reg } = useCampaignView(c), s = d.sheet, set = (p: Partial<StorageSheet>) => put({ sheet: { ...s!, ...p } }), [name, setName] = useState(''), [had] = useState(s), pictures = JSON.stringify(had?.pictures ?? {})
  useEffect(() => showPictures(JSON.parse(pictures)), [pictures])
  const box = (k: Num, label: string) => <label>{label}<input type="number" min={0} value={s?.[k] ?? ''} onChange={(e) => set({ [k]: num(e.target.value) })} /></label>
  const pick = async (f?: File) => { if (!f?.type.startsWith('image/')) return; const img = newImageId(); await putImage(img, await shrinkImage(await fileToDataUrl(f))); put({ pic: { img, file: '' } }) }
  const here = s?.who ?? [], add = (w: { name: string; character?: string }) => set({ who: [...here, { id: uid(), ...w }] })
  return (
    <div className="sinv-edit">
      <div className="wide"><span className="lbl">Picture</span><BasePicture pic={d.pic} className="place-pic" />
        <div className="row"><label className="button">{d.pic ? 'Change' : 'Add a picture'}<input type="file" accept="image/*" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = '' }} /></label>{d.pic && <button type="button" onClick={() => put({ pic: undefined })}>Remove picture</button>}</div></div>
      <div className="wide"><span className="lbl">Sheet</span><div className="seg">{([[undefined, 'None'], ['creature', 'Vehicle or creature'], ['location', 'Location']] as const).map(([id, n]) => <button key={n} type="button" className={s?.type === id ? 'on' : ''} aria-pressed={s?.type === id} onClick={() => put({ sheet: id && { ...(s ?? had), type: id } })}>{n}</button>)}</div></div>
      {s && <label className="wide">What it is<input maxLength={80} placeholder={s.type === 'creature' ? 'Medium beast' : 'Tavern'} value={s.what ?? ''} onChange={(e) => set({ what: e.target.value || undefined })} /></label>}
      {s?.type === 'creature' && <>{box('ac', 'AC')}<label>Speed<input maxLength={60} value={s.speed ?? ''} onChange={(e) => set({ speed: e.target.value || undefined })} /></label>{box('hp', 'Hit Points')}{box('max', 'Hit Point maximum')}
        <div className="wide"><span className="lbl">Abilities</span><div className="place-abilities">{reg.rules.abilities.map((a) => <label key={a.id}>{a.abbr}<input type="number" min={0} max={99} aria-label={a.name} value={s.abilities?.[a.id] ?? ''} onChange={(e) => { const n = num(e.target.value), { [a.id]: _old, ...rest } = s.abilities ?? {}; void _old; set({ abilities: n === undefined ? rest : { ...rest, [a.id]: n } }) }} /></label>)}</div></div></>}
      {s?.type === 'location' && <div className="wide"><span className="lbl">Who is there</span>
        {here.map((w) => <div key={w.id} className="row tight"><b>{c.members.find((m) => m.character === w.character)?.name ?? w.name}</b><input className="grow" maxLength={120} aria-label={`About ${w.name}`} placeholder="Innkeeper" value={w.note ?? ''} onChange={(e) => set({ who: here.map((x) => (x.id === w.id ? { ...x, note: e.target.value || undefined } : x)) })} /><button type="button" className="linkish" aria-label={`Remove ${w.name}`} onClick={() => set({ who: here.filter((x) => x.id !== w.id) })}>✕</button></div>)}
        <form className="row tight" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { add({ name: name.trim() }); setName('') } }}><input className="grow" maxLength={60} aria-label="Someone who is there" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} /><button disabled={!name.trim()}>Add</button>
          <select aria-label="One of the party" value="" onChange={(e) => { const m = c.members.find((x) => x.character === e.target.value); if (m) add({ name: m.name, character: m.character }) }}><option value="">Party</option>{c.members.filter((m) => !here.some((w) => w.character === m.character)).map((m) => <option key={m.character} value={m.character}>{m.name}</option>)}</select></form></div>}
      {s && <div className="wide"><span className="lbl">Notes</span><div className="rich-field"><RichEditor value={s.html ?? ''} minRows={4} onChange={(html) => set({ html: html || undefined })} /></div></div>}
    </div>
  )
}

/** Put a form's pictures online, and give the sheet and picture as they're saved: null takes one away. */
export async function sheetToSave(c: Campaign, d: StorageData, base?: Base): Promise<{ pic?: Picture | null; sheet?: StorageSheet | null }> {
  if (!('notes' in c)) return {} // the database has no place for them yet
  const was = base && storageData(base), ids = d.sheet?.html ? imageIdsIn(d.sheet.html) : [], had = { ...d.sheet?.pictures, ...(d.pic?.file && { [d.pic.img]: d.pic.file }) }
  // notes keep pictures in the same folder, so the DM's are only cleared up from there
  const sent = d.pic || ids.length ? await sendPictures(c.id, [...ids, ...(d.pic ? [d.pic.img] : [])], had, c.is_dm ? undefined : storagePictures(c)) : {}
  const pic = d.pic && sent[d.pic.img] ? { img: d.pic.img, file: sent[d.pic.img] } : null, { pictures: _p, ...rest } = d.sheet ?? { type: 'location' as const }
  void _p
  const inText = Object.fromEntries(ids.filter((id) => sent[id]).map((id) => [id, sent[id]]))
  return { ...((pic || was?.pic) && { pic }), ...((d.sheet || was?.sheet) && { sheet: d.sheet ? JSON.parse(JSON.stringify({ ...rest, ...(ids.length && { pictures: inText }) })) as StorageSheet : null }) }
}
