import { useState } from 'react'
import { handling, hold, payFor, sheathe, takeOff, toggle, toSide, wear, wearStop } from '../engine/equipment'
import { itemOf } from '../engine/compute'
import { heldBy } from '../engine/curses'
import { meldedOf } from '../engine/shape'
import { askLift } from './askLift'
import type { Character } from '../engine/types'
import { ask } from './Ask'
import type { TabProps } from './common'

/** What was worked out, over the sheet as it is now: it may have changed while a question was open. */
export const put = (done: Character) => (c: Character): Character => ({ ...c, inventory: done.inventory, turnUsed: done.turnUsed })

/** Moving equipment about with the equipment slots rule: enforces the limits, and in turn-based mode what drawing and stowing takes. */
export function useGear({ char, update, reg, comp }: TabProps) {
  const [note, setNote] = useState('')
  const limits = comp.gear?.limits, melded = meldedOf(char, reg)
  /** Carried when it took on its form: part of the form until it ends. */
  const meld = (u: string | undefined) => (u && melded?.has(u) ? `It's melded into your form${comp.shape ? ` (${comp.shape.block.name})` : ''}` : '')
  /** `next` with what it takes spent, once the player agrees where the turn doesn't have it left. Null = leave it. */
  const paid = async (next: Character, attack = false, thrown = false): Promise<{ char: Character; note: string } | null> => {
    if (!limits) return { char: next, note: '' }
    const work = handling(char, next, reg, limits)
    // a Thrown weapon is drawn as part of throwing it, whatever the attack takes
    const pay = payFor(next, comp, thrown && !attack ? { ...work, items: Math.max(0, work.items - 1) } : work, attack)
    if (pay.ok) return pay
    return await ask({ title: 'Swap anyway?', yes: 'Swap anyway', body: <p>{pay.note}.</p> }) ? { char: next, note: '' } : null
  }
  /** The item is cursed and won't come off: only once the curse is lifted. */
  const stuck = async (next: Character): Promise<boolean> => {
    const by = next.inventory.map((e) => (e.equipped ? undefined : heldBy(char, reg, e.uid))).find((x) => x?.curse.worn && x.e?.equipped)
    if (!by) return false
    await askLift(update, reg, by)
    return true
  }
  const go = async (next: Character | null, why = '') => {
    if (!next || next === char) { setNote(why); return }
    if (await stuck(next)) return
    const p = await paid(next)
    if (p) { update(put(p.char)); setNote(p.note) }
  }
  /** Ready to attack with this item: drawn if it's a side arm. Null when the player decides against it. */
  const drawn = async (uid: string | undefined, attack: boolean): Promise<{ char: Character; note: string } | null> => {
    if (meld(uid)) { await ask({ title: meld(uid), yes: 'OK', body: <p>Only what you got since can be used until the form ends.</p> }); return null }
    if (!limits || !uid || comp.gear!.hands.includes(uid) || comp.gear!.afloat.includes(uid)) return { char, note: '' }
    const next = hold(char, reg, limits, uid), e = char.inventory.find((x) => x.uid === uid), name = (e && itemOf(reg, e)?.name) ?? 'it'
    if (!next) return await ask({ title: `Attack with ${name} anyway?`, yes: 'Attack anyway', body: <p>You don't have enough hands to hold it.</p> }) ? { char, note: '' } : null
    if (handling(char, next, reg, limits).shields && !await ask({ title: `Take off your Shield for ${name}?`, yes: 'Take it off', body: <p>Your Armor Class goes down without it.</p> })) return null
    const p = await paid(next, attack, !!e && !!itemOf(reg, e)?.properties?.includes('thrown'))
    return p && { char: p.char, note: [`Drew ${name}`, p.note].filter(Boolean).join('. ') }
  }
  return {
    note, setNote, drawn,
    /** The Equip button. Without the rule: one suit of armor and one Shield, and as much else as you like. */
    toggleEquip: (u: string) => {
      if (meld(u)) return void setNote(meld(u))
      if (limits) { const t = toggle(char, reg, limits, u); return void go(t.char, t.why) }
      const by = char.inventory.find((e) => e.uid === u)?.equipped ? heldBy(char, reg, u) : undefined
      if (by?.curse.worn) return void askLift(update, reg, by)
      const why = wearStop(char, reg, u)
      if (why) { setNote(why); return }
      update((c) => {
        const e = c.inventory.find((x) => x.uid === u)!, it = itemOf(reg, e), on = !e.equipped
        if (on && e.in) return c // must be on your person to equip
        if (on && it && (it.type === 'armor' || it.type === 'shield')) for (const o of c.inventory) if (o !== e && itemOf(reg, o)?.type === it.type) o.equipped = false
        e.equipped = on
        return c
      })
    },
    /** Why the Equip button wouldn't do anything, or ''. */
    blocked: (u: string) => meld(u) || (char.inventory.find((e) => e.uid === u)?.equipped ? '' : limits ? toggle(char, reg, limits, u).why ?? '' : wearStop(char, reg, u)),
    hold: (u: string, at?: number) => meld(u) ? void setNote(meld(u)) : limits && go(hold(char, reg, limits, u, at), "You don't have enough hands to hold it"),
    /** Free the hand, keeping it as the item's place. `hold` draws it again. */
    sheathe: (u: string) => meld(u) ? void setNote(meld(u)) : limits && go(sheathe(char, reg, limits, u)),
    side: (u: string) => meld(u) ? void setNote(meld(u)) : limits && go(toSide(char, reg, limits, u), 'There is no room for another side arm'),
    wear: (u: string, at?: string, instead?: string) => meld(u) ? void setNote(meld(u)) : limits && go(wear(char, reg, limits, u, at, instead), wearStop(char, reg, u, [instead]) || 'There is no room for it'),
    off: (u: string) => meld(u) ? void setNote(meld(u)) : limits && go(takeOff(char, reg, limits, u)),
  }
}
