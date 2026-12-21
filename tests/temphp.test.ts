import { describe, expect, it } from 'vitest'
import { damageTemp, gainTemp, setSources } from '../src/engine/temphp'

const hp = { current: 20, temp: 0 }
describe('temporary hit points', () => {
  it('standard keeps the higher', () => {
    expect(gainTemp(gainTemp(hp, 'standard', 5), 'standard', 3).temp).toBe(5)
    expect(gainTemp(gainTemp(hp, 'standard', 3), 'standard', 8).temp).toBe(8)
  })
  it('sources stack across sources but not with themselves', () => {
    let h = gainTemp(hp, 'sources', 5, 'Heroism')
    h = gainTemp(h, 'sources', 4, 'False Life')
    h = gainTemp(h, 'sources', 3, 'heroism')
    expect(h.temp).toBe(9)
    expect(h.tempSources).toHaveLength(2)
  })
  it('self-stacking source adds up to its max', () => {
    let h = gainTemp(hp, 'stacking', 4, 'Rage')
    h = setSources(h, h.tempSources!.map((s) => ({ ...s, max: 10 })))
    h = gainTemp(h, 'stacking', 4, 'Rage'); expect(h.temp).toBe(8)
    h = gainTemp(h, 'stacking', 4, 'Rage'); expect(h.temp).toBe(10)
  })
  it('damage comes off sources in order', () => {
    let h = gainTemp(gainTemp(hp, 'sources', 5, 'A'), 'sources', 4, 'B')
    const r = damageTemp(h, 'sources', 7)
    expect(r.left).toBe(0); expect(r.hp.temp).toBe(2); expect(r.hp.tempSources!.map((s) => s.name)).toEqual(['B'])
    expect(damageTemp(r.hp, 'sources', 5).left).toBe(3)
  })
})
