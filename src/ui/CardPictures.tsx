import { useEffect, useRef, useState } from 'react'
import { allCards } from '../engine/deck'
import { fileToDataUrl, newImageId, putImage } from '../engine/images'
import type { Registry } from '../engine/types'
import { NO_CARDS, type CardPictures as Pictures } from '../online/engine'
import { useStored } from '../state'
import { BACK, cardInName } from './cardArt'
import { Back, Front } from './DeckTable'

// The player's own pictures for cards, instead of the icons: all of them can be picked at once, and go to their cards by the files' names.

/** The longer side, in pixels. A card is never shown bigger, and a whole deck has to fit online. */
const MOST = 1000
async function smaller(file: File): Promise<string> {
  const img = new Image(), c = document.createElement('canvas')
  img.src = await fileToDataUrl(file)
  await img.decode()
  const k = Math.min(1, MOST / Math.max(img.width, img.height))
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  const g = c.getContext('2d')!
  g.imageSmoothingQuality = 'high'
  g.fillStyle = '#15111d'; g.fillRect(0, 0, c.width, c.height)
  g.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.86)
}

export function CardPictures({ reg }: { reg: Registry }) {
  const [open, setOpen] = useState(false), [own, setOwn] = useStored<Pictures>('cardPictures', NO_CARDS), some = Object.keys(own.pics).length > 0
  return <>
    {some && <div className="setting-row"><strong>Use your own pictures</strong><button type="button" className={`switch ${own.off ? '' : 'on'}`} aria-pressed={!own.off} aria-label="Use your own pictures" onClick={() => setOwn((o) => ({ ...o, off: !o.off }))}><span /></button></div>}
    <div className="row"><button type="button" onClick={() => setOpen(true)}>{some ? 'Change the pictures' : 'Add your own pictures'}</button></div>
    {open && <Editor reg={reg} close={() => setOpen(false)} />}
  </>
}

function Editor({ reg, close }: { reg: Registry; close: () => void }) {
  const box = useRef<HTMLDialogElement>(null), [own, setOwn] = useStored<Pictures>('cardPictures', NO_CARDS)
  const [loose, setLoose] = useState<{ name: string; url: string }[]>([]), [busy, setBusy] = useState(false), [bad, setBad] = useState<string[]>([])
  useEffect(() => { const d = box.current!; d.showModal(); return () => d.close() }, [])
  const all = allCards(reg).filter((i, n, l) => l.findIndex((x) => x.card!.icon === i.card!.icon) === n).map((i) => ({ key: i.card!.icon, title: i.card!.title, card: i.card! }))
  const slots = [...all, { key: BACK, title: 'Back', card: undefined }]
  const put = async (key: string, url: string) => {
    const id = newImageId()
    await putImage(id, url)
    setOwn((o) => ({ ...o, pics: { ...o.pics, [key]: id } }))
  }
  const take = (key: string) => setOwn((o) => { const { [key]: _, ...pics } = o.pics; void _; return { ...o, pics } })
  const add = async (files: File[], to?: string) => {
    setBusy(true); setBad([])
    const got = new Set<string>()
    for (const f of files) {
      try {
        const url = await smaller(f), key = to ?? cardInName(f.name, slots)
        // two for the same card: which one is the player's to say
        if (key && !got.has(key)) { got.add(key); await put(key, url) } else setLoose((l) => [...l, { name: f.name, url }])
      } catch { setBad((b) => [...b, f.name]) }
    }
    setBusy(false)
  }
  const picker = (label: string, multiple: boolean, to?: string) => <label className={`button ${busy ? 'off' : ''}`}>{label}<input type="file" accept="image/*" multiple={multiple} hidden disabled={busy} onChange={(e) => { const f = [...e.target.files!]; e.target.value = ''; if (f.length) void add(f, to) }} /></label>
  return (
    <dialog ref={box} className="deck-edit" aria-label="Card pictures" onCancel={(e) => { e.preventDefault(); e.stopPropagation(); close() }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => { if (e.key === 'Escape') e.stopPropagation() }}>
      <header><h3>Card pictures</h3></header>
      <div className="dk-edit-body">
        <div className="row wrap">{picker(busy ? 'Adding' : 'Add pictures', true)}</div>
        {bad.length > 0 && <p className="warn" role="alert">Couldn't be read: {bad.join(', ')}</p>}
        {loose.length > 0 && <ul className="dk-loose">{loose.map((p, i) => <li key={`${p.name}${i}`}><img src={p.url} alt="" /><span>{p.name}</span>
          <select aria-label={`The card ${p.name} is of`} value="" onChange={(e) => { void put(e.target.value, p.url); setLoose((l) => l.filter((x) => x !== p)) }}><option value="" disabled>Which card?</option>{slots.map((s) => <option key={s.key} value={s.key}>{s.title}{own.pics[s.key] ? ' (replace)' : ''}</option>)}</select>
          <button type="button" className="linkish" aria-label={`Leave out ${p.name}`} onClick={() => setLoose((l) => l.filter((x) => x !== p))}>✕</button></li>)}</ul>}
        <ul className="dk-tiles dk-pics">{slots.map((s) => <li key={s.key} className="in"><span className="dk-tile">{s.card ? <Front card={s.card} own /> : <Back own />}</span><span className="small">{s.title}</span>
          <span className="dk-tile-acts">{picker(own.pics[s.key] ? 'Change' : 'Add', false, s.key)}{own.pics[s.key] && <button type="button" aria-label={`Remove the picture of ${s.title}`} onClick={() => take(s.key)}>✕</button>}</span></li>)}</ul>
      </div>
      <footer className="ask-acts"><button type="button" className="on" onClick={close}>Done</button></footer>
    </dialog>
  )
}
