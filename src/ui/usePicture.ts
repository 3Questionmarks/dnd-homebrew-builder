import { useEffect, useState } from 'react'
import { getImage } from '../engine/images'

/** A stored picture, once it's loaded (or has arrived from online). */
export function usePicture(id?: string) {
  const [src, setSrc] = useState<{ id: string; url?: string }>()
  useEffect(() => {
    if (!id) return
    let on = true
    const show = () => { getImage(id).then((url) => on && setSrc({ id, url })).catch(() => {}) }
    const arrived = (e: Event) => { if ((e as CustomEvent<string>).detail === id) show() }
    show(); window.addEventListener('dnd-image', arrived)
    return () => { on = false; window.removeEventListener('dnd-image', arrived) }
  }, [id])
  return src && src.id === id ? src.url : undefined
}
