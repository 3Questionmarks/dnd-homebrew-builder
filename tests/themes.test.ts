import { describe, expect, it } from 'vitest'
import { pick } from '../src/engine/standard'
import { contrast, isLight, onTheme, THEME_KEYS, THEMES } from '../src/ui/theme'
import { UI_COLOURS, uiDefault } from '../src/ui/uiColours'

const all = THEMES.flatMap(([, list]) => list)

describe('themes', () => {
  it('has one for each class in the book, and no name twice', () => {
    const names = all.map(([n]) => n)
    expect(names).toEqual(expect.arrayContaining(['Barbarian', 'Bard', 'Cleric', 'Druid', 'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard']))
    expect(new Set(names).size).toBe(names.length)
  })
  it.each(all)('%s can be read', (_, t) => {
    for (const [k] of THEME_KEYS) expect(t[k]).toMatch(/^#[\da-f]{6}$/)
    for (const on of ['bg', 'panel', 'panel2']) {
      expect(contrast(t.text, t[on])).toBeGreaterThan(7)
      expect(contrast(t.muted, t[on])).toBeGreaterThan(4.2)
      expect(contrast(t.accent2, t[on])).toBeGreaterThan(4.2)
    }
    expect(contrast('#ffffff', t.accent)).toBeGreaterThan(2.9)
  })
  it('darkens built-in colours on light themes only', () => {
    for (const [, t] of all) for (const c of Object.values(UI_COLOURS).flat()) {
      if (isLight(t)) expect(contrast(uiDefault(c, t), t.panel)).toBeGreaterThan(3.9)
      else if (c.color[0] === '#') expect(onTheme(c.color, t)).toBe(c.color)
    }
  })
  it('keeps the other colours with the display settings', () => {
    expect(pick({ uiColors: { temp: '#123456' } }, 'display')).toEqual({ uiColors: { temp: '#123456' } })
  })
})
