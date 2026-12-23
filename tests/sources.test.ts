import { describe, expect, it } from 'vitest'
import { mismatches } from '../src/engine/campaignRules'
import { compute } from '../src/engine/compute'
import { buildRegistry } from '../src/engine/loader'
import { applySettings, pointCost, settingsOf, settingsWarnings, viewFor } from '../src/engine/settings'
import { allOn, entryOn, isHomebrewKey, offered, setEntry, setKind, setSource, shown, sourcesOf } from '../src/engine/sources'
import type { Character, Registry } from '../src/engine/types'
import { newCharacter } from '../src/state'

const plain = buildRegistry()
const files = [{ name: 'hb.yaml', text: `kind: class
name: Witch
hitDie: 6
features: [{ level: 1, name: Hex, description: x }]
---
{ kind: feat, name: Lucky Charm, category: origin, features: [{ name: Charm, effects: [{ add: { ac: 1 } }] }] }
---
{ kind: feat, name: Second Charm, category: origin }
---
{ kind: item, name: Moon Blade, type: weapon, category: martial, damage: 1d8, damageType: radiant }
---
{ kind: class, id: fighter, name: My Fighter, hitDie: 12 }
---
{ kind: species, patch: dwarf, speed: 45 }
---
{ kind: rules, formulas: { proficiencyBonus: "9" }, options: [{ id: hbrule, name: HB rule, default: false }] }
---
{ kind: glossary, category: condition, name: Hexed, description: x }
` }]
const reg = buildRegistry(files)
const char = (off: string[], more: Partial<Character> = {}): Character => ({ ...newCharacter(reg.rules.abilities.map((a) => a.id)), ownRules: true, settings: { homebrewOff: off.filter(isHomebrewKey), sourcesOff: off.filter((k) => !isHomebrewKey(k)) }, ...more })
const view = (off: string[]) => viewFor(reg, settingsOf(char(off), reg))
const [added, ...books] = sourcesOf(reg, plain)
const find = (key: string) => added.entries.find((e) => e.key === key)!

describe('switching homebrew on and off', () => {
  it('lists each thing, and every key matches what the loader checks', () => {
    expect(added.entries.map((e) => e.kind).sort()).toEqual(['class', 'class', 'feat', 'feat', 'glossary', 'item', 'rules', 'species'])
    expect(find('species:patch-dwarf').name).toBe('Changes to Dwarf')
    for (const e of added.entries) expect(JSON.stringify(view([e.key]))).not.toBe(JSON.stringify(reg))
  })
  it('one thing, a category, or all of it', () => {
    expect(view(['feat:lucky_charm']).feats.lucky_charm.switchedOff).toBe(true)
    expect(view(['feat:lucky_charm']).feats.second_charm.switchedOff).toBeUndefined()
    expect(offered(view(['feat']).feats).some((f) => f.id.endsWith('charm'))).toBe(false)
    const none = view(['*'])
    expect(offered(none.classes).map((c) => c.name).sort()).toEqual(Object.values(plain.classes).map((c) => c.name).sort())
    expect(none.rules.formulas.proficiencyBonus).toBe(plain.rules.formulas.proficiencyBonus)
  })
  it('brings back what homebrew replaced or changed', () => {
    expect(reg.classes.fighter.name).toBe('My Fighter')
    expect(view(['class:fighter']).classes.fighter).toEqual(plain.classes.fighter)
    expect(view(['species']).species.dwarf).toEqual(plain.species.dwarf)
  })
  it('new homebrew is on unless its category or everything is off', () => {
    const more = buildRegistry([...files, { name: 'new.yaml', text: '{ kind: feat, name: New Feat }' }])
    const off = (list: string[]) => !!viewFor(more, settingsOf(char(list), more)).feats.new_feat.switchedOff
    expect([off(['feat:lucky_charm', 'class']), off(['feat']), off(['*'])]).toEqual([false, true, true])
  })
  it('books work the same way, item by item, and required ones stay on as a whole', () => {
    const phb = books.find((b) => b.id.startsWith('Player'))!, sword = phb.entries.find((e) => e.key === 'item:longsword')!
    expect(view([`${phb.prefix}*`])).toBe(reg)
    const off = setEntry([], phb, sword, false)
    expect(view(off).items.longsword.switchedOff).toBe(true)
    expect(view(off).items.dagger.switchedOff).toBeUndefined()
    expect(view(off).items.moon_blade.switchedOff).toBeUndefined()
  })
})

