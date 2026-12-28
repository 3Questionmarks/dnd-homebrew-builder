import { describe, expect, it } from 'vitest'
import { halfOf } from '../src/engine/dice'
import { buildRegistry } from '../src/engine/loader'
import { saveNote } from '../src/ui/spells/show'

const reg = buildRegistry([])
describe('half damage on a save', () => {
  it('is beside the total, rounded down, for rolls a save halves', () => {
    const label = `Fireball damage (${saveNote(reg, 13, 'dex', true)})`
    expect(label).toBe('Fireball damage (DC 13 DEX save for half)')
    expect(halfOf(label, 27)).toBe(13)
    expect(halfOf(`${label} (reroll)`, 1)).toBe(0)
  })
  it('is not there when a save stops all of it, or there is none', () => {
    expect(halfOf(`Sacred Flame damage (${saveNote(reg, 13, 'dex')})`, 9)).toBeUndefined()
    expect(halfOf('Longsword damage', 9)).toBeUndefined()
  })
})
