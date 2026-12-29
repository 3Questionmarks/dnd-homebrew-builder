import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { tagOf, tipFile, tipForm, tipOf } from '../src/engine/brew/tooltip'
import { buildRegistry } from '../src/engine/loader'
import { lookupGlossary } from '../src/ui/RichText'

describe('tooltips made with the form', () => {
  it('every tooltip the app has comes back the same', () => {
    const reg = buildRegistry()
    for (const g of Object.values(reg.glossary)) {
      const { id: _i, source: _s, switchedOff: _o, ...d } = g as unknown as Record<string, unknown>
      void _i; void _s; void _o
      expect(tipOf(tipForm(d)), g.name).toEqual(d)
    }
  })
  it('is found in descriptions by its name, other names and tag', () => {
    const t = tipOf({ ...tipForm({}), name: 'Frostbitten', category: 'condition', aliases: ['frozen', ' '], description: 'Cold.' })
    expect(t).toEqual({ name: 'Frostbitten', category: 'condition', aliases: ['frozen'], description: 'Cold.' })
    const reg = buildRegistry([{ name: 't.yaml', text: tipFile(t) }])
    expect(reg.errors).toEqual([])
    expect(parse(tipFile(t)).kind).toBe('glossary')
    expect(lookupGlossary(reg, tagOf('condition'), 'frostbitten')?.name).toBe('Frostbitten')
    expect(lookupGlossary(reg, 'c', 'Frozen')?.name).toBe('Frostbitten')
    expect([tagOf('rule'), tagOf('action'), tagOf('term')]).toEqual(['r', 'a', 'term'])
  })
})
