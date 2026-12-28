import { describe, expect, it } from 'vitest'
import { compute } from '../src/engine/compute'
import { addExtra, blockOf, choicesOf, extrasOf, hurt, hurtExtra, healed, hampered, removeExtra, resolveBlock, restExtras, setExtra, settleExtras, through, countOf, groupsOf, numsOf } from '../src/engine/extras'
import { buildRegistry } from '../src/engine/loader'
import { castSpell, spellsOf } from '../src/engine/spells'
import { entriesFrom, parseBlock, PARTS, rollsOf } from '../src/engine/statblock'
import { fitsChoice, summonOptions } from '../src/ui/extras/SummonPick'
import { newCharacter } from '../src/state'
import type { Character } from '../src/engine/types'

const reg = buildRegistry()
const fresh = () => newCharacter(reg.rules.abilities.map((a) => a.id))
const mage = (spell: string): Character => { const c = fresh(); return { ...c, level: 9, settings: { ...c.settings, spells: { list: [{ id: 'a', spell, ability: 'int' }] } } as Character['settings'] } }
const cast = (c: Character, level: number, summon: Parameters<typeof castSpell>[4]['summon']) => { const comp = compute(c, reg), s = spellsOf(c, comp, reg).find((x) => x.key === 'own:a')!; return castSpell(c, comp, reg, s, { pay: { by: 'none' }, level, self: true, id: crypto.randomUUID(), summon }) }

