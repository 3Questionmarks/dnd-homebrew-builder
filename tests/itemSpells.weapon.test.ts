import { describe, expect, it } from 'vitest'
import { itemSpellId, spellsOnWeapon } from '../src/engine/itemSpells'
import { buildRegistry } from '../src/engine/loader'

const reg = buildRegistry(), sword = reg.items.longsword
const on = (spell: string, level: number, type?: string) => { const id = itemSpellId(reg.spells[spell], 'u', level, type, { ability: 'wis', level: 5 }); return spellsOnWeapon({ activeEffects: [id, 'hasted'], effectRounds: { [id]: 90 } }, reg, 'u', sword, () => 3, (x) => x.toUpperCase()) }

describe('the spells on a weapon, for its panel', () => {
  it('say what each changes and how long it has left', () => {
    expect(on('magic_weapon', 4).map((x) => [x.def.name, x.level, x.left, x.does])).toEqual([['Magic Weapon', 4, 90, ['+2 to attack and damage rolls']]])
    expect(on('shillelagh', 0, 'force')[0].does).toEqual(['1d10 force damage'])
    expect(on('true_strike', 0, 'radiant')[0].does).toEqual(['radiant damage', 'uses WIS', '+1d6 radiant damage'])
  })
  it("leave out what isn't on it", () => { expect(spellsOnWeapon({ activeEffects: ['on:x:magic_weapon@2'] }, reg, 'u', sword, () => 3, (x) => x)).toEqual([]) })
})
