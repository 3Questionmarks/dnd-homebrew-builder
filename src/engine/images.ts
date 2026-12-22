// Pictures in notes, backstory and the journal. They live in IndexedDB, which holds far more than localStorage
// (where characters are saved); the text only keeps <img data-img="id">. A cache keeps them ready to show.

const DB = 'dnd-images', STORE = 'images'
const cache = new Map<string, string>()

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

export async function putImage(id: string, dataUrl: string) {
  cache.set(id, dataUrl)
  const db = await open()
  await new Promise<void>((res, rej) => {
    const t = db.transaction(STORE, 'readwrite')
    t.objectStore(STORE).put(dataUrl, id)
    t.oncomplete = () => res()
    t.onerror = () => rej(t.error)
  })
}

export async function getImage(id: string): Promise<string | undefined> {
  if (cache.has(id)) return cache.get(id)
  try {
    const db = await open()
    const v = await new Promise<string | undefined>((res) => {
      const r = db.transaction(STORE).objectStore(STORE).get(id)
      r.onsuccess = () => res(r.result as string | undefined)
      r.onerror = () => res(undefined)
    })
    if (v) cache.set(id, v)
    return v
  } catch { return undefined }
}

export const newImageId = () => `img${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

/** The picture ids a saved character's text refers to. */
export const imageIdsIn = (text: string) => [...new Set([...text.matchAll(/data-(?:img|orig)=\\?"([\w-]+)\\?"/g)].map((m) => m[1]))]

/** Shrink a picture so its longer side is at most `max` px (photos as JPEG, the rest as PNG). */
export function shrinkImage(dataUrl: string, max = 1600): Promise<string> {
  return new Promise((res) => {
    const img = new Image()
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height))
      if (k >= 1 && dataUrl.length < 1.5e6) { res(dataUrl); return }
      const c = document.createElement('canvas')
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
      res(/^data:image\/(jpeg|jpg|webp)/.test(dataUrl) || dataUrl.length > 1.5e6 ? c.toDataURL('image/jpeg', 0.85) : c.toDataURL('image/png'))
    }
    img.onerror = () => res(dataUrl)
    img.src = dataUrl
  })
}

export const fileToDataUrl = (f: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f) })
