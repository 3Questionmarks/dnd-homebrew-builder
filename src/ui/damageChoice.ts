import type { ComputedAttack } from '../engine/compute'

/** The attack with the damage picked of those it can deal. */
export const withDamage = <T extends ComputedAttack | undefined>(a: T, i: number): T => {
  const c = a?.damageChoices?.[i]
  return c && i > 0 ? { ...a, damage: c.damage, damageType: c.damageType } : a
}
