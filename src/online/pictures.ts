import { getImage, lendImage } from '../engine/images'
import type { Campaign } from './campaigns'
import { getPartyPicture } from './party'
import { connection, hash, onlineState, onOnline } from './session'
import { stashOf } from './stash'

// Pictures in a campaign's own things: storage and its sheets, roles' icons, and the DM's notes. Each is kept in the folder of whoever
// added it, <user>/<campaign>/, and named after what's in it.

const HOUR = 3600_000

/** Put pictures online. Gives where each is kept: as before for those that haven't changed. `used`: what else is in use, to clear up around it. */
export async function sendPictures(campaign: string, ids: string[], had: Record<string, string>, used?: string): Promise<Record<string, string>> {
  const c = await connection(), user = onlineState().user?.id, out: Record<string, string> = {}
  if (!c || !user) throw new Error('offline')
  let sent = false
  for (const id of ids) {
    const url = await getImage(id), name = url && `${id}-${await hash(url)}`
    if (!name || had[id]?.endsWith(`/${name}`)) { if (had[id]) out[id] = had[id]; continue }
    const path = `${user}/${campaign}/${name}`
    if (!await c.upload(path, url)) throw new Error("A picture couldn't be saved online. It may be too big, or there may be no room left for more (20 MB in each campaign).")
    out[id] = path; sent = true
  }
  if (sent && used !== undefined) void (async () => {
    // those nothing uses any more, but not ones just added somewhere else
    const old = (await c.files(`${user}/${campaign}`)).filter((f) => Date.now() - f.created > HOUR && !used.includes(f.name) && !Object.values(out).some((p) => p.endsWith(`/${f.name}`)))
    if (old.length) await c.remove(old.map((f) => `${user}/${campaign}/${f.name}`))
  })().catch(() => { /* it's tried again after the next one */ })
  return out
}

/** Pictures that couldn't be fetched, by id: the page had only just opened, or the connection dropped. */
const waiting = new Map<string, string>()
let watching = false
/** Fetch someone else's picture to show here. If that fails, it's tried again once signed in, and after each sync that works. */
export function showPicture(id: string, path: string) {
  if (!watching) { watching = true; onOnline(retry) }
  waiting.delete(id)
  lendImage(id, path, () => getPartyPicture(path)).catch(() => waiting.set(id, path))
}
function retry() {
  const { phase, sync } = onlineState()
  if (phase !== 'in' || (sync !== 'waiting' && sync !== 'saved')) return
  for (const [id, path] of [...waiting]) showPicture(id, path)
}
export const showPictures = (files: Record<string, string> | undefined) => { for (const [id, path] of Object.entries(files ?? {})) showPicture(id, path) }
/** Where the campaign's storage and roles mention pictures. */
export const stashPictures = (c: Campaign) => JSON.stringify([stashOf(c).bases.map((b) => [b.data?.pic, b.data?.sheet?.pictures]), stashOf(c).roles.map((r) => r.icon)])
