import { effectDef } from './effects'
import type { Character, Registry } from './types'

// The Ready action: something to do later as a Reaction. An effect with `readies` is on while it waits, so it ends when
// any effect lasting until your next turn does, and what's readied is in settings.readied. Without the effect that means
// nothing: it stays behind so a turn that hadn't started after all has it again.

/** Moving up to your Speed, the one thing to ready that isn't an action. */
export const MOVE = 'move'
export interface Readied { /** in the book of actions (ui/hotbar/book.ts), or MOVE */ id: string; name: string; /** the item it's from, so another of the same takes its place */ item?: string; /** what sets it off, in the player's words */ when?: string }

const waiting = (c: Character, reg: Registry) => (c.activeEffects ?? []).filter((id) => effectDef(reg, id)?.readies)

export const readiedOf = (c: Character, reg: Registry): Readied | undefined => (waiting(c, reg).length ? c.settings?.readied : undefined)
export const withReadied = (c: Character, readied: Readied): Character => ({ ...c, settings: { ...c.settings, readied } })
/** It was used, or let go. */
export function endReadied(c: Character, reg: Registry): Character {
  const over = waiting(c, reg)
  return over.length ? { ...c, activeEffects: c.activeEffects!.filter((id) => !over.includes(id)) } : c
}
