import { rollSpell } from '../src/ui/spells/rollSpell'
import { describe, expect, it } from 'vitest'
import { passTime } from '../src/engine/clock'
import { compute } from '../src/engine/compute'
import { roll, splitTyped } from '../src/engine/dice'
import { effectDef } from '../src/engine/effects'
import { buildRegistry } from '../src/engine/loader'
import { tidyCasts } from '../src/engine/casts'
import { applySettings, settingsOf } from '../src/engine/settings'
import { castSpell, hitSpells, castStops, bestPay, bookOf, changeOwn, grow, rollsAt, spellNamed, spellsOf, waysToPay, type Pay } from '../src/engine/spells'
import { lasting, spellEffectId } from '../src/engine/spellEffects'
import { merge } from '../src/online/merge'
import type { Character, InventoryEntry, OwnSpell, SpellEdit } from '../src/engine/types'
import { newCharacter } from '../src/state'

const reg = buildRegistry([]), abilities = reg.rules.abilities.map((a) => a.id)
const make = (more: Partial<Character> = {}, options: Record<string, unknown> = {}): Character => ({ ...newCharacter(abilities), ownRules: true, level: 5, classId: 'fighter', baseScores: { str: 10, dex: 14, con: 10, int: 12, wis: 10, cha: 16 }, settings: { options } as unknown as Character['settings'], ...more })
const comp = (c: Character) => compute(c, reg)
const add = (c: Character, s: Partial<OwnSpell> & { spell?: string }, edit?: SpellEdit): Character => changeOwn(c, reg, (b) => ({ ...b, list: [...(b.list ?? []), { id: s.spell ?? 'x', ...s }], edits: edit ? { ...b.edits, [`own:${s.spell ?? 'x'}`]: edit } : b.edits }))
const slots = (c: Character, n: Record<number, number>): Character => ({ ...c, statAdjust: { ...c.statAdjust, override: { ...c.statAdjust?.override, ...Object.fromEntries(Object.entries(n).map(([l, k]) => [`slots.${l}`, k])) } } })
const get = (c: Character, name: string) => spellsOf(c, comp(c), reg).find((s) => s.def.name === name)!
const item = (name: string, more: Partial<InventoryEntry> = {}): InventoryEntry => ({ uid: name.replace(/\W/g, ''), itemId: Object.values(reg.items).find((i) => i.name === name)!.id, qty: 1, equipped: true, attuned: true, ...more })
const cast = (c: Character, name: string, pay: Pay, more: { level?: number; pick?: string; self?: boolean } = {}) => { const s = get(c, name); return castSpell(c, comp(c), reg, s, { pay, level: more.level ?? s.level, id: 'k1', ...more }) }

