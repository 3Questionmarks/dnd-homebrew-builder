import { useEffect, useRef, useState } from 'react'
import { fileToDataUrl, getImage, newImageId, putImage, shrinkImage } from '../engine/images'
import type { Character } from '../engine/types'
import { useAccess } from './access'
import { Crop, cropImage, type CropBox } from './Crop'

/** The character's portrait: click to add, change, crop or remove it. */
export function Portrait({ char, update, size = 'big' }: { char: Character; update: (f: (c: Character) => Character) => void; size?: 'big' | 'small' }) {
  const p = char.portrait, others = !!useAccess()
  const [src, setSrc] = useState<string>()
  const [menu, setMenu] = useState(false)
  const [crop, setCrop] = useState<{ src: string; whole: boolean; start?: CropBox; within?: Element | null } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    let on = true
    const show = () => { if (p?.img) getImage(p.img).then((v) => on && setSrc(v)); else setSrc(undefined) }
    const arrived = (e: Event) => { if ((e as CustomEvent<string>).detail === p?.img) show() }
    show(); window.addEventListener('dnd-image', arrived)
    return () => { on = false; window.removeEventListener('dnd-image', arrived) }
  }, [p?.img, p?.crop])
  const set = (portrait: Character['portrait']) => update((c) => ({ ...c, portrait }))

  const choose = async (f?: File) => {
    if (!f) return
    const url = await shrinkImage(await fileToDataUrl(f))
    const id = newImageId(); await putImage(id, url)
    set({ img: id }); setSrc(url); setMenu(false)
  }
  const openCrop = async () => {
    if (!p) return
    // the uncropped original stays on the computer it was added on: without it, crop what there is
    const full = p.orig ? await getImage(p.orig) : undefined, orig = full ?? src
    if (!orig) return
    const c = full ? p.crop?.split(',').map(Number) : undefined
    setCrop({ src: orig, whole: !!full, within: file.current?.closest('dialog'), start: c?.length === 4 ? { x: c[0], y: c[1], w: c[2], h: c[3] } : undefined }); setMenu(false)
  }
  const apply = async (b: CropBox) => {
    if (!p || !crop) return
    let orig = p.orig && (await getImage(p.orig)) ? p.orig : undefined
    if (!orig) { orig = newImageId(); await putImage(orig, crop.src) }
    const url = await cropImage(crop.src, b), id = newImageId()
    await putImage(id, url)
    set({ img: id, orig, crop: [b.x, b.y, b.w, b.h].map((v) => v.toFixed(4)).join(',') }); setSrc(url); setCrop(null)
  }
  const reset = () => { if (p?.orig) set({ img: p.orig }); setCrop(null) }

  // pictures are added by the player they belong to
  if (others) return <div className={`portrait ${size}`}><span className="portrait-pic">{src ? <img src={src} alt={`${char.name} portrait`} /> : <span>No portrait</span>}</span></div>
  return (
    <div className={`portrait ${size}`}>
      <button type="button" className="portrait-pic" onClick={() => (p ? setMenu(!menu) : file.current?.click())} title={p ? 'Change, crop or remove the portrait' : 'Add a portrait'}>
        {src ? <img src={src} alt={`${char.name} portrait`} /> : <span>+ Portrait</span>}
      </button>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} />
      {menu && <div className="portrait-menu" onMouseLeave={() => setMenu(false)}>
        <button type="button" onClick={() => file.current?.click()}>Choose another picture</button>
        <button type="button" onClick={openCrop}>✂ Crop</button>
        <button type="button" className="danger" onClick={() => { set(undefined); setMenu(false) }}>Remove</button>
      </div>}
      {crop && <Crop src={crop.src} start={crop.start} onApply={apply} onReset={crop.whole ? reset : undefined} onClose={() => setCrop(null)} within={crop.within} />}
    </div>
  )
}
