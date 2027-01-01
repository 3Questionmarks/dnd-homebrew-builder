import { describe, expect, it } from 'vitest'
import { drawRune, RUNE_DEFAULT, RUNE_TEMPLATES, runeParts, runePoints, uniques } from '../src/engine/runes'

describe('spell writing', () => {
  it('counts the numbers no turning repeats, as the guide lists them', () => {
    expect(uniques(5).length).toBe(8)
    expect(uniques(6).length).toBe(14)
    expect(uniques(11).length).toBe(188)
    expect(uniques(4)).toEqual([0b0000, 0b0001, 0b0011, 0b0101, 0b0111, 0b1111])
  })
  it('gives each part its place, none as 0', () => {
    expect(runeParts({ level: 3, school: 'Evocation', damageType: 'fire', area: '20-foot Sphere', range: '150 feet' })).toEqual([4, 5, 4, 1 + 5 * 10 + 3, 11])
    expect(runeParts({ level: 0 })).toEqual([1, 0, 0, 0, 0])
  })
  it('draws level 0 as one line and nothing else', () => {
    const d = drawRune({ level: 0 }, { ...RUNE_DEFAULT, guides: false })
    expect(d.lines).toHaveLength(1)
    expect(d.lines[0].part).toBe(0)
  })
  it('tells spells apart', () => {
    const a = drawRune({ level: 3, school: 'evocation', damageType: 'fire', area: '20-foot Sphere', range: '150 feet' }, RUNE_DEFAULT)
    const b = drawRune({ level: 3, school: 'evocation', damageType: 'lightning', area: '100-foot Line', range: 'Self' }, RUNE_DEFAULT)
    expect(a.lines.map((l) => l.d).join()).not.toBe(b.lines.map((l) => l.d).join())
  })
  it('puts points where a custom layout says, kept inside the box', () => {
    const mine = runePoints('circle').map(([x, y]) => [x * 0.5, y] as [number, number])
    expect(runePoints('custom', 11, mine)).toEqual(mine)
    expect(runePoints('custom', 11, [[2, 0], ...mine.slice(1)])[0]).toEqual([1, 0])
    expect(runePoints('custom', 11, mine.slice(3))).toEqual(runePoints('circle'))
  })
  it('fits every layout into -1…1', () => {
    for (const t of RUNE_TEMPLATES) for (const [x, y] of runePoints(t.style.base)) { expect(Math.abs(x)).toBeLessThanOrEqual(1.0001); expect(Math.abs(y)).toBeLessThanOrEqual(1.0001) }
  })
})
