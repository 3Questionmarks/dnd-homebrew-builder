// Reactions offered when something happens to the character: which features fit what happened.
import type { Computed } from './compute'
import type { Feature, ReactionOn } from './types'

/** What happened: for damage, its types and whether each part was magical. */
export interface TriggerEvent { on: ReactionOn | 'drop-to-0'; parts?: { type?: string; magical?: boolean }[] }

export const REACTION_ONS: [ReactionOn | 'drop-to-0', string][] = [['damaged', 'You take damage'], ['drop-to-0', "You're reduced to 0 Hit Points"], ['temp-lost', 'You lose Temporary Hit Points'],
  ['temp-gained', 'You gain Temporary Hit Points'], ['healed', "You're healed"], ['dealt', 'You deal damage'], ['hit', 'You hit with an attack'], ['was-hit', "You're hit by an attack"]]

/** Whether a feature's trigger fits what happened: the same kind, and damage of its types and magic. */
export function fits(t: Feature['trigger'], e: TriggerEvent): boolean {
  if (!t || t.on !== e.on) return false
  if (!t.types?.length && !t.magic) return true
  return (e.parts ?? []).some((p) => (!t.types?.length || (!!p.type && t.types.includes(p.type))) && (!t.magic || (t.magic === 'magical') === !!p.magical))
}

/** Reactions that fit: features used as a Reaction whose trigger fits, but not ones the damage menu offers already (they change the damage). */
export const reactionsFor = (comp: Computed, e: TriggerEvent) =>
  comp.actions.filter((a) => a.feature.feature.action === 'reaction' && fits(a.feature.feature.trigger, e) && !a.feature.feature.trigger?.setHp
    && !(e.on === 'damaged' && (a.feature.feature.effects ?? []).some((x) => x.lessDamage)))

/** Damage parts of an attack's damage type ("1d6 fire + 2d8 radiant" → fire, radiant), all magical or not as the attack is. */
export const attackParts = (damageType: string | undefined, magical?: boolean) =>
  (damageType ?? '').split(' + ').map((x) => x.trim().split(' ').at(-1) ?? '').filter(Boolean).map((type) => ({ type, magical }))

// the sheet listens for what happens to its character
type Listener = (charId: string, e: TriggerEvent) => void
const listeners = new Set<Listener>()
export const onTrigger = (f: Listener) => { listeners.add(f); return () => { listeners.delete(f) } }
export const fireTrigger = (charId: string, e: TriggerEvent) => { for (const f of listeners) f(charId, e) }
