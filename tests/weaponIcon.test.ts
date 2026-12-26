import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import type { InventoryEntry } from '../src/engine/types'
import { weaponIcon } from '../src/ui/weaponIcon'

const reg = buildRegistry([])
const icon = (name: string, more: Partial<InventoryEntry> = {}) => weaponIcon(reg, { uid: 'a', qty: 1, itemId: Object.values(reg.items).find((i) => i.name === name)!.id, ...more })

describe('weapon icons', () => {
  it('fit every weapon in the book', () => {
    const swords = Object.values(reg.items).filter((i) => i.type === 'weapon' && weaponIcon(reg, { uid: 'a', qty: 1, itemId: i.id }) === 'slotHand').map((i) => i.name)
    expect(swords).toEqual(['Sun Blade', 'Sword of Answering', 'Sword of Kas', 'Longsword'])
    expect([icon('Longbow'), icon('Light Crossbow'), icon('Dagger'), icon('War Pick'), icon('Light Hammer'), icon('Warhammer')]).toEqual(['wLongbow', 'wCrossbow', 'slotSide', 'wWarPick', 'wLightHammer', 'wWarhammer'])
  })
  it('stay when a weapon is renamed, and leave worn things alone', () => {
    expect(icon('Longbow', { edits: { name: 'Whisper' } })).toBe('wLongbow')
    expect(icon('Shield')).not.toBe('slotHand')
    expect(icon('Chain Mail')).toBeUndefined()
  })
})
