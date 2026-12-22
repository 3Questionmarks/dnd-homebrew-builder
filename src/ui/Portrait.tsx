import { useEffect, useRef, useState } from 'react'
import { fileToDataUrl, getImage, newImageId, putImage, shrinkImage } from '../engine/images'
import type { Character } from '../engine/types'
import { Crop, cropImage, type CropBox } from './Crop'

/** The character's portrait: click to add, change, crop or remove it. */
export function Portrait({ char, update, size = 'big' }: { char: Character; update: (f: (c: Character) => Character) => void; size?: 'big' | 'small' }) {
  const p = char.portrait
  const [src, setSrc] = useState<string>()
  const [menu, setMenu] = useState(false)
  const [crop, setCrop] = useState<{ src: string; start?: CropBox } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => { let on = true; if (p?.img) getImage(p.img).then((v) => on && setSrc(v)); else setSrc(undefined); return () => { on = false } }, [p?.img, p?.crop])
  const set = (portrait: Character['portrait']) => update((c) => ({ ...c, portrait }))

  const choose = async (f?: File) => {
    if (!f) return
    const url = await shrinkImage(await fileToDataUrl(f))
    const id = newImageId(); await putImage(id, url)
    set({ img: id }); setSrc(url); setMenu(false)
  }
  const openCrop = async () => {
    if (!p) return
    const orig = p.orig ? await getImage(p.orig) : src
    if (!orig) return
    const c = p.crop?.split(',').map(Number)
    setCrop({ src: orig, start: c?.length === 4 ? { x: c[0], y: c[1], w: c[2], h: c[3] } : undefined }); setMenu(false)
  }
  const apply = async (b: CropBox) => {
    if (!p || !crop) return
    let orig = p.orig
    if (!orig) { orig = newImageId(); await putImage(orig, crop.src) }
    const url = await cropImage(crop.src, b), id = newImageId()
    await putImage(id, url)
    set({ img: id, orig, crop: [b.x, b.y, b.w, b.h].map((v) => v.toFixed(4)).join(',') }); setSrc(url); setCrop(null)
  }
  const reset = () => { if (p?.orig) set({ img: p.orig }); setCrop(null) }

  return (
    <div className={`portrait ${size}`}>
      <button className="portrait-pic" onClick={() => (p ? setMenu(!menu) : file.current?.click())} title={p ? 'Change, crop or remove the portrait' : 'Add a portrait'}>
        {src ? <img src={src} alt={`${char.name} portrait`} /> : <span>+ Portrait</span>}
      </button>
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { choose(e.target.files?.[0]); e.target.value = '' }} />
      {menu && <div className="portrait-menu" onMouseLeave={() => setMenu(false)}>
        <button onClick={() => file.current?.click()}>Choose another picture</button>
        <button onClick={openCrop}>✂ Crop</button>
        <button className="danger" onClick={() => { set(undefined); setMenu(false) }}>Remove</button>
      </div>}
      {crop && <Crop src={crop.src} start={crop.start} onApply={apply} onReset={p?.orig ? reset : undefined} onClose={() => setCrop(null)} />}
    </div>
  )
}
