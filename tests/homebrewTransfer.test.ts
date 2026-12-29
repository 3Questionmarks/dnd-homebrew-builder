import { describe, expect, it } from 'vitest'
import { homebrewEntries } from '../src/engine/homebrew'
import { applyImport, exportText, importPlan, MAX_IMPORT } from '../src/engine/homebrewTransfer'

const spell = { name: 'frost.yaml', text: '- kind: spell\n  name: Frost Ray\n  level: 1\n  description: Cold.\n' }
const feat = { name: 'adept.yaml', text: 'kind: feat\nname: Frost Adept\ncategory: general\nneedsHomebrew: [spell:frost_ray]\nfeatures: []\n' }
const other = { name: 'misc.yaml', text: 'kind: feat\nname: Lucky Charm\nfeatures: []\n' }

describe('exporting and importing homebrew', () => {
  it('exports what was picked, with what it needs, as one file that imports the same', () => {
    const all = homebrewEntries([spell, feat, other]), text = exportText(all.filter((e) => e.name === 'Frost Adept'), all)
    const back = homebrewEntries([{ name: 'export.yaml', text }])
    expect(back.map((e) => e.name).sort()).toEqual(['Frost Adept', 'Frost Ray'])
    expect(back.find((e) => e.name === 'Frost Adept')!.needs).toEqual(['spell:frost_ray'])
  })
  it('says what each file would do before it is added', () => {
    const core = (e: { key: string }) => e.key === 'feat:tough'
    const plan = importPlan([
      { name: 'new.yaml', text: 'kind: feat\nname: Tough\nfeatures: []\n---\nkind: feat\nname: Fresh\nfeatures: []\n' },
      { name: 'copy.yaml', text: other.text },
      { ...spell },
      { name: 'bad.yaml', text: 'kind: feat\nfeatures: []\n' },
      { name: 'huge.yaml', text: 'x'.repeat(MAX_IMPORT + 1) },
    ], [spell, other], core)
    expect(plan[0].entries.map((e) => [e.name, e.is])).toEqual([['Tough', 'app'], ['Fresh', 'new']])
    expect(plan[1].entries[0].is).toBe('yours')
    expect([plan[2].replaces, plan[2].same]).toEqual(['frost.yaml', true])
    expect(plan[3].errors[0]).toMatch(/missing `name`/)
    expect([plan[4].tooBig, plan[4].entries]).toEqual([true, []])
  })
  it('a file with the name of one already there takes its place', () => {
    const changed = { name: 'frost.yaml', text: spell.text.replace('Cold.', 'Very cold.') }
    expect(applyImport([spell, other], [changed, feat])).toEqual([changed, other, feat])
  })
})

describe('importing what you have already', () => {
  it('takes its place: a file of yours with nothing else left goes', () => {
    const all = homebrewEntries([spell, feat, other]), back = { name: 'export.yaml', text: exportText(all.filter((e) => e.name === 'Frost Adept'), all) }
    const after = applyImport([spell, feat, other], [back])
    expect(after.map((f) => f.name)).toEqual(['misc.yaml', 'export.yaml'])
    expect(importPlan([back], [spell, feat, other], () => false)[0].entries.map((e) => e.in)).toEqual(['adept.yaml', 'frost.yaml'])
  })
})
