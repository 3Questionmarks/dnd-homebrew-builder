import { describe, expect, it } from 'vitest'
import { buildRegistry } from '../src/engine/loader'
import { compute } from '../src/engine/compute'
import { newCharacter } from '../src/state'
import { givesOf, partsOf } from '../src/engine/brew/mods'
import { toolInfo } from '../src/ui/tools'

const r = buildRegistry()
const withFeat = (effects: object[], extra: object = {}) => {
  const ch = { ...newCharacter(r.rules.abilities.map((a) => a.id)), level: 5, classId: 'fighter', customFeatures: [{ id: 'f', name: 'Feat', effects }], ...extra }
  return { ch, c: compute(ch as never, r) }
}

describe('what a modifier can change, and the sheet shows', () => {
  it('actions each turn and attacks per action take bonuses', () => {
    const plain = withFeat([]).c, more = withFeat([{ add: { actionsPerTurn: 1, reactionsPerTurn: 1, attacksPerAction: 1 } }]).c
    const n = (c: typeof plain, k: string) => c.economy.filter((e) => e.kind === k && !e.source).length
    expect(n(more, 'action')).toBe(n(plain, 'action') + 1)
    expect(n(more, 'reaction')).toBe(n(plain, 'reaction') + 1)
    expect(more.attacksPerAction).toBe(plain.attacksPerAction + 1)
  })
  it('spell slots, passives, attunement and rest hours take bonuses', () => {
    const plain = withFeat([]).c, more = withFeat([{ add: { 'slots.1': 2, 'passive.insight': 5, attunementSlots: 1, 'restHours.short': -0.5 } }]).c
    expect(more.resources.find((x) => x.slot === 1)?.max).toBe(2)
    expect(more.stat('passive.insight')).toBe(plain.stat('passive.insight') + 5)
    expect(more.stat('attunementSlots')).toBe(plain.stat('attunementSlots') + 1)
    expect(more.stat('restHours.short')).toBe(plain.stat('restHours.short') - 0.5)
  })
  it('a tool roll takes a bonus, and says where it comes from', () => {
    const { ch, c } = withFeat([{ add: { 'tool.thieves_tools': 2 } }])
    const plain = withFeat([])
    const t = toolInfo('thieves_tools', ch as never, r, c), p = toolInfo('thieves_tools', plain.ch as never, r, plain.c)
    expect(t.bonus).toBe(p.bonus + 2)
    expect(t.parts.some((x) => x.label === 'Feat' && x.amount === 2)).toBe(true)
  })
  it('"Doesn\'t end an effect" is written and read back', () => {
    const effects = [{ keeps: ['hidden'] }]
    expect(partsOf(givesOf(effects as never, [])).effects).toEqual(effects)
  })
})
