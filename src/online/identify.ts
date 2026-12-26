import { useSyncExternalStore } from 'react'
import { itemOf } from '../engine/compute'
import type { Character, InventoryEntry } from '../engine/types'
import { notify } from '../notices'
import { getStored, onStored } from '../state'
import { campaignOf, campaigns, registryFor } from './campaigns'
import { FORMAT } from './config'
import { syncNow } from './session'

// When one of the player's characters has studied or attuned to an unidentified item, asks the database what it is. Only
// then does this browser get to know. When the DM hasn't said, the sheet lets the player pick it.

type Call = <T>(fn: string, args?: Record<string, unknown>) => Promise<T>

/** Items the DM hasn't said anything about, with the state of the party's things when that was asked: it's asked again when those change. */
let undecided: ReadonlyMap<string, number> = new Map()
const subs = new Set<() => void>()
const setUndecided = (m: ReadonlyMap<string, number>) => { undecided = m; subs.forEach((f) => f()) }
/** When each was last asked about, so one that can't be answered isn't asked about over and over. */
const asked = new Map<string, number>()
const known = (id: string) => undecided.has(id)
/** Whether the DM is known not to have said what this is. */
export const useUndecided = (e: InventoryEntry) => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f) } }, () => !!e.unid && known(e.unid.id))

const studied = (c: Character) => c.inventory.filter((e) => e.unid?.done)
/** Looks right away when an item has just been identified on a sheet. */
export const onIdentified = (fn: () => void) => onStored((k) => {
  if (k === 'chars' && getStored<Character[]>('chars', []).some((c) => campaigns().ids[c.id] && studied(c).some((e) => !known(e.unid!.id) && Date.now() - (asked.get(e.uid) ?? 0) > 10_000))) fn()
})

export async function takeIdentified(call: Call) {
  for (const { id, inventory } of getStored<Character[]>('chars', [])) {
    const c = campaignOf(id), online = campaigns().ids[id]
    // a database without the update has nothing to say
    if (!c?.things || !online || !inventory.length) continue
    const version = c.things.version, ask = studied({ inventory } as Character).filter((e) => undecided.get(e.unid!.id) !== version)
    if (!ask.length) continue
    if (!await syncNow()) return // the database goes by the saved sheet
    let any = false
    for (const e of ask) {
      asked.set(e.uid, Date.now())
      const was = itemOf(registryFor(id), e)?.name ?? 'an item'
      try {
        const name = await call<string | null>('identify_item', { p_campaign: c.id, p_character: online, p_uid: e.uid, p_name: was, p_format: FORMAT })
        if (name) { any = true; notify([{ tray: 'party', kind: 'items', id: `identified-${e.unid!.id}-${e.uid}`, who: was, text: `is ${name}` }], 12_000) }
        else setUndecided(new Map(undecided).set(e.unid!.id, version))
      } catch (err) {
        const m = (err as Error).message
        if (/offline|signed_out/.test(m)) throw err
        if (/could not find the function|PGRST202/i.test(m)) setUndecided(new Map(undecided).set(e.unid!.id, version))
        // anything else is tried again at the next look
      }
    }
    if (any) await syncNow()
  }
}
