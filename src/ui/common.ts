import type { Computed } from '../engine/compute'
import type { Character, Registry } from '../engine/types'

export interface TabProps {
  char: Character
  update: (fn: (c: Character) => Character) => void
  reg: Registry
  comp: Computed
}
