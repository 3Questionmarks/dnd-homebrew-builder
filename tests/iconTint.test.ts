import { expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { DAMAGE_COLORS } from '../src/ui/DmgText'
import { itemTint, spellTint, TINTS } from '../src/ui/iconTint'
import { UI_COLOURS } from '../src/ui/uiColours'

const reg = buildRegistry([])
const known = new Set([...Object.values(UI_COLOURS).flat().map((c) => `--c-${c.id}`), ...Object.keys(DAMAGE_COLORS).map((t) => `--dmg-${t}`)])
const names = (tint: string) => [...tint.matchAll(/--[\w-]+/g)].map((m) => m[0])

it('every tint is a colour from the settings', () => {
  const all = [...Object.values(TINTS), ...Object.values(reg.spells).map(spellTint), ...Object.values(reg.items).filter((x) => !x.rarity || /^(common|uncommon|rare|very rare|legendary|artifact)$/i.test(x.rarity)).map((x) => itemTint(x))]
  expect(all.flatMap(names).filter((n) => !known.has(n))).toEqual([])
})
it('spells go by healing, damage, then school', () => {
  expect([spellTint(reg.spells.cure_wounds), spellTint(reg.spells.fire_bolt), spellTint(reg.spells.shield)]).toEqual([TINTS.heal, 'var(--dmg-fire)', 'var(--c-sch-abjuration)'])
})
it("items go by their own colour, then their rarity's", () => {
  expect([itemTint({ ...reg.items.dagger, color: '#123456', rarity: 'rare' }), itemTint({ ...reg.items.dagger, rarity: 'Very Rare' }), itemTint(reg.items.dagger, TINTS.attack)]).toEqual(['#123456', `var(--c-rar-very-rare, ${TINTS.item})`, TINTS.attack])
})
