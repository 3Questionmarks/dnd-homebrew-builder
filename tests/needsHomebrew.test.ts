import { describe, expect, it } from 'vitest'
import { homebrewEntries, withNeeds } from '../src/engine/homebrew'
import { buildRegistry } from '../src/engine/loader'
import { offered, setEntry, sourcesOf } from '../src/engine/sources'

const spell = '- kind: spell\n  name: Frost Ray\n  level: 1\n  description: Cold.\n'
const feat = (name: string, needs: string) => `- kind: feat\n  name: ${name}\n  category: general\n  needsHomebrew: [${needs}]\n  features: []\n`
const files = () => [{ name: 'a.yaml', text: spell }, { name: 'b.yaml', text: feat('Frost Adept', 'spell:frost_ray') + feat('Frost Master', 'feat:frost_adept') }]

describe('homebrew that needs other homebrew', () => {
  it('is on while what it needs is', () => {
    const r = buildRegistry(files())
    expect(r.errors).toEqual([])
    expect([r.feats.frost_adept.switchedOff, r.feats.frost_master.switchedOff]).toEqual([undefined, undefined])
  })
  it('is off, and what needs it, when it is off or missing', () => {
    for (const r of [buildRegistry(files(), ['spell:frost_ray']), buildRegistry(files().slice(1))]) {
      expect(r.feats.frost_adept).toMatchObject({ switchedOff: true, unmet: ['spell:frost_ray'] })
      expect(r.feats.frost_master).toMatchObject({ switchedOff: true, unmet: ['feat:frost_adept'] })
      expect(offered(r.feats).map((f) => f.id)).not.toContain('frost_master')
    }
  })
  it('counts something replaced as there', () => {
    const r = buildRegistry([{ name: 'c.yaml', text: feat('Hardier', 'feat:tough') + '- kind: feat\n  name: Hardy\n  replaces: tough\n  features: []\n' }])
    expect(r.feats.hardier.switchedOff).toBeUndefined()
  })
  it('switching it on switches on what it needs; templates and campaigns take it along', () => {
    const r = buildRegistry(files()), added = sourcesOf(r, buildRegistry())[0]
    const master = added.entries.find((e) => e.key === 'feat:frost_master')!
    expect(master.needs).toEqual(['feat:frost_adept'])
    expect(setEntry(['spell:frost_ray', 'feat:frost_adept', 'feat:frost_master'], added, master, true)).toEqual([])
    const all = homebrewEntries(files())
    expect(withNeeds(all.filter((e) => e.key === 'feat:frost_master'), all).map((e) => e.key).sort()).toEqual(['feat:frost_adept', 'feat:frost_master', 'spell:frost_ray'])
  })
  it('the feat form keeps it', async () => {
    const { featForm, featOf } = await import('../src/engine/brew/feat')
    const f = featForm({ name: 'X', needsHomebrew: ['spell:frost_ray'], features: [] }, buildRegistry())
    expect(f.needs).toEqual(['spell:frost_ray'])
    expect(featOf(f)).toMatchObject({ needsHomebrew: ['spell:frost_ray'] })
    expect(featOf({ ...f, needs: [] })).not.toHaveProperty('needsHomebrew')
  })
})
