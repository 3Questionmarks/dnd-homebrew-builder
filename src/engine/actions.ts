import type { Computed } from './compute'
import type { Character } from './types'

// What a turn's actions are spent on, in turn-based mode.

export type Kind = 'action' | 'bonus' | 'reaction'
export const KIND_NAME: Record<Kind, string> = { action: 'Action', bonus: 'Bonus Action', reaction: 'Reaction' }

/** Why you can't take this kind right now (Incapacitated…), or '' */
export const blockedKind = (comp: Computed, kind: string) => (comp.economyBlocked[kind as Kind] ?? []).join(', ')

/** Spend one slot of this kind: the normal one first, then an extra (Haste, Action Surge). */
export function spendSlot(c: Character, comp: Computed, kind: Kind): Character {
  if (blockedKind(comp, kind) || !c.turnBased) return c // out of turn-based mode nothing is counted
  const used = c.turnUsed ?? {}
  const slot = comp.economy.find((s) => s.kind === kind && !used[s.id])
  return slot ? { ...c, turnUsed: { ...used, [slot.id]: 1 } } : c
}

/** Whether there's one of these left to spend. Out of turn-based mode there always is. */
export const slotLeft = (c: Character, comp: Computed, kind: Kind) => !blockedKind(comp, kind) && (!c.turnBased || comp.economy.some((s) => s.kind === kind && !c.turnUsed?.[s.id]))
/** Take an action by name (Search, a feature): spends its slot, and remembers it was taken this turn. */
export function takeAction(c: Character, comp: Computed, kind: Kind, name: string): Character {
  const next = spendSlot(c, comp, kind)
  return next === c ? c : { ...next, turnUsed: { ...next.turnUsed, [`did:${name}`]: 1 } }
}
export const tookIt = (c: Character, name: string) => !!c.turnUsed?.[`did:${name}`]

/**
 * Make one attack: the first attack of an Attack action spends an action (and gives you the rest of
 * your Extra Attack attacks); later ones use those up. ok = false when there's no action left.
 */
export function takeAttack(c: Character, comp: Computed, kind: Kind | 'free' = 'action'): { char: Character; ok: boolean; note: string } {
  const used = c.turnUsed ?? {}
  if (kind === 'free') return { char: c, ok: true, note: 'made without using an action' }
  if (!c.turnBased) {
    const why = blockedKind(comp, kind)
    return why ? { char: c, ok: false, note: `can't take ${KIND_NAME[kind]}s: ${why}` } : { char: c, ok: true, note: '' }
  }
  if (kind !== 'action') {
    // a Bonus Action attack (e.g. from a feature) or a Reaction (Opportunity Attack): one attack, one slot
    const why = blockedKind(comp, kind)
    if (why) return { char: c, ok: false, note: `can't take ${KIND_NAME[kind]}s: ${why}` }
    const slot = comp.economy.find((s) => s.kind === kind && !used[s.id])
    if (!slot) return { char: c, ok: false, note: `no ${KIND_NAME[kind]}s left this turn` }
    return { char: { ...c, turnUsed: { ...used, [slot.id]: 1 } }, ok: true, note: `your ${KIND_NAME[kind]}` }
  }
  const left = used.attacksLeft ?? 0
  if (left > 0) {
    const total = used.attacksTotal ?? comp.attacksPerAction
    return { char: { ...c, turnUsed: { ...used, attacksLeft: left - 1 } }, ok: true, note: `attack ${total - left + 1} of ${total}` }
  }
  const why = blockedKind(comp, 'action')
  if (why) return { char: c, ok: false, note: `can't take actions: ${why}` }
  const slot = comp.economy.find((s) => s.kind === 'action' && !used[s.id])
  if (!slot) return { char: c, ok: false, note: 'no actions left this turn' }
  const total = slot.attacks ?? comp.attacksPerAction
  return { char: { ...c, turnUsed: { ...used, [slot.id]: 1, attacksLeft: total - 1, attacksTotal: total } }, ok: true, note: total > 1 ? `attack 1 of ${total}` : '' }
}
