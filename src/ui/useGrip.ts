import { grips } from '../engine/equipment'
import type { TabProps } from './common'

/** How each Versatile weapon is held, and changing it. */
export function useGrip({ char, update, reg, comp }: TabProps) {
  const gear = comp.gear, byHands = gear && grips(char, reg, gear.limits)
  return {
    gripOf: (u: string) => (byHands ? byHands.get(u) ?? { two: false, can: false } : { two: !!char.twoHanded?.includes(u), can: true }),
    setTwoH: (u: string, on: boolean) => update((c) => gear ? { ...c, inventory: c.inventory.map((e) => (e.uid === u ? { ...e, oneHand: on ? undefined : true } : e)) } : ({ ...c, twoHanded: on ? [...new Set([...(c.twoHanded ?? []), u])] : (c.twoHanded ?? []).filter((x) => x !== u) })),
  }
}
