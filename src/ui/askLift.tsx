import { liftCurse, type Curse } from '../engine/curses'
import type { Character, Registry } from '../engine/types'
import { ask } from './Ask'

/** A cursed item can't be given up until something like Remove Curse has been cast. */
export async function askLift(update: (fn: (c: Character) => Character) => void, reg: Registry, by: Curse): Promise<boolean> {
  const yes = await ask({ title: `${by.it.name} is cursed`, yes: 'Lift the curse', body: <p>You can't {by.curse.worn ? 'take it off' : 'end your attunement to it'} until Remove Curse or similar magic lifts the curse.</p> })
  if (yes) update((c) => liftCurse(c, reg, by.id))
  return yes
}
