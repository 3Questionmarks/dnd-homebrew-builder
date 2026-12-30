import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { whenFormula, whenParts, whenText } from '../src/engine/brew/when'

const reg = buildRegistry()

describe('"Only while" as parts', () => {
  it('reads the formulas the app uses, and writes them back the same', () => {
    for (const f of ['armored', '!armored', 'armor.heavy', '!armor.heavy', '!armored && !shield', 'effect.raging', 'effect.raging && effect.reckless', '!condition.incapacitated', 'level.total >= 5', 'level < 3'])
      expect(whenFormula(whenParts(f))).toBe(f)
  })
  it("keeps what it can't read as one formula of your own", () => {
    expect(whenParts('!hurt && speed > 0')).toEqual([{ k: 'formula', f: '!hurt && speed > 0' }])
    expect(whenParts('armored || shield')).toEqual([{ k: 'formula', f: 'armored || shield' }])
    expect(whenFormula([{ k: 'shield' }, { k: 'formula', f: 'a || b' }])).toBe('shield && (a || b)')
  })
  it('says it in words', () => {
    expect(whenText(undefined, reg)).toBe('Always')
    expect(whenText('!armored && !shield', reg)).toBe('Wearing no armor, Without a shield')
    expect(whenText('effect.raging && !armor.heavy && level.total >= 5', reg)).toBe('Raging, Not wearing heavy armor, Level 5+')
  })
})