describe('the switches', () => {
  const lucky = find('feat:lucky_charm'), second = find('feat:second_charm')
  it('show partly on, and remember what was off', () => {
    const one = setEntry([], added, lucky, false)
    expect(shown(one, added)).toBe('part')
    const all = setSource(one, added, false)
    expect(shown(all, added)).toBe('off')
    expect(setSource(all, added, true)).toEqual(one)
    expect(allOn([...one, "@B/feat"], added)).toEqual(['@B/feat'])
  })
  it('switching on one thing inside something off leaves the rest off', () => {
    const next = setEntry(['*'], added, lucky, true)
    expect(added.entries.filter((e) => entryOn(next, added, e))).toEqual([lucky])
    const kind = setKind(['*'], added, 'feat', true)
    expect(added.entries.filter((e) => entryOn(kind, added, e))).toEqual([lucky, second])
  })
  it('a category whose things are all off comes back on whole', () => {
    const off = setEntry(setEntry([], added, lucky, false), added, second, false)
    expect(shown(off, added, [lucky, second])).toBe('off')
    expect(setKind(off, added, 'feat', true)).toEqual([])
  })
})

describe('characters that already use it', () => {
  const uses: Partial<Character> = { name: 'Mo', classId: 'witch', inventory: [{ uid: 'a', itemId: 'moon_blade', qty: 1, equipped: true }] }
  it('keep it, with a warning before it is saved', () => {
    const c = char(['*'], uses), v = viewFor(reg, settingsOf(c, reg)), comp = compute(c, v)
    expect(comp.features.map((f) => f.feature.name)).toContain('Hex')
    expect(v.items.moon_blade.name).toBe('Moon Blade')
    expect(offered(v.classes, 'witch').map((x) => x.id)).toContain('witch')
    const on = char([], uses)
    expect(settingsWarnings(on, { ...settingsOf(on, reg), homebrewOff: ['*'] }, reg).join()).toMatch(/Mo has Witch.*Mo has Moon Blade/)
    expect(settingsWarnings(on, { ...settingsOf(on, reg), homebrewOff: ['feat'] }, reg)).toEqual([])
    const f = char([], { classId: 'fighter' })
    expect(settingsWarnings(f, { ...settingsOf(f, reg), homebrewOff: ['class'] }, reg).join()).toMatch(/without your homebrew/)
  })
  it('keep a feat they chose, but others are not offered it', () => {
    const asi = (c: Character) => compute(c, viewFor(reg, settingsOf(c, reg))).choices.find((x) => x.choice.from === 'feats' && x.options.length > 1)
    const base = char([], { classId: 'barbarian', speciesId: 'human', level: 4 }), at = asi(base)
    expect(at).toBeDefined()
    const id = reg.feats.lucky_charm.id, has = asi(base)!.options.some((o) => o.id === id)
    expect(has).toBe(true)
    const off = { ...base, settings: { homebrewOff: ['feat'] } }
    expect(asi(off)!.options.some((o) => o.id === id)).toBe(false)
    expect(asi({ ...off, choices: { [at!.key]: [id] } })!.options.some((o) => o.id === id)).toBe(true)
  })
  it('keep the value of a homebrew rule while its homebrew is off', () => {
    const c: Character = { ...char([]), settings: { options: { hbrule: true } } }
    const off = applySettings(c, { ...settingsOf(c, reg), homebrewOff: ['rules'] }, reg)
    const v = viewFor(reg, settingsOf(off, reg)), saved = applySettings(off, { ...settingsOf(off, v), homebrewOff: [] }, v)
    expect(settingsOf(saved, reg).options.hbrule).toBe(true)
  })
})

describe('campaigns and older saves', () => {
  it("the DM's choices win when required, and the sheet says what is off", () => {
    const camp = (required: string[]): Registry => ({ ...reg, campaign: { name: 'C', values: { homebrewOff: ['class:witch'] }, required } })
    const c = char(['feat'], { classId: 'witch' })
    expect(settingsOf(c, camp([])).homebrewOff).toEqual(['feat'])
    const r = camp(['homebrew']), st = settingsOf(c, r)
    expect(st.homebrewOff).toEqual(['class:witch'])
    expect(mismatches(c, st, viewFor(r, st), reg, pointCost)).toContain('Witch is switched off in this campaign.')
  })
  it('books switched off before stay off, homebrew ones included', () => {
    const st = settingsOf({ ...char([]), settings: { disabledBooks: ['Homebrew'] } }, reg)
    expect(st.homebrewOff).toEqual(['@Homebrew/*', '*'])
  })
})