describe('stat blocks', () => {
  it('has every creature whole', () => {
    expect(reg.errors).toEqual([])
    const all = Object.values(reg.creatures).filter((d) => !d.spellOnly)
    expect(all.length).toBe(326)
    for (const d of all) { expect([d.name, typeof d.ac, typeof d.hp, Object.keys(d.scores!).length, !!d.speed, !!d.cr, !!d.page, !!d.actions?.length || d.name === 'Shrieker Fungus']).toEqual([d.name, 'number', 'number', 6, true, true, true, true]) }
  })
  it('has a creature and words for everything spells bring', () => {
    for (const s of Object.values(reg.spells)) for (const id of [...(s.summons?.from ?? []), ...(s.summons?.either?.flatMap((g) => g.from) ?? [])]) expect(reg.creatures[id], `${s.name}: ${id}`).toBeTruthy()
    for (const d of Object.values(reg.creatures)) for (const f of d.forms ?? [undefined]) {
      const b = resolveBlock(d, f?.name, { slot: 6, attack: 9, dc: 17, mod: 5, pb: 4 })
      for (const [k] of PARTS) for (const e of b[k] ?? []) expect(e.text).not.toMatch(/[{}]|undefined|NaN/)
    }
  })
  it('works out what its lines roll', () => {
    const roll = (id: string, name: string) => rollsOf(reg.creatures[id].actions!.find((e) => e.name.startsWith(name))!)
    expect(roll('imp', 'Sting')).toEqual({ attack: { bonus: 5 }, damage: '1d6+3 piercing + 2d6 poison' })
    expect(roll('constrictor_snake', 'Constrict')).toMatchObject({ save: { ability: 'str', dc: 12 }, damage: '3d4 bludgeoning' })
    expect(rollsOf({ name: '', text: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.' })).toMatchObject({ attack: { bonus: 4 } })
  })
  it('reads one that is pasted in', () => {
    const b = parseBlock('Goblin Boss\nSmall Fey (Goblinoid), Chaotic Neutral\nAC 17 Initiative +2 (12)\nHP 21 (6d6)\nSpeed 30 ft.\nStr 10 +0 +0 Dex 15 +2 +2 Con 10 +0 +0\nInt 10 +0 +0 Wis 8 −1 −1 Cha 10 +0 +2\nSkills Stealth +6\nSenses Darkvision 60 ft.; Passive\nPerception 9\nCR 1 (XP 200; PB +2)\nActions\nMultiattack. The goblin makes two attacks.\nScimitar. Melee Attack Roll: +4, reach 5 ft. Hit: 5 (1d6 + 2) Slashing\ndamage.')
    expect(b).toMatchObject({ name: 'Goblin Boss', size: 'Small', type: 'Fey (Goblinoid)', ac: 17, hp: 21, hpDice: '6d6', scores: { str: 10, wis: 8 }, saves: { cha: 2 }, senses: 'Darkvision 60 ft.; Passive Perception 9', cr: '1' })
    expect(b.actions?.map((e) => e.name)).toEqual(['Multiattack', 'Scimitar'])
    expect(rollsOf(b.actions![1]).damage).toBe('1d6+2 slashing')
    expect(entriesFrom('**Bite.** It bites.')).toEqual([{ name: 'Bite', text: 'It bites.' }])
  })
})

describe('Hit Points', () => {
  it('takes Temporary Hit Points first, and heals to full', () => {
    expect(hurt({ hp: 10, temp: 4 }, 6, 12)).toEqual({ hp: 8, temp: undefined })
    expect(healed({ hp: 10 }, 5, 12)).toEqual({ hp: undefined })
  })
  it('halves, doubles and stops damage by type', () => {
    const b = { resist: 'Cold, Fire', immune: 'Poison; Exhaustion', vulnerable: 'Bludgeoning' }
    expect([through(7, 'fire', b), through(7, 'poison', b), through(7, 'bludgeoning', b), through(7, undefined, b)]).toEqual([3, 0, 14, 7])
  })
  it('comes back with a Long Rest', () => {
    let c = addExtra(fresh(), { from: 'wolf', hp: 3, used: ['Howl (1/Day)'] })
    expect(extrasOf(restExtras(c, 'short'))[0]).toMatchObject({ hp: 3, used: ['Howl (1/Day)'] })
    c = restExtras(c, 'long'); expect(extrasOf(c)[0].hp).toBeUndefined(); expect(extrasOf(c)[0].used).toBeUndefined()
  })
  it('knows which conditions hamper it', () => { expect(hampered({ uid: 'x', conditions: ['poisoned'] }, reg, 'attack')).toEqual(['poisoned']) })
})

describe('summons', () => {
  it('brings a steed that goes by its caster, and a new one replaces it', () => {
    let c = cast(mage('find_steed'), 4, [{ from: 'otherworldly_steed', form: 'Fey' }]); const comp = compute(c, reg), s = spellsOf(c, comp, reg).find((x) => x.key === 'own:a')!, b = blockOf(extrasOf(c)[0], reg, [s], comp)
    expect(b).toMatchObject({ ac: 14, hp: 45, type: 'Fey', speed: '60 ft., Fly 60 ft.' })
    expect(b.bonusActions?.map((e) => e.name)).toEqual(['Fey Step (Recharges after a Long Rest)'])
    expect(rollsOf(b.actions![0])).toEqual({ attack: { bonus: s.hit.total }, damage: '1d8+4 psychic' })
    c = cast(c, 2, [{ from: 'otherworldly_steed', form: 'Fiend' }]); expect(extrasOf(c).map((x) => x.form)).toEqual(['Fiend'])
  })
  it('has the familiar chosen, and makes it well when it is cast on again', () => {
    let c = cast(mage('find_familiar'), 1, [{ from: 'owl', as: 'Fey' }]); const x = extrasOf(c)[0]
    expect(blockOf(x, reg).type).toBe('Fey'); expect(x.cast?.peaceful).toBe(true)
    c = cast(setExtra(c, x.uid, (y) => ({ ...y, hp: 0 })), 1, [{ extra: x.uid }]); expect(extrasOf(c)).toHaveLength(1); expect(extrasOf(c)[0].hp).toBeUndefined()
    expect(choicesOf(reg.spells.find_familiar, reg).map((d) => d.name)).toEqual(expect.arrayContaining(['Bat', 'Cat', 'Frog', 'Hawk', 'Lizard', 'Octopus', 'Owl', 'Rat', 'Raven', 'Spider', 'Weasel']))
  })
  it('ends with its spell, and the spell with it', () => {
    const c = cast(mage('giant_insect'), 5, [{ from: 'giant_insect', form: 'Wasp' }]), x = extrasOf(c)[0]
    expect(blockOf(x, reg)).toMatchObject({ ac: 16, hp: 40 }); expect(settleExtras(c)).toBe(c)
    expect(extrasOf(settleExtras({ ...c, activeEffects: [] }))).toEqual([])
    expect(removeExtra(c, x.uid).activeEffects).not.toContain(x.cast!.on)
  })
  it('only sends away one that was in Extras already', () => {
    let c = addExtra(mage('giant_insect'), { block: { id: 'own', name: 'Buzz', hp: 9 } }); c = cast(c, 4, [{ extra: extrasOf(c)[0].uid }])
    expect(extrasOf(c)[0].cast?.kept).toBe(true)
    const over = extrasOf(settleExtras({ ...c, activeEffects: [] })); expect(over).toHaveLength(1); expect(over[0]).toMatchObject({ away: true }); expect(over[0].cast).toBeUndefined()
  })
  it('ends Phantom Steed on any damage', () => {
    const c = cast(mage('phantom_steed'), 3, [{ from: 'riding_horse' }]), x = extrasOf(c)[0]
    expect(blockOf(x, reg)).toMatchObject({ name: 'Phantom Steed', speed: '100 ft.' }); expect(extrasOf(hurtExtra(c, x.uid, 1, 13))).toEqual([])
  })
  it('counts how many', () => {
    const at = (id: string, level: number) => { const c = mage(id), comp = compute(c, reg), s = spellsOf(c, comp, reg).find((x) => x.key === 'own:a')!; return countOf(s.def, numsOf(s, comp, level)) }
    expect([at('animate_dead', 3), at('animate_dead', 5), at('create_undead', 6), at('create_undead', 9), at('giant_insect', 6)]).toEqual([1, 5, 3, 6, 1])
  })
  it('has Create Undead pick so many of one kind or another', () => {
    const c = mage('create_undead'), comp = compute(c, reg), s = spellsOf(c, comp, reg).find((x) => x.key === 'own:a')!, at = (n: number) => summonOptions(c, reg, s, comp, n)
    expect(groupsOf(s.def, numsOf(s, comp, 9))).toEqual([{ from: ['ghoul'], most: 6 }, { from: ['ghast', 'wight'], most: 3 }, { from: ['mummy'], most: 2 }])
    expect([6, 8, 9].map((n) => at(n).options.map((o) => `${o.name} ${o.most}`))).toEqual([['Ghoul 3'], ['Ghoul 5', 'Ghast 2', 'Wight 2'], ['Ghoul 6', 'Ghast 3', 'Wight 3', 'Mummy 2']])
    const fits = (n: number, ...l: string[]) => fitsChoice(l.map((from) => ({ from })), at(n))
    expect([fits(8, 'ghast', 'wight'), fits(8, 'ghast', 'ghast', 'wight'), fits(8, 'ghoul', 'ghast'), fits(7, 'ghast'), fits(9, 'mummy', 'mummy')]).toEqual([true, false, false, false, true])
  })
})