describe('spell content', () => {
  const all = Object.values(reg.spells)
  it('has every spell readable', () => {
    expect(reg.errors).toEqual([])
    expect(all.length).toBe(339)
    const c = make(), m = comp(c)
    for (const d of all) {
      expect(d.description, d.name).toBeTruthy()
      expect(d.time, d.name).toBeTruthy()
      if (d.save) expect(abilities, d.name).toContain(d.save)
      for (const level of [d.level, 9]) for (const p of rollsAt({ def: d, edit: {}, ability: 'cha' }, level, m, 17).parts) for (const e of [p.damage, p.heal, p.temp]) if (e) {
        expect(roll(e).detail, `${d.name}: ${e}`).not.toMatch(/Can't read/)
        if (e === p.damage) expect(splitTyped(e)?.every((x) => x.type), `${d.name}: ${e}`).toBe(true)
      }
    }
  })
  it('has effects the sheet can work out', () => {
    for (const d of all) if (lasting(d)) for (const pick of d.picks ?? [undefined]) {
      const id = spellEffectId(d, 9, pick), def = effectDef(reg, id)
      expect(def, id).toBeTruthy()
      expect(id.length).toBeLessThanOrEqual(60)
      expect(comp(make({ activeEffects: [id] })).errors, d.name).toEqual([])
    }
  })
  it('knows spells by their other names', () => {
    expect(spellNamed(reg, 'Acid Arrow')?.name).toBe("Melf's Acid Arrow")
    expect(spellNamed(reg, 'Tasha’s Hideous Laughter')).toBeTruthy()
  })
})

describe('save DC and spell attacks', () => {
  it('have no ability until a class or feature gives one, unless it is overridden', () => {
    const c = make(), m = comp(c)
    expect(m.casters).toMatchObject([{ id: '', own: true }])
    expect(m.stat('spell.dc')).toBe(11)
    expect(m.explain('spell.dc').reduce((n, p) => n + p.amount, 0)).toBe(11)
    expect(comp({ ...c, settings: { ...c.settings, spells: { ability: 'int' } } }).stat('spell.dc')).toBe(12)
  })
  it('go by the class each spell is from, side by side', () => {
    let c = add(add(add(make(), { spell: 'fireball', cls: 'wizard' }), { spell: 'hex', cls: 'warlock' }), { spell: 'misty_step', from: 'Fey Touched', ability: 'wis' })
    c = { ...c, statAdjust: { others: { 'spell.dc.wizard': [{ amount: 1, note: 'Boon' }] } } }
    expect(comp(c).casters.map((x) => [x.name, x.ability, x.own])).toEqual([['Wizard', 'int', true], ['Warlock', 'cha', true]])
    expect(['wizard', 'warlock', 'wis'].map((x) => comp(c).stat(`spell.dc.${x}`))).toEqual([13, 14, 11])
    expect(['Fireball', 'Hex', 'Misty Step'].map((n) => [get(c, n).ability, get(c, n).dc.total])).toEqual([['int', 13], ['cha', 14], ['wis', 11]])
    // one class with another ability leaves the others alone
    c = { ...c, settings: { ...c.settings!, spells: { ...bookOf(c), classAbility: { wizard: 'cha' } } } }
    expect(comp(c).casters[0]).toMatchObject({ ability: 'cha', given: 'int' })
    expect([get(c, 'Fireball').dc.total, get(c, 'Hex').dc.total]).toEqual([15, 14])
    for (const s of spellsOf(c, comp(c), reg)) for (const n of [s.dc, s.hit]) expect(n.parts.reduce((t, p) => t + p.amount, 0)).toBe(n.total)
  })
  it('show a feature\'s only on its own spells once there is more than one', () => {
    const one = add(make(), { spell: 'misty_step', from: 'Fey Touched', ability: 'wis' }), two = add(one, { spell: 'fireball', from: 'Gift', ability: 'int' })
    expect(comp(one).casters).toMatchObject([{ id: 'wis', name: '', own: false }])
    expect(comp(two).casters).toEqual([])
    expect([get(two, 'Misty Step').dc.total, get(two, 'Fireball').dc.total]).toEqual([11, 12])
  })
  it('come from the ability of a class or subclass that says it', () => {
    const own = buildRegistry([{ name: 'x', text: 'kind: class\nid: seer\nname: Seer\nhitDie: 6\nspellcasting: wis\nfeatures: []' }])
    expect(compute(make({ classId: 'seer' }), own).casters).toMatchObject([{ id: 'seer', name: 'Seer', ability: 'wis' }])
  })
  it('can be changed for every spell, and for one', () => {
    let c = make({ statAdjust: { others: { 'spell.dc': [{ amount: 2, note: 'Boon' }] } } })
    c = add(add(add(c, { spell: 'fireball', cls: 'sorcerer' }), { spell: 'fly', cls: 'sorcerer' }, { ability: 'int', hit: 1 }), { spell: 'web' }, { setDc: 20 })
    expect(comp(c).stat('spell.dc')).toBe(16)
    expect(get(c, 'Fireball').dc.total).toBe(16)
    expect(get(c, 'Fly').dc.total).toBe(14)
    expect(get(c, 'Fly').hit.total).toBe(5)
    expect(get(c, 'Web').dc.total).toBe(20)
    for (const s of spellsOf(c, comp(c), reg)) for (const n of [s.dc, s.hit]) expect(n.parts.reduce((t, p) => t + p.amount, 0)).toBe(n.total)
  })
  it('take what items add, only for the spells they are about', () => {
    let c = add(add(make({ inventory: [item('Rod of the Pact Keeper, +1, +2, or +3', { variant: 'rod_of_the_pact_keeper_2' }), item("Jester's Mask")] }), { spell: 'hex', cls: 'warlock' }), { spell: 'web' })
    expect(get(c, 'Hex').dc.total).toBe(get(c, 'Web').dc.total + 2)
    expect(get(c, 'Web').dc.total).toBe(17)
    c = add(c, { spell: 'fly' }, { ability: 'int' })
    expect(get(c, 'Fly').dc.total).toBe(12)
  })
})

describe('slots', () => {
  it('are set by hand, spent by casting and back after a Long Rest', () => {
    let c = slots(add(make(), { spell: 'fireball' }), { 3: 2, 4: 1 })
    expect(comp(c).resources.filter((r) => r.slot).map((r) => [r.slot, r.max, r.reset])).toEqual([[3, 2, 'long rest'], [4, 1, 'long rest']])
    expect(waysToPay(get(c, 'Fireball'), c, comp(c)).map((w) => w.level)).toEqual([3, 4])
    c = cast(c, 'Fireball', { by: 'slot', level: 4 }, { level: 4 })
    expect(c.resourcesUsed['Level 4 Spell Slots']).toBe(1)
    expect(waysToPay(get(c, 'Fireball'), c, comp(c))[1].why).toBe('none left')
  })
  it('one a turn, besides Reactions', () => {
    let c = slots(add(add(make({ turnBased: true, inventory: [{ uid: 'p', itemId: 'component_pouch', qty: 1 }] }), { spell: 'fireball' }), { spell: 'shield' }), { 1: 2, 3: 2 })
    const p: Pay = { by: 'slot', level: 3 }
    c = cast(c, 'Fireball', p)
    expect(c.turnUsed).toMatchObject({ action: 1, slotCast: 1 })
    const after = { ...c, turnUsed: { slotCast: 1 } }
    expect(castStops(after, comp(after), reg, get(after, 'Fireball'), p)).toEqual(['Already cast with a slot this turn'])
    expect(castStops(after, comp(after), reg, get(after, 'Shield'), { by: 'slot', level: 1 })).toEqual([])
    const off = { ...after, settings: { ...after.settings, options: { oneSlotSpell: false } } as Character['settings'] }
    expect(castStops(off, comp(off), reg, get(off, 'Fireball'), p)).toEqual([])
  })
})

describe('added spells', () => {
  it('have free uses by a number, the Proficiency Bonus or an ability', () => {
    const free = (by: string, n?: number) => comp(add(make(), { spell: 'fly', from: 'Boots', free: { by, n, per: 'long' } })).resources.find((r) => r.spell)
    expect(free('number', 2)).toMatchObject({ name: 'Fly (Boots)', max: 2, reset: 'long rest', source: 'Boots' })
    expect(free('prof')?.max).toBe(3)
    expect(free('cha')?.max).toBe(3)
    expect(free('str')?.max).toBe(1)
  })
  it('use those first, then a slot, or no slot at all', () => {
    let c = slots(add(make(), { spell: 'fly', free: { by: 'number', n: 1, per: 'long' } }), { 3: 1 })
    expect(bestPay(waysToPay(get(c, 'Fly'), c, comp(c)))?.pay).toEqual({ by: 'free' })
    c = cast(c, 'Fly', { by: 'free' }, { self: true })
    expect(bestPay(waysToPay(get(c, 'Fly'), c, comp(c)))?.pay).toEqual({ by: 'slot', level: 3 })
    const no = add(slots(make(), { 3: 1 }), { spell: 'fly', noSlot: true })
    expect(waysToPay(get(no, 'Fly'), no, comp(no))).toMatchObject([{ pay: { by: 'none' }, label: 'At will' }])
  })
  it('keep spent uses under a new name, and get them back at dawn', () => {
    let c = cast(add(make({ clock: { day: 0, sec: 12 * 3600 } as Character['clock'] }), { spell: 'fly', from: 'Boon', free: { by: 'prof', per: 'dawn' } }), 'Fly', { by: 'free' })
    c = changeOwn(c, reg, (b) => ({ ...b, list: b.list!.map((s) => ({ ...s, from: 'Gift' })) }))
    expect(c.resourcesUsed).toEqual({ 'Fly (Gift)': 1 })
    expect(passTime(c, 3600, reg).resourcesUsed).toEqual({ 'Fly (Gift)': 1 })
    expect(passTime(c, 86400, reg).resourcesUsed).toEqual({})
  })
  it('can be made up', () => {
    const c = add(make(), { id: 'x', custom: { name: 'Zap', level: 1, time: 'bonus', attack: 'ranged', damage: '1d6 lightning', upcast: '1d6 lightning' } }, { more: '2' })
    expect(rollsAt(get(c, 'Zap'), 3, comp(c), 5).parts[0]).toMatchObject({ attack: 'ranged', damage: '3d6 + 2 lightning' })
  })
  it('stay when settings change or two devices do', () => {
    const c = add(make(), { spell: 'fly' })
    expect(bookOf(applySettings(c, { ...settingsOf(c, reg), spells: undefined }, reg)).list).toHaveLength(1)
    expect(merge(c, add(c, { spell: 'web' }), add(c, { spell: 'hex' })).value.settings.spells!.list!.map((s) => s.id).sort()).toEqual(['fly', 'hex', 'web'])
  })
})

describe('rolls', () => {
  const at = (name: string, level: number, char = 5, edit: SpellEdit = {}, type?: string) => { const def = spellNamed(reg, name)!; return rollsAt({ def, edit, ability: 'cha' }, level, comp(make({ level: char })), char, type) }
  it('grow with the slot', () => {
    expect(at('Fireball', 5).parts[0].damage).toBe('10d6 fire')
    expect(at('Flame Strike', 6).parts[0].damage).toBe('6d6 fire + 6d6 radiant')
    expect(at('Cure Wounds', 2).parts[0].heal).toBe('4d8 + 3')
    expect(at('Magic Missile', 3)).toMatchObject({ times: 5, parts: [{ damage: '1d4 + 1 force' }] })
    expect(at('Disintegrate', 7).parts[0].damage).toBe('13d6 + 40 force')
    expect(at('Heal', 8).parts[0].heal).toBe('90')
    expect(at('False Life', 2).parts[0].temp).toBe('2d4 + 9')
    expect(grow('1d8', '1d6 fire', 2)).toBe('1d8 + 2d6 fire')
  })
  it('grow with the character for cantrips', () => {
    expect(at('Fire Bolt', 0).parts[0].damage).toBe('2d10 fire')
    expect(at('Fire Bolt', 0, 17).parts[0].damage).toBe('4d10 fire')
    expect(at('Eldritch Blast', 0, 11)).toMatchObject({ times: 3, parts: [{ damage: '1d10 force' }] })
  })
  it('take the type and changes of the player', () => {
    expect(at('Chromatic Orb', 1, 5, {}, 'cold').parts[0].damage).toBe('3d8 cold')
    expect(at('Fireball', 3, 5, { type: 'cold', more: '1d4' }).parts[0].damage).toBe('8d6 + 1d4 cold')
  })
})

describe('casting', () => {
  it('concentrates, and what it did to you ends with that', () => {
    let c = slots(add(add(make(), { spell: 'fly' }), { spell: 'shield_of_faith' }), { 1: 2, 3: 1 })
    c = cast(c, 'Fly', { by: 'slot', level: 3 }, { self: true })
    expect(comp(c).stat('speed.fly')).toBe(60)
    expect(c.concentratingOn).toMatchObject({ name: 'Fly', holds: ['spell:fly'] })
    expect(c.effectRounds).toMatchObject({ concentrating: 100, 'spell:fly': 100 })
    const ac = comp(c).stat('ac')
    c = cast(c, 'Shield of Faith', { by: 'slot', level: 1 }, { self: true })
    expect(c.activeEffects).toEqual(['concentrating', 'spell:shield_of_faith'])
    expect(comp(c).stat('ac')).toBe(ac + 2)
    expect(tidyCasts({ ...c, activeEffects: ['spell:shield_of_faith'] }).activeEffects).toEqual([])
  })
  it('counts the level and the choice', () => {
    let c = slots(add(add(make(), { spell: 'aid' }), { spell: 'protection_from_energy' }), { 3: 3 })
    const hp = comp(c).stat('hp')
    c = cast(c, 'Aid', { by: 'slot', level: 3 }, { level: 3, self: true })
    expect(comp(c).stat('hp')).toBe(hp + 10)
    c = cast(c, 'Protection from Energy', { by: 'slot', level: 3 }, { pick: 'fire', self: true })
    expect(comp(c).defenses.map((d) => d.key)).toContain('resist.fire')
    expect(effectDef(reg, 'spell:protection_from_energy~fire')?.name).toBe('Protection from Energy (Fire)')
  })
  it('is stopped by Rage, armor you are not trained in and full hands', () => {
    const c = add(make({ activeEffects: ['raging'] }), { spell: 'fire_bolt' }), p: Pay = { by: 'none' }
    expect(castStops(c, comp(c), reg, get(c, 'Fire Bolt'), p)).toEqual(["You can't cast spells: Raging"])
    const w = add(make({ classId: '', inventory: [item('Plate Armor')] }), { spell: 'fire_bolt' })
    expect(castStops(w, comp(w), reg, get(w, 'Fire Bolt'), p)[0]).toMatch(/no training with Plate/)
    const h = add(make({ inventory: [item('Longsword', { slot: 'hand0' }), item('Shield', { slot: 'hand1' })] }, { equipSlots: 'rules' }), { spell: 'fire_bolt' })
    expect(castStops(h, comp(h), reg, get(h, 'Fire Bolt'), p)).toEqual(['No free hand (Somatic)'])
  })
})

describe('spells from items', () => {
  it('are in the list with the item as source, its save DC and its charges', () => {
    let c = make({ inventory: [item('Wand of Fireballs')] })
    const s = get(c, 'Fireball')
    expect(s).toMatchObject({ source: 'Wand of Fireballs', dc: { total: 15 } })
    expect(waysToPay(s, c, comp(c)).map((w) => w.level)).toEqual([3, 4, 5])
    c = cast(c, 'Fireball', { by: 'item', charges: 2 }, { level: 4 })
    expect(c.inventory[0].chargesUsed).toBe(2)
  })
  it('use your own numbers when the item says so, or you do', () => {
    const c = make({ inventory: [item('Staff of Fire')] })
    expect(get(c, 'Fireball').dc.total).toBe(11)
    expect(get(add(c, { spell: 'hex', cls: 'warlock' }), 'Fireball').dc.total).toBe(14)
    const w = make({ inventory: [item('Wand of Fireballs')] }), k = get(w, 'Fireball').key
    expect(get({ ...w, settings: { ...w.settings, spells: { edits: { [k]: { ability: 'cha' } } } } }, 'Fireball').dc.total).toBe(14)
  })
  it('all have their numbers, and are known or at least named', () => {
    for (const it of Object.values(reg.items)) if (it.spells) {
      const c = make({ inventory: [{ uid: 'u', itemId: it.id, qty: 1, equipped: true, attuned: true }] })
      for (const s of spellsOf(c, comp(c), reg)) { expect(s.def.name).toBeTruthy(); expect(waysToPay(s, c, comp(c)).length, it.name).toBeGreaterThan(0); expect(s.level).toBeGreaterThanOrEqual(s.def.level) }
    }
  })
})

describe('spells that hit more than once', () => {
  const cast = (name: string, level: number, more: Partial<Parameters<typeof rollSpell>[0]> = {}) => { const char = add(make(), { spell: name, cls: 'wizard' }), c = comp(char), s = spellsOf(char, c, reg)[0]; return rollSpell({ s, rolls: rollsAt(s, level, c, char.level), char, comp: c, reg, mode: 'normal', ...more }) }
  it('roll each attack with its own damage', () => {
    for (let k = 0; k < 40; k++) {
      const rays = cast('scorching_ray', 3)
      expect(rays.map((h) => h.name)).toEqual([1, 2, 3, 4].map((n) => `Scorching Ray ray ${n}`))
      for (const h of rays) { expect(h.hit).toBeTruthy(); expect(h.miss).toBe(h.hit!.natural === 1); expect(!!h.damage).toBe(!h.miss); expect(h.crit).toBe(h.hit!.natural === 20) }
    }
    const darts = cast('magic_missile', 2)
    expect(darts).toHaveLength(4)
    expect(darts.every((h) => !h.hit && h.damage!.total >= 2 && h.damage!.total <= 5)).toBe(true)
    expect(cast('fireball', 3).map((h) => h.name)).toEqual(['Fireball'])
  })
  it('take what is added for this cast on every hit', () => {
    const plain = cast('scorching_ray', 2)[0].hit!, rays = cast('scorching_ray', 2, { change: { toHit: 100, damage: '5', crit: true, mode: 'advantage' } })
    for (const h of rays) {
      expect(h.hit!.total).toBeGreaterThan(100); expect(h.hit!.expr).not.toBe(plain.expr); expect(h.crit).toBe(true)
      expect(h.damage!.total).toBeGreaterThanOrEqual(9); expect(h.damage!.split).toEqual([{ type: 'fire', total: h.damage!.total }])
    }
  })
  it('can roll only the damage', () => { const l = cast('scorching_ray', 2, { only: 'damage' }); expect(l).toHaveLength(3); expect(l.every((h) => !h.hit && h.damage)).toBe(true) })
})

describe('spells cast on a hit', () => {
  const c = slots(add(add(make(), { spell: 'divine_smite', cls: 'paladin' }), { spell: 'ensnaring_strike', cls: 'ranger' }), { 1: 2, 2: 1 }), names = (ranged: boolean, x = c) => hitSpells(x, comp(x), reg, ranged).map((h) => h.s.def.name)
  it('are offered for the attacks they work with', () => { expect(names(false)).toEqual(['Divine Smite', 'Ensnaring Strike']); expect(names(true)).toEqual(['Ensnaring Strike']) })
  it('add their damage, or only a save, and use the slot picked', () => {
    const [smite, vines] = hitSpells(c, comp(c), reg, false, { [spellsOf(c, comp(c), reg).find((s) => s.def.id === 'divine_smite')!.key]: { by: 'slot', level: 2 } })
    expect(smite).toMatchObject({ damage: '3d8 radiant', stop: '', way: { level: 2 } })
    expect(vines).toMatchObject({ damage: undefined, save: 'str' })
    const after = castSpell(c, comp(c), reg, smite.s, { pay: smite.way.pay, level: smite.way.level, id: 'x' })
    expect(after.resourcesUsed['Level 2 Spell Slots']).toBe(1)
  })
  it('need the Bonus Action', () => { const t: Character = { ...c, turnBased: true, turnUsed: { bonus: 1 } }; expect(hitSpells(t, comp(t), reg, false)[0].stop).toBe('No Bonus Actions left this turn') })
})
