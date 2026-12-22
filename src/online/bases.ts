import type { Base } from './engine'

// The last copy of each character this browser and the online one agreed on (see merge.ts), kept in IndexedDB
// so that it doesn't use up the space characters themselves are saved in.

const DB = 'dnd-online', STORE = 'bases'

function open(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}

export async function getBase(key: string): Promise<Base | undefined> {
  const db = await open()
  try {
    return await new Promise((res, rej) => {
      const r = db.transaction(STORE).objectStore(STORE).get(key)
      r.onsuccess = () => res(r.result as Base | undefined)
      r.onerror = () => rej(r.error)
    })
  } finally { db.close() }
}

export async function putBase(key: string, base: Base | undefined): Promise<void> {
  const db = await open()
  try {
    await new Promise<void>((res, rej) => {
      const t = db.transaction(STORE, 'readwrite')
      if (base) t.objectStore(STORE).put(base, key)
      else t.objectStore(STORE).delete(key)
      t.oncomplete = () => res()
      t.onerror = () => rej(t.error)
      t.onabort = () => rej(t.error)
    })
  } finally { db.close() }
}
