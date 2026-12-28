import { expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { describeEffect } from '../src/engine/describe'
import { buildRegistry } from '../src/engine/loader'
import { newCharacter } from '../src/state'

const reg = buildRegistry(), blank = () => newCharacter(reg.rules.abilities.map((a) => a.id))
const POISON = 'to avoid or end the [c]Poisoned[/c] condition'

it('lists saves with Advantage against only some things apart from the reminders', () => {
  const comp = compute({ ...blank(), speciesId: 'dwarf' }, reg)
  expect(comp.saveWhen).toMatchObject([{ kind: 'advantage', text: POISON }])
  expect(comp.saveWhen[0].from.join()).toMatch(/Dwarven Resilience/)
  expect(comp.notes.filter((n) => /saves/.test(n.text))).toEqual([])
  // it isn't Advantage on every save
  expect(comp.rollMods(['d20', 'save', 'save.con']).adv).toEqual([])
})

it('says the same thing from two sources once', () => {
  const [one, ...more] = compute({ ...blank(), speciesId: 'dwarf', activeEffects: ['spell:protection_from_poison'] }, reg).saveWhen
  expect(more).toEqual([])
  expect(one.from).toHaveLength(2)
})

it('reads without its marks in a list of what something does', () => {
  expect(describeEffect({ saveWhen: { advantage: POISON } }, reg)).toEqual(['Advantage on saves to avoid or end the Poisoned condition'])
})

it("none of the app's own content leaves your own saves to a reminder", () => {
  const notes: string[] = [], look = (x: unknown): void => { if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (k === 'note' && typeof v === 'string') notes.push(v); else look(v) } }
  look([reg.items, reg.species, reg.classes, reg.subclasses, reg.feats, reg.spells, reg.rules.effects])
  expect(notes.length).toBeGreaterThan(50)
  expect(notes.filter((n) => /^(.*: )?(Adv|Disadv)antage on (sav|.*and on saving)/.test(n))).toEqual([])
})
