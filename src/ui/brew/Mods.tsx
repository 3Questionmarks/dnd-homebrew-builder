// What homebrew gives: a table of modifiers, a type, what it changes and how, each row; and options, a choice between
// named options that each have modifiers of their own. engine/brew/mods.ts makes them into effects and choices.
import { useState, type ReactNode } from 'react'
import { AddMenu, type MenuItem } from './AddMenu'
import { Actions } from './Actions'
import { effectOptions } from '../../engine/effectList'
import { WhenPicker } from './When'
import { ValueBox } from './Values'
import { KINDS } from '../../engine/equipment'
import { Prereqs } from './Prereqs'
import { readPrerequisite } from '../../engine/brew/feat'
import { modernNeed, requiresCheck, requiresText } from '../../engine/prereq'
import { parse } from 'yaml'
import { emptyGroup, isChoice, newGroup, ofLevels, type Mod, type ModType, type OptionForm, type OptionGroup } from '../../engine/brew/mods'
import { DAMAGE_TYPES } from '../../engine/dice'
import { slug } from '../../engine/loader'
import { optionsIn } from '../../engine/compute'
import { optionLists, takers } from '../../engine/optionLists'
import type { AttackDef, Registry } from '../../engine/types'
import { AttackFields } from './Attack'
import { Chips, Field, Segments, TextBox } from './parts'

type Sub = 'stat' | 'roll' | 'prof' | 'expert' | 'half' | 'damage' | 'condition' | 'name' | 'rule' | 'flag' | 'tempOn' | 'dieRule' | 'actionKind' | 'effect' | 'spellId' | 'ability' | 'none'
type Val = 'formula' | 'dice' | 'text' | 'none' | 'amount'
/** [type, name, group, what it changes, how] */
const TYPES: [ModType, string, string, Sub, Val][] = [
  ['bonus', 'Bonus', 'Numbers', 'stat', 'formula'],
  ['set', 'Set', 'Numbers', 'stat', 'formula'],
  ['setBase', 'Set base', 'Numbers', 'stat', 'formula'],
  ['atLeast', 'Minimum', 'Numbers', 'stat', 'formula'],
  ['atMost', 'Maximum', 'Numbers', 'stat', 'formula'],
  ['multiply', 'Multiplier', 'Numbers', 'stat', 'formula'],
  ['scale', 'Change by a percentage', 'Numbers', 'stat', 'formula'],
  ['unarmoredAC', 'Armor Class without armor', 'Other numbers', 'none', 'formula'],
  ['tempHp', 'Temporary Hit Points', 'Other numbers', 'tempOn', 'formula'],
  ['override', "Change a rule's formula", 'Other numbers', 'rule', 'formula'],
  ['advantage', 'Advantage', 'Rolls', 'roll', 'none'],
  ['disadvantage', 'Disadvantage', 'Rolls', 'roll', 'none'],
  ['rollBonus', 'Add dice or a number', 'Rolls', 'roll', 'dice'],
  ['autoFail', 'Fails automatically', 'Rolls', 'roll', 'none'],
  ['saveAdv', 'Advantage on saves against…', 'Rolls', 'none', 'text'],
  ['saveDis', 'Disadvantage on saves against…', 'Rolls', 'none', 'text'],
  ['d20Is', 'The d20 counts as', 'Rolls', 'roll', 'formula'],
  ['d20Min', 'Minimum roll', 'Rolls', 'dieRule', 'formula'],
  ['reroll', 'Re-roll', 'Rolls', 'dieRule', 'formula'],
  ['rollHelp', 'Help with a roll', 'Rolls', 'none', 'none'],
  ['attack', 'An attack in the list', 'Attacks', 'none', 'none'],
  ['rider', 'Add-on to an attack', 'Attacks', 'none', 'none'],
  ['dice', 'Extra damage dice', 'Attacks', 'none', 'none'],
  ['hitDice', 'Extra damage on every hit', 'Attacks', 'none', 'none'],
  ['unarmed', 'Unarmed Strikes deal', 'Attacks', 'none', 'none'],
  ['proficiency', 'Proficiency', 'Proficiencies', 'prof', 'none'],
  ['expertise', 'Expertise', 'Proficiencies', 'expert', 'none'],
  ['halfProficiency', 'Half proficiency', 'Proficiencies', 'half', 'none'],
  ['resist', 'Resistance', 'Defenses', 'damage', 'none'],
  ['immune', 'Immunity', 'Defenses', 'damage', 'none'],
  ['vulnerable', 'Vulnerability', 'Defenses', 'damage', 'none'],
  ['conditionImmune', 'Immunity to a condition', 'Defenses', 'condition', 'none'],
  ['lessDamage', 'Less damage taken', 'Defenses', 'none', 'none'],
  ['extraAction', 'An extra action', 'Turns and rests', 'none', 'none'],
  ['noActions', "Can't take", 'Turns and rests', 'actionKind', 'none'],
  ['eachTurn', 'At the start of each turn', 'Turns and rests', 'none', 'none'],
  ['regains', 'Regains Hit Points over time', 'Turns and rests', 'none', 'none'],
  ['keepsSpeed', "Speed isn't lowered by", 'Turns and rests', 'effect', 'none'],
  ['keeps', "Doesn't end an effect", 'Turns and rests', 'effect', 'none'],
  ['flag', 'Always on', 'Turns and rests', 'flag', 'none'],
  ['chooseScore', 'Ability scores to choose', 'The player chooses', 'none', 'amount'],
  ['chooseSkill', 'Skills to choose', 'The player chooses', 'none', 'none'],
  ['chooseLanguage', 'Languages to choose', 'The player chooses', 'none', 'none'],
  ['chooseFeat', 'A feat to choose', 'The player chooses', 'none', 'none'],
  ['chooseTool', 'A tool to choose', 'The player chooses', 'none', 'none'],
  ['chooseSpell', 'Spells to choose', 'The player chooses', 'none', 'none'],
  ['chooseSpellAbility', 'The ability its spells are cast with', 'The player chooses', 'none', 'none'],
  ['chooseOption', 'Options from a list (fighting styles…)', 'The player chooses', 'none', 'none'],
  ['spell', 'A spell', 'Spells', 'spellId', 'none'],
  ['spellAbility', 'Its spells are cast with', 'Spells', 'ability', 'none'],
  ['spellBonus', 'Spell bonus', 'Spells', 'none', 'none'],
  ['uses', 'Limited uses', 'Other', 'name', 'formula'],
  ['note', 'Reminder on the sheet', 'Other', 'none', 'text'],
  ['raw', 'Anything else (YAML)', 'Other', 'none', 'none'],
]
/** a line under each in the add menu */
const HINTS: Partial<Record<ModType, string>> = {
  bonus: 'Add to a number, or take away: +1 AC, +10 Speed', set: 'Make a number this, whatever else it would be', setBase: 'Its base, with bonuses still added: Speed 60',
  atLeast: "If it's lower, it becomes this", atMost: "If it's higher, it becomes this", multiply: 'Times this: 1.25 is 25% more', scale: 'By a percentage: +100% doubles',
  tempHp: 'At dawn, after a rest, each turn or as it starts', d20Min: 'The d20, or each damage die, counts as at least this (Reliable Talent, Elemental Adept)', reroll: 'A d20 or damage die at or below this is rolled again once (Halfling Luck)', dice: '1d6 more on a weapon, a kind, Unarmed Strikes', spellBonus: 'Damage, attack, DC, range or casting time of some spells', value: 'The d20 of a Death Saving Throw counts as at least this', unarmoredAC: 'A way to work out AC without armor (Unarmored Defense)',
  override: "Rewrite how one of the app's rules is worked out",
  advantage: 'On some rolls', disadvantage: 'On some rolls', rollBonus: 'Bless, Guidance: +1d4 to some rolls', autoFail: 'Some rolls fail without rolling',
  saveAdv: 'Against charm, poison…', saveDis: 'Against charm, poison…', d20Is: 'Reliable Talent: a d20 below 10 counts as 10', rollHelp: 'A reroll, or a die to add',
  attack: 'A weapon or a natural attack', rider: 'Extra damage or an effect when an attack hits', hitDice: 'Every hit deals this much more', unarmed: "Unarmed Strikes' damage die",
  proficiency: 'Skills, saves, tools, weapons, armor, languages', expertise: 'Double Proficiency Bonus',
  resist: 'Half damage of a type', immune: 'No damage of a type', vulnerable: 'Double damage of a type', conditionImmune: "Can't be Frightened, Poisoned…", lessDamage: 'Heavy Armor Master: take 3 less',
  extraAction: 'Action Surge, a Bonus Action…', noActions: 'No Reactions, no Bonus Actions…', eachTurn: 'Something at the start of each turn', regains: 'Regeneration',
  keepsSpeed: 'Difficult terrain, armor…', keeps: 'Attacking without ending Hidden…', flag: 'Something that is simply always true',
  chooseScore: 'Raise ability scores', chooseSkill: 'Proficiency in skills of their choice', chooseLanguage: 'Languages of their choice', chooseFeat: 'A feat of their choice',
  chooseTool: 'Proficiency with a tool', chooseSpell: 'Spells from a list', chooseSpellAbility: 'Intelligence, Wisdom or Charisma', chooseOption: 'From a list such as Fighting Styles',
  spell: 'Always prepared, or cast in its own way', spellAbility: 'The ability for its spells', uses: 'Times it can be used, and when they come back', note: 'Words shown on the sheet',
  raw: 'Write it out as the content files do',
}
const info = (t: ModType) => TYPES.find((x) => x[0] === t)!
const modName = (t: ModType) => info(t)[1]
const up = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

type Opt = [string, string]
/** kept for what already has them, but not offered: Set base and Extra damage dice do what they do */
const HIDDEN: string[] = ['scale', 'unarmoredAC', 'hitDice']
/** what a row of each kind can change, by group */
function subs(kind: Sub, reg: Registry): [string, Opt[]][] {
  const ab = reg.rules.abilities, sk = reg.rules.skills
  switch (kind) {
    case 'stat': return [
      ['General', [['ac', 'Armor Class'], ['hp', 'Hit Point maximum'], ['initiative', 'Initiative'], ['prof', 'Proficiency Bonus'], ['critRange', 'Critical Hit range'], ['concentrationDC', 'Concentration save DC'], ['maxDex', 'Dexterity medium armor adds, at most']]],
      ['Passive', sk.map((s): Opt => [`passive.${s.id}`, `Passive ${s.name}`])],
      ['Speed', [['speed', 'Speed'], ['speed.fly', 'Fly Speed'], ['speed.swim', 'Swim Speed'], ['speed.climb', 'Climb Speed'], ['speed.burrow', 'Burrow Speed']]],
      ['Senses', [['sense.darkvision', 'Darkvision'], ['sense.blindsight', 'Blindsight'], ['sense.tremorsense', 'Tremorsense'], ['sense.truesight', 'Truesight']]],
      ['Ability scores', ab.map((a): Opt => [`score.${a.id}`, a.name])],
      ['Ability score maximum', ab.map((a): Opt => [`max.${a.id}`, a.name])],
      ['Attacks', [['attack', 'Attack rolls'], ['attack.melee', 'Melee attack rolls'], ['attack.ranged', 'Ranged attack rolls'], ['attack.unarmed', 'Unarmed Strike attacks'], ['attack.natural', 'Natural weapon attacks'], ['damage', 'Damage'], ['damage.melee', 'Melee damage'], ['damage.ranged', 'Ranged damage'], ['damage.unarmed', 'Unarmed Strike damage'], ['damage.natural', 'Natural weapon damage']]],
      ['Spells', [['spell.attack', 'Spell attack rolls'], ['spell.dc', 'Spell save DC'],
        ...ab.flatMap((a): Opt[] => [[`spell.attack.${a.id}`, `Spell attacks cast with ${a.name}`], [`spell.dc.${a.id}`, `Spell save DC with ${a.name}`]]),
        ...Object.values(reg.classes).filter((c) => c.spellcasting || ab.some((a) => a.casters?.includes(c.id)) || Object.values(reg.subclasses).some((x) => x.class === c.id && x.spellcasting)).flatMap((c): Opt[] => [[`spell.attack.${c.id}`, `${c.name} spell attacks`], [`spell.dc.${c.id}`, `${c.name} spell save DC`]])]],
      ['Spell slots', [['slots.L', 'Spell slots of some levels']]],
      ['Turns', [['actionsPerTurn', 'Actions each turn'], ['bonusActionsPerTurn', 'Bonus Actions each turn'], ['reactionsPerTurn', 'Reactions each turn'], ['attacksPerAction', 'Attacks with the Attack action']]],
      ['Gear', [['attunementSlots', 'Attunement slots'], ['carryingCapacity', 'Carrying capacity'], ['dragLimit', 'Push, drag or lift'], ['encumberedAt', 'Encumbered over (variant rule)'], ['heavilyEncumberedAt', 'Heavily Encumbered over (variant rule)'],
        ['gradedLightAt', 'Light load up to (graded rule)'], ['gradedMidAt', 'Heavy load over (graded rule)'], ['gradedHeavyAt', 'Encumbered over (graded rule)'], ...KINDS.filter(([k]) => k !== 'other').map(([k, n]): Opt => [`slot.${k}`, `Slots for ${n.toLowerCase()}`])]],
      ['Rests and time', [['restHours.short', 'Hours for a Short Rest'], ['restHours.long', 'Hours for a Long Rest'], ['foodNeed', 'Food needed a day'], ['workSpeed', 'Speed at projects']]],
      ['Weapon attacks', weaponKinds(reg, 'attack')],
      ['Weapon damage', weaponKinds(reg, 'damage')],
      ['Saving throws', ab.map((a): Opt => [`save.${a.id}`, a.name])],
      ['Ability checks', [['check', 'All ability checks'], ...ab.map((a): Opt => [`check.${a.id}`, `${a.name} checks`])]],
      ['Skills', [['skills', 'All skills'], ...sk.map((s): Opt => [`skill.${s.id}`, s.name])]],
      ['Tools', tools(reg)],
    ]
    case 'roll': return [
      ['Any', [['d20', 'Every D20 Test'], ['check', 'Ability checks'], ['save', 'Saving throws'], ['attack', 'Attack rolls'], ['attack.melee', 'Melee attack rolls'], ['attack.ranged', 'Ranged attack rolls'], ['initiative', 'Initiative'], ['deathSave', 'Death Saving Throws']]],
      ['With proficiency', [['proficient', 'Every roll with proficiency'], ['check.proficient', 'Ability checks with proficiency'], ['save.proficient', 'Saving throws with proficiency'], ['attack.proficient', 'Attack rolls with proficiency']]],
      ['Ability checks', ab.map((a): Opt => [`check.${a.id}`, a.name])],
      ['Saving throws', ab.map((a): Opt => [`save.${a.id}`, a.name])],
      ['Skills', [['skills', 'All skills'], ...sk.map((s): Opt => [`skill.${s.id}`, s.name])]],
      ['Tools', tools(reg)],
      ['Weapon attacks', [['attack.unarmed', 'Unarmed Strikes'], ['attack.natural', 'Natural weapons'], ...weaponKinds(reg, 'attack')]],
    ]
    case 'dieRule': return [...subs('roll', reg),
      ['Damage dice', [['damage', 'All damage'], ['damage.weapon', 'Weapon damage'], ['damage.melee', 'Melee weapon damage'], ['damage.ranged', 'Ranged weapon damage'], ['damage.unarmed', 'Unarmed Strike damage'], ['damage.natural', 'Natural weapon damage'],
        ['damage.spell', 'Spell damage'], ['damage.spell.L', 'Spell damage of some levels']]],
      ['Damage of a type', DAMAGE_TYPES.map((t): Opt => [`damage.${t}`, `${up(t)} damage`])],
      ['Damage of a weapon', weaponKinds(reg, 'damage')]]
    case 'prof': return profGroups(reg)
    case 'expert': return profGroups(reg).filter(([g]) => g === 'Skills' || g === 'Tools')
    case 'half': return [['Every check', [['*checks', 'Every ability check without proficiency (Jack of All Trades)']]], ...profGroups(reg).filter(([g]) => g === 'Skills' || g === 'Tools' || g === 'Saving throws')]
    case 'damage': return [['Damage', DAMAGE_TYPES.map((t): Opt => [t, up(t)])]]
    case 'rule': return [['Rules', Object.keys(reg.rules.formulas ?? {}).map((k): Opt => [k, up(k.replace(/([A-Z])/g, ' $1').toLowerCase())])]]
    case 'flag': return [['On', [['deathSaveAgain', 'A failed Death Saving Throw is rolled again'], ['doubleHitDice', 'Hit Point Dice heal twice as much'], ['maxHitDice', 'Hit Point Dice heal as much as they can'], ['wards', 'Drops to 1 Hit Point instead of 0, once'], ['noSpells', "Can't cast spells"], ['somaticHandsFull', 'Somatic components with hands full'], ['halfOnChecks', 'Half proficiency on ability checks without it']]]]
    case 'tempOn': return [['Given', [['dawn', 'Each dawn'], ['short', 'As a Short Rest ends'], ['long', 'As a Long Rest ends'], ['turn', 'At the start of each turn'], ['start', 'As it starts']]]]
    case 'actionKind': return [['Kinds', [['action', 'Actions'], ['bonus', 'Bonus Actions'], ['reaction', 'Reactions']]]]
    case 'effect': { const l = effectOptions(reg); return [...new Set(l.map((e) => e.group))].map((g): [string, Opt[]] => [g, l.filter((e) => e.group === g).map((e): Opt => [e.id, e.name])]) }
    case 'ability': return [['Abilities', ab.map((a): Opt => [a.id, a.name])]]
    case 'spellId': return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l): [string, Opt[]] => [l ? `Level ${l}` : 'Cantrips', Object.values(reg.spells).filter((x) => x.level === l).sort((a, b) => a.name.localeCompare(b.name)).map((x): Opt => [x.id, x.name])]).filter(([, o]) => o.length)
    case 'condition': return [['Conditions', Object.values(reg.glossary).filter((g) => g.category === 'condition').sort((a, b) => a.name.localeCompare(b.name)).map((g): Opt => [g.id, g.name])]]
    default: return []
  }
}

/** a weapon kind, property or one weapon, for its attack or damage */
const weaponKinds = (reg: Registry, k: 'attack' | 'damage'): Opt[] => [
  ...[['simple', 'Simple weapons'], ['martial', 'Martial weapons'], ['finesse', 'Finesse weapons'], ['light', 'Light weapons'], ['heavy', 'Heavy weapons'], ['thrown', 'Thrown weapons'], ['two-handed', 'Two-Handed weapons'], ['versatile', 'Versatile weapons'], ['reach', 'Reach weapons'], ['ammunition', 'Ammunition weapons']].map(([id, n]): Opt => [`${k}.${id}`, n]),
  ...Object.values(reg.items).filter((it) => it.type === 'weapon' && !it.rarity).sort((a, b) => a.name.localeCompare(b.name)).map((it): Opt => [`${k}.${it.id}`, it.name]),
]
const tools = (reg: Registry) => Object.values(reg.items).filter((it) => it.type === 'tool').map((it): Opt => [`tool.${it.id}`, it.name]).sort((a, c) => a[1].localeCompare(c[1]))
/** What can be proficient, by group. */
export function profGroups(reg: Registry, skillsOnly = false): [string, Opt[]][] {
  const skills = reg.rules.skills.map((s): Opt => [`skill.${s.id}`, s.name])
  if (skillsOnly) return [['Skills', skills]]
  return [['Skills', skills], ['Saving throws', reg.rules.abilities.map((a): Opt => [`save.${a.id}`, a.name])],
    ['Armor', [['armor.light', 'Light'], ['armor.medium', 'Medium'], ['armor.heavy', 'Heavy'], ['armor.shield', 'Shields']]],
    ['Weapons', [['weapon.simple', 'Simple'], ['weapon.martial', 'Martial']]],
    ['One weapon', Object.values(reg.items).filter((it) => it.type === 'weapon' && !it.rarity).map((it): Opt => [`weapon.${it.id}`, it.name]).sort((a, c) => a[1].localeCompare(c[1]))],
    ['Tools', tools(reg)],
    ['Languages', (reg.rules.languages ?? []).map((l): Opt => [`language.${l.id ?? slug(l.name)}`, l.name])]]
}

/** Every spell, by level, found by its name, school or class */
const spellMenu = (reg: Registry, skip: string[] = []): MenuItem[] => Object.values(reg.spells).filter((x) => !skip.includes(x.id)).sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
  .map((x) => ({ id: x.id, name: x.name, group: x.level ? `Level ${x.level}` : 'Cantrips', hint: [x.school && up(x.school), (x.classes ?? []).map(up).join(', ')].filter(Boolean).join(' · ') }))
const asMenu = (groups: [string, Opt[]][]): MenuItem[] => groups.flatMap(([g, o]) => o.map(([id, name]) => ({ id, name, group: g })))
/** A long list as a button that opens it with a search, in its groups */
function Choose({ value, items, onChange, label, none }: { value: string; items: MenuItem[]; onChange: (v: string) => void; label: string; none?: string }) {
  const at = items.find((x) => x.id === value)
  return <AddMenu className="brew-choose" title={label} label={`${at?.name ?? (value || none || 'Choose…')} ▾`} items={[...(none ? [{ id: '', name: none, group: items[0]?.group ?? '' }] : []), ...items]} onPick={onChange} />
}
const LONG = 12

/** One of a list in groups, or anything typed. */
function Pick({ value, groups, onChange, label, items }: { value: string; groups: [string, Opt[]][]; onChange: (v: string) => void; label: string; items?: MenuItem[] }) {
  const known = groups.some(([, o]) => o.some(([v]) => v === value)), many = groups.reduce((n, [, o]) => n + o.length, 0) > LONG
  return <div className="brew-pick">
    {many ? <Choose label={label} value={known ? value : ''} none={known ? undefined : 'Something else…'} items={[...(items ?? asMenu(groups)), { id: '*', name: 'Something else…', group: 'Something else' }]} onChange={(v) => onChange(v === '*' ? '' : v)} /> : <select aria-label={label} value={known ? value : '*'} onChange={(e) => onChange(e.target.value === '*' ? '' : e.target.value)}>
      {groups.map(([g, o]) => <optgroup key={g} label={g}>{o.map(([v, name]) => <option key={v} value={v}>{name}</option>)}</optgroup>)}
      <option value="*">Something else…</option></select>}
    {!known && <input aria-label={`${label}, as a key`} value={value} placeholder="a key, e.g. passive.insight" onChange={(e) => onChange(e.target.value.trim())} />}
  </div>
}

/** the spell levels a key of some levels goes for, and a quick way to pick a level and those below it */
function Levels({ m, set }: { m: Mod; set: (m: Mod) => void }) {
  const from = m.sub.startsWith('slots.') ? 1 : 0, all = Array.from({ length: 10 - from }, (_, k) => k + from), name = (l: number) => (l ? String(l) : 'Cantrips')
  return <div className="brew-mod-more">
    <small className="muted">Spell levels</small>
    <div className="brew-levels"><Chips label="Spell levels" value={(m.levels ?? []).map(String)} options={all.map((l): Opt => [String(l), name(l)])} onChange={(v) => set({ ...m, levels: v.map(Number).sort((a, b) => a - b) })} />
    <select aria-label="Up to level" value="" onChange={(e) => e.target.value && set({ ...m, levels: all.filter((l) => l <= +e.target.value) })}>
      <option value="">Up to level…</option>{all.filter((l) => l).map((l) => <option key={l} value={l}>{l} and below</option>)}</select></div>
  </div>
}

const fresh = (type: ModType, reg: Registry): Mod => {
  const [, , , sub, val] = info(type), first = subs(sub, reg)[0]?.[1][0]?.[0] ?? ''
  const m: Mod = { type, sub: sub === 'name' ? '' : first, value: val === 'formula' ? (type === 'uses' ? 'prof' : type === 'unarmoredAC' ? '10 + dex + con' : '1') : val === 'dice' ? '1d4' : val === 'amount' ? '1' : '', g: newGroup() }
  if (isChoice(type)) Object.assign(m, { count: 1, from: [], ...(type === 'chooseSkill' ? { grant: 'proficiency' } : {}) })
  if (type === 'uses') m.reset = 'long rest'
  if (type === 'raw') { m.as = 'effect'; m.value = 'add: { speed: 10 }' }
  if (type === 'd20Is' || type === 'd20Min') m.value = '10'
  if (type === 'tempHp') m.value = 'prof'
  const obj: Partial<Record<ModType, Record<string, unknown>>> = {
    attack: { name: 'Attack', ability: 'str', damage: '1d6', damageType: 'bludgeoning' }, rider: { name: '', when: 'hit', add: '1d6', to: 'damage', oncePerTurn: true }, dice: { to: 'damage', dice: '1d6' }, spellBonus: { to: 'damage', add: 'cha' },
    lessDamage: { name: '', halve: true, reaction: true }, rollHelp: { name: '', on: ['check'], add: '1d4' }, hitDice: { dice: '1d4' }, extraAction: { kind: 'action' },
    eachTurn: { heal: '1' }, regains: { dice: '1d6', every: 6 }, unarmed: { damage: '1d6', damageType: 'bludgeoning' },
  }
  if (obj[type]) m.obj = obj[type]
  if (type === 'spell') m.obj = {}
  if (type === 'chooseSpell') Object.assign(m, { obj: {}, levels: [1], schools: [] })
  if (type === 'chooseOption') { const l = optionLists(reg)[0]; Object.assign(m, { sub: l?.id ?? '', cname: l?.name, obj: {} }) }
  return m
}

/** The modifiers, as a table. */
export function ModTable({ mods, onChange, reg }: { mods: Mod[]; onChange: (m: Mod[]) => void; reg: Registry }) {
  const set = (i: number, m: Mod) => onChange(mods.map((x, j) => (j === i ? m : x)))
  const groups = [...new Set(TYPES.map((t) => t[2]))]
  return <div className="brew-mods">
    {mods.length > 0 && <div className="brew-mod head" aria-hidden><span>Type</span><span>Subtype</span><span>Value</span><span>Only while</span><span /></div>}
    {mods.map((m, i) => {
      const [, , , sub, val] = info(m.type)
      // changing the type keeps what can be kept
      const retype = (type: ModType) => { const n = fresh(type, reg), s = info(type)[3]; set(i, { ...n, ...(s === sub && sub !== 'none' ? { sub: m.sub } : {}), when: m.when }) }
      return <div key={i} className={`brew-mod ${isChoice(m.type) || m.type === 'raw' || m.obj || m.type === 'spell' ? 'tall' : ''}`}>
        <select aria-label="Type" value={m.type} onChange={(e) => retype(e.target.value as ModType)}>
          {groups.map((g) => <optgroup key={g} label={g}>{TYPES.filter((t) => t[2] === g && (!HIDDEN.includes(t[0]) || m.type === t[0])).map(([t, name]) => <option key={t} value={t}>{name}</option>)}</optgroup>)}</select>
        {val === 'text' ? <div className="brew-mod-wide"><input aria-label="Value" value={m.value} placeholder={m.type === 'note' ? 'Once per turn, add {prof} to one damage roll' : 'to avoid or end the [c]Frightened[/c] condition'} onChange={(e) => set(i, { ...m, value: e.target.value })} /></div> : <>
        <div>{sub === 'name' ? <input aria-label="Called" value={m.sub} placeholder="Name, e.g. the feat's" onChange={(e) => set(i, { ...m, sub: e.target.value })} />
          : sub !== 'none' ? <Pick label="Subtype" value={m.sub} groups={subs(sub, reg)} items={sub === 'spellId' ? spellMenu(reg) : undefined} onChange={(v) => set(i, { ...m, sub: v, levels: ofLevels(v) ? m.levels ?? [v.startsWith('slots.') ? 1 : 0] : undefined })} />
          : COLUMNS[m.type]?.sub ? <ColField m={m} k={COLUMNS[m.type]!.sub!} reg={reg} set={(x) => set(i, x)} />
          : isChoice(m.type) ? <ChoiceCount m={m} set={(x) => set(i, x)} /> : null}</div>
        <div>{val === 'dice' ? <input aria-label="Value" value={m.value} title="Dice or a number: 1d4, -2, prof" onChange={(e) => set(i, { ...m, value: e.target.value })} />
          : val === 'formula' ? <ValueBox value={m.value} reg={reg} onChange={(value) => set(i, { ...m, value })} />
          : COLUMNS[m.type]?.val ? <ColField m={m} k={COLUMNS[m.type]!.val!} reg={reg} set={(x) => set(i, x)} value />
          : val === 'amount' ? <label className="brew-inline">+<input type="number" aria-label="Each adds" min={1} max={4} value={m.value || '1'} onChange={(e) => set(i, { ...m, value: String(Math.max(1, +e.target.value || 1)) })} /> each</label>
          : null}
          {m.type === 'multiply' && <select aria-label="Rounded" value={m.round ?? 'down'} onChange={(e) => set(i, { ...m, round: e.target.value === 'down' ? undefined : e.target.value as 'up' })}><option value="down">Rounded down</option><option value="nearest">To the nearest</option><option value="up">Rounded up</option></select>}
          {m.type === 'uses' && <select aria-label="Back on" value={m.reset ?? 'long rest'} onChange={(e) => set(i, { ...m, reset: e.target.value })}><option value="long rest">Long Rest</option><option value="short rest">Short or Long Rest</option></select>}</div>
        </>}
        <div>{!isChoice(m.type) && m.type !== 'raw' && m.type !== 'flag' && <WhenPicker value={m.when} reg={reg} onChange={(w) => set(i, { ...m, when: w })} />}</div>
        <div className="brew-mod-acts">
          <button type="button" className="linkish" disabled={i === 0} aria-label="Move up" title="Move up" onClick={() => onChange(mods.map((x, j) => (j === i - 1 ? m : j === i ? mods[i - 1] : x)))}>↑</button>
          <button type="button" className="linkish danger" aria-label="Remove" title="Remove" onClick={() => onChange(mods.filter((_, j) => j !== i))}>✕</button></div>
        {ofLevels(m.sub) && <Levels m={m} set={(x) => set(i, x)} />}
        {isChoice(m.type) && <ChoiceFrom m={m} set={(x) => set(i, x)} reg={reg} />}
        {m.type === 'raw' && <RawRow m={m} set={(x) => set(i, x)} />}
        {m.type === 'spell' && <div className="brew-mod-more"><GrantFields o={m.obj ?? {}} set={(obj) => set(i, { ...m, obj })} reg={reg} /></div>}
        {m.obj && !isChoice(m.type) && m.type !== 'spell' && (m.type === 'attack' ? <div className="brew-mod-more"><AttackFields a={m.obj as unknown as AttackDef} set={(a) => set(i, { ...m, obj: a as unknown as Record<string, unknown> })} reg={reg} /></div>
          : <ObjFields m={m} set={(x) => set(i, x)} reg={reg} />)}
      </div>
    })}
    <AddMenu className="brew-mod-add" label="+ Add a modifier" items={TYPES.filter((t) => groups.includes(t[2]) && !HIDDEN.includes(t[0])).map(([t, name, group]) => ({ id: t, name, group, hint: HINTS[t] }))}
      onPick={(t) => onChange([...mods, fresh(t as ModType, reg)])} />
  </div>
}

function ChoiceCount({ m, set }: { m: Mod; set: (m: Mod) => void }) {
  if (m.unlock?.length) return <span className="brew-inline muted">{unlockText(m.unlock)}</span>
  return <label className="brew-inline">Choose <input type="number" aria-label="How many" min={1} max={20} value={m.count ?? 1} onChange={(e) => set({ ...m, count: Math.max(1, +e.target.value || 1) })} /></label>
}

/** "3 at level 1, 3 more at level 8" */
const unlockText = (u: number[]) => byLevel(u).map(([l, n], i) => `${n}${i ? ' more' : ''} at level ${l}`).join(', ')
const byLevel = (u: number[]): [number, number][] => [...new Set([...u].sort((a, b) => a - b))].map((l) => [l, u.filter((x) => x === l).length])
const flat = (rows: [number, number][]) => rows.flatMap(([l, n]) => Array.from({ length: n }, () => l))

/** How many picks: all at once, or unlocked level by level (1, 1, 1, 8, 8, 8 is 3 at level 1 and 3 more at 8), counting class or character levels */
export function Picks({ count, unlock, unlockBy, set, byClass }: {
  count: number; unlock?: number[]; unlockBy?: 'class' | 'character'; byClass?: boolean
  set: (v: { count?: number; unlock?: number[]; unlockBy?: 'class' | 'character' }) => void
}) {
  const rows = byLevel(unlock ?? []), put = (r: [number, number][]) => set({ unlock: flat(r), unlockBy: unlockBy ?? (byClass ? 'class' : 'character') })
  return <div className="brew-picks">
    <Segments label="Picks" value={unlock?.length ? 'level' : 'once'} options={[['once', 'All at once'], ['level', 'Unlocked by level']]}
      onChange={(v) => v === 'level' ? put([[1, Math.max(1, count)]]) : set({ count: Math.max(1, unlock?.length || count), unlock: undefined, unlockBy: undefined })} />
    {!unlock?.length ? <Field label="Pick"><input type="number" min={1} max={20} value={count} onChange={(e) => set({ count: Math.max(1, +e.target.value || 1) })} /></Field>
      : <>
        {rows.map(([l, n], j) => <div key={j} className="brew-row">
          <Field label="At level"><input type="number" min={1} max={20} value={l} onChange={(e) => put(rows.map((r, y) => (y === j ? [Math.min(20, Math.max(1, +e.target.value || 1)), r[1]] : r)))} /></Field>
          <Field label={j ? 'Pick this many more' : 'Pick'}><input type="number" min={1} max={20} value={n} onChange={(e) => put(rows.map((r, y) => (y === j ? [r[0], Math.max(1, +e.target.value || 1)] : r)))} /></Field>
          {rows.length > 1 && <button type="button" className="linkish danger" aria-label="Remove" onClick={() => put(rows.filter((_, y) => y !== j))}>✕</button>}</div>)}
        <div className="brew-row">
          <button type="button" className="linkish" onClick={() => put([...rows, [Math.min(20, (rows.at(-1)?.[0] ?? 1) + 4), 1]])}>+ More at a later level</button>
          <Field label="Levels counted"><select value={unlockBy ?? (byClass ? 'class' : 'character')} onChange={(e) => set({ unlock, unlockBy: e.target.value as 'class' | 'character' })}>
            <option value="class">Levels in this class</option><option value="character">Character level</option></select></Field></div>
      </>}
  </div>
}

function ChoiceFrom({ m, set, reg }: { m: Mod; set: (m: Mod) => void; reg: Registry }) {
  if (m.type === 'chooseSpell') return <SpellChoice m={m} set={set} reg={reg} />
  if (m.type === 'chooseOption') return <ListChoice m={m} set={set} reg={reg} />
  const from = m.from ?? []
  const opts: Opt[] = m.type === 'chooseScore' || m.type === 'chooseSpellAbility' ? reg.rules.abilities.map((a) => [a.id, a.name])
    : m.type === 'chooseSkill' ? reg.rules.skills.map((s) => [s.id, s.name])
    : m.type === 'chooseLanguage' ? (reg.rules.languages ?? []).map((l): Opt => [l.id ?? slug(l.name), l.name])
    : m.type === 'chooseTool' ? [...new Set(Object.values(reg.items).filter((it) => it.type === 'tool').map((it) => it.toolKind ?? '').filter(Boolean))].map((c): Opt => [c, up(c)])
    : [...new Set(['origin', 'general', 'epic_boon', 'racial', ...Object.values(reg.feats).map((f) => f.category ?? '').filter(Boolean)])].map((c) => [c, up(c)])
  const byCat = m.type === 'chooseFeat' || m.type === 'chooseTool', ids = m.ids ?? []
  const all: Opt[] = m.type === 'chooseFeat' ? Object.values(reg.feats).map((f) => [f.id, f.name]) : Object.values(reg.items).filter((it) => it.type === 'tool').map((it) => [it.id, it.name])
  return <div className="brew-mod-more">
    <small className="muted">{from.length ? (byCat ? 'Of these kinds:' : 'Out of these:') : `${byCat ? 'Of any kind' : 'Out of any'} (pick some to limit it):`}</small>
    <Chips label="Out of" value={from} options={opts} onChange={(v) => set({ ...m, from: v })} />
    {byCat && <div className="brew-row"><small className="muted">Only these{ids.length ? '' : ' (none: any)'}:</small>
      <Chips label="Only these" value={ids} options={ids.map((id): Opt => [id, all.find(([x]) => x === id)?.[1] ?? id])} onChange={(v) => set({ ...m, ids: v.length ? v : undefined })} />
      <AddMenu label="Add…" title="Add one" items={(m.type === 'chooseFeat' ? Object.values(reg.feats).map((f) => ({ id: f.id, name: f.name, group: up(f.category ?? 'feats') })) : all.map(([id, name]) => ({ id, name, group: 'Tools' }))).filter((x) => !ids.includes(x.id)).sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name))} onPick={(id) => set({ ...m, ids: [...ids, id] })} /></div>}
    <div className="brew-row">
      {m.type === 'chooseSkill' && <label className="brew-check"><input type="checkbox" checked={m.grant === 'expertise'} onChange={(e) => set({ ...m, grant: e.target.checked ? 'expertise' : 'proficiency' })} /> Expertise instead of proficiency</label>}
      {m.type === 'chooseScore' && <label className="brew-check"><input type="checkbox" checked={!!m.twice} onChange={(e) => set({ ...m, twice: e.target.checked || undefined })} /> The same score can be picked twice</label>}
      {m.type === 'chooseFeat' && <label className="brew-check"><input type="checkbox" checked={!!m.skipsDm} onChange={(e) => set({ ...m, skipsDm: e.target.checked || undefined })} /> Doesn't need the DM's permission</label>}
      <Field label="Called"><input value={m.cname ?? ''} placeholder={modName(m.type)} onChange={(e) => set({ ...m, cname: e.target.value || undefined })} /></Field>
    </div>
    <Picks count={m.count ?? 1} unlock={m.unlock} unlockBy={m.unlockBy} set={(v) => set({ ...m, ...v })} />
  </div>
}

/** A choice from a list of options: which list, what it leaves out, and who it picks as */
function ListChoice({ m, set, reg }: { m: Mod; set: (m: Mod) => void; reg: Registry }) {
  const lists = optionLists(reg), o = m.obj ?? {}, ids = m.ids ?? [], not = (o.exclude as string[] | undefined) ?? [], tags = (o.tags as string[] | undefined) ?? []
  const inList = optionsIn({ list: m.sub }, reg), named: Opt[] = inList.map((x) => [x.id, x.name]), allTags = [...new Set(inList.flatMap((x) => x.tags ?? []))].sort()
  const put = (k: string, v: unknown) => set({ ...m, obj: { ...o, [k]: v } })
  const pickIds = (label: string, value: string[], onChange: (v: string[]) => void) => <div className="brew-row"><small className="muted">{label}:</small>
    <Chips label={label} value={value} options={value.map((id): Opt => [id, named.find(([x]) => x === id)?.[1] ?? id])} onChange={onChange} />
    <AddMenu label="Add…" title={`${label}: add one`} items={inList.filter((x) => !value.includes(x.id)).map((x) => ({ id: x.id, name: x.name, group: x.tags?.[0] ? up(x.tags[0]) : label }))} onPick={(id) => onChange([...value, id])} /></div>
  return <div className="brew-mod-more">
    <div className="brew-row">
      <Field label="From the list"><input list="brew-lists" value={lists.find((l) => l.id === m.sub)?.name ?? m.sub} placeholder="Fighting Style"
        onChange={(e) => { const l = lists.find((x) => x.name === e.target.value); set({ ...m, sub: l?.id ?? slug(e.target.value), ...(l && (!m.cname || lists.some((x) => x.name === m.cname)) ? { cname: l.name } : {}) }) }} />
        <datalist id="brew-lists">{lists.map((l) => <option key={l.id} value={l.name}>{l.n} options</option>)}</datalist></Field>
      <Field label="Called"><input value={m.cname ?? ''} placeholder={modName(m.type)} onChange={(e) => set({ ...m, cname: e.target.value || undefined })} /></Field>
    </div>
    <Picks count={m.count ?? 1} unlock={m.unlock} unlockBy={m.unlockBy} set={(v) => set({ ...m, ...v })} />
    {!inList.length && m.sub && <small className="muted">Nothing is in this list yet. Options join it by naming it.</small>}
    {pickIds(`Only these${ids.length ? '' : ' (none: any)'}`, ids, (v) => set({ ...m, ids: v.length ? v : undefined }))}
    {pickIds('Not these', not, (v) => put('exclude', v.length ? v : undefined))}
    {allTags.length > 0 && <div className="brew-row"><small className="muted">Only with a tag{tags.length ? '' : ' (none: any)'}:</small>
      <Chips label="Only with a tag" value={tags} options={allTags.map((t): Opt => [t, up(t)])} onChange={(v) => put('tags', v.length ? v : undefined)} /></div>}
    <div className="brew-row"><Field label="Options that say who can take them count it as" wide>
      <select value={typeof o.as === 'string' ? o.as : ''} onChange={(e) => put('as', e.target.value || undefined)}>
        <option value="">What gives this choice</option>
        {takers(reg).map(([g, l]) => <optgroup key={g} label={g}>{l.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</optgroup>)}</select></Field></div>
  </div>
}

function RawRow({ m, set }: { m: Mod; set: (m: Mod) => void }) {
  let err = ''
  try { const v = parse(m.value); if (!v || typeof v !== 'object' || Array.isArray(v)) err = 'Write one effect or choice: keys and values' } catch (e) { err = (e as Error).message.split('\n')[0] }
  return <div className="brew-mod-more">
    <div className="brew-seg" role="radiogroup" aria-label="It's">{(['effect', 'choice'] as const).map((a) => <button type="button" key={a} role="radio" aria-checked={(m.as ?? 'effect') === a} className={(m.as ?? 'effect') === a ? 'on' : ''} onClick={() => set({ ...m, as: a })}>{a === 'effect' ? 'An effect' : 'A choice'}</button>)}</div>
    <textarea className="brew-yaml" rows={Math.min(10, m.value.split('\n').length + 1)} spellCheck={false} value={m.value} aria-label="YAML" onChange={(e) => set({ ...m, value: e.target.value })} />
    {err && <small className="brew-err">{err}</small>}
  </div>
}

/** an option's folding card: open to begin with when it's new, then as the player leaves it */
function OptCard({ start, children }: { start: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(start)
  return <details className="brew-opt" open={open} onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}>{children}</details>
}
const emptyOption = (): OptionForm => ({ name: '', description: '', mods: [], groups: [], rest: {} })
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Choices: the player picks between named options, each giving its own modifiers, actions and choices. */
export function Options({ groups, onChange, reg, depth = 0, byClass }: { groups: OptionGroup[]; onChange: (g: OptionGroup[]) => void; reg: Registry; depth?: number; byClass?: boolean }) {
  const set = (i: number, g: OptionGroup) => onChange(groups.map((x, j) => (j === i ? g : x)))
  return <div className="brew-groups">
    {groups.map((g, i) => {
      const setOpt = (k: number, o: OptionForm) => set(i, { ...g, options: g.options.map((x, j) => (j === k ? o : x)) })
      return <article key={i} className="brew-choice">
        <header className="brew-choice-head">
          <span className="brew-kicker">Choice</span>
          <input className="brew-choice-name" aria-label="The choice is called" value={g.name} placeholder="Its name, e.g. Elemental Focus" onChange={(e) => set(i, { ...g, name: e.target.value })} />
          <button type="button" className="linkish danger" aria-label="Remove this choice" title="Remove this choice" onClick={() => onChange(groups.filter((_, j) => j !== i))}>✕</button>
        </header>
        <section className="brew-choice-part">
          <h5>What it says</h5>
          <TextBox label="Description" value={g.description ?? ''} rows={2} onChange={(description) => set(i, { ...g, description })} />
          <details className="brew-more" open={!!g.short}><summary>Shorter text for the sheet</summary>
            <TextBox label="Short text" value={g.short ?? ''} rows={2} onChange={(short) => set(i, { ...g, short })} /></details>
        </section>
        <section className="brew-choice-part">
          <h5>How many the player picks</h5>
          <Picks count={g.count} unlock={g.unlock} unlockBy={g.unlockBy} byClass={byClass} set={(v) => set(i, { ...g, ...('count' in v ? { count: v.count! } : {}), unlock: v.unlock, unlockBy: v.unlockBy })} />
          <label className="brew-check"><input type="checkbox" checked={!!g.twice} onChange={(e) => set(i, { ...g, twice: e.target.checked || undefined })} /> The same option can be picked more than once</label>
        </section>
        <section className="brew-choice-part">
          <h5>Options to pick from <small className="muted">{g.options.length}</small></h5>
          {g.options.map((o, k) => {
            const sum = [o.pre?.text && `Needs ${o.pre.text}`, o.mods.length && plural(o.mods.length, 'modifier'), o.actions?.length && plural(o.actions.length, 'action'), o.groups.length && plural(o.groups.length, 'choice')].filter(Boolean) as string[]
            return <OptCard key={k} start={!o.name}>
              <summary><span className="brew-opt-name">{o.name || 'New option'}</span>{sum.map((x) => <small key={x} className="brew-opt-tag">{x}</small>)}
                <span className="spacer" /><button type="button" className="linkish danger" aria-label="Remove this option" title="Remove this option" onClick={(e) => { e.preventDefault(); set(i, { ...g, options: g.options.filter((_, j) => j !== k) }) }}>✕</button></summary>
              <div className="brew-opt-body">
                <Field label="Name" wide><input value={o.name} placeholder="e.g. Fire" onChange={(e) => setOpt(k, { ...o, name: e.target.value })} /></Field>
                <TextBox label="What it says" value={o.description} rows={2} onChange={(description) => setOpt(k, { ...o, description })} />
                <details className="brew-more" open={!!o.short}><summary>Shorter text for the sheet</summary>
                  <TextBox label="Short text" value={o.short ?? ''} rows={2} onChange={(short) => setOpt(k, { ...o, short })} /></details>
                <div className="brew-opt-part"><h6>Who can pick it</h6>
                  <Prereqs reg={reg} value={o.requires ?? readPrerequisite(o.pre?.text, o.pre?.check, reg).map(modernNeed)} onChange={(r) => {
                    const ways = r.filter((n) => Object.keys(n).length), id = slug(o.name) || 'option'
                    setOpt(k, { ...o, requires: r, pre: ways.length ? { text: requiresText(ways, reg) || undefined, check: requiresCheck(ways, id) } : undefined })
                  }} /></div>
                <div className="brew-opt-part"><h6>Modifiers it gives</h6>
                  <ModTable mods={o.mods} onChange={(mods) => setOpt(k, { ...o, mods })} reg={reg} /></div>
                <div className="brew-opt-part"><h6>Actions it gives</h6>
                  <Actions list={o.actions ?? []} onChange={(actions) => setOpt(k, { ...o, actions })} reg={reg} /></div>
                {(depth < 1 || o.groups.length > 0) && <div className="brew-opt-part"><h6>Then the player also picks</h6>
                  <Options groups={o.groups} onChange={(gs) => setOpt(k, { ...o, groups: gs })} reg={reg} depth={depth + 1} byClass={byClass} /></div>}
              </div>
            </OptCard>
          })}
          <button type="button" onClick={() => set(i, { ...g, options: [...g.options, emptyOption()] })}>+ Add an option</button>
        </section>
      </article>
    })}
    <button type="button" onClick={() => onChange([...groups, emptyGroup()])}>{depth ? '+ A choice inside this option' : '+ Add a choice'}</button>
  </div>
}

type Kind = 'text' | 'dice' | 'num' | 'bool' | Opt[] | { list: Opt[] }
/** the fields of each row that is one object: [key, label, kind] */
/** the field of a modifier's own that goes in the Subtype column, and the one in the Value column */
const COLUMNS: Partial<Record<ModType, { sub?: string; val?: string }>> = {
  dice: { sub: 'to', val: 'dice' }, spellBonus: { sub: 'to', val: 'add' }, extraAction: { sub: 'kind' }, unarmed: { sub: 'damageType', val: 'damage' }, regains: { val: 'dice' }, hitDice: { sub: 'only', val: 'dice' },
}
/** a field of a modifier in a column of the table */
function ColField({ m, k, reg, set, value }: { m: Mod; k: string; reg: Registry; set: (m: Mod) => void; value?: boolean }) {
  const f = fieldsOf(m.type, reg).find(([x]) => x === k)
  if (!f) return null
  const [, label, kind] = f, o = m.obj ?? {}, v = String(o[k] ?? ''), put = (x: unknown) => set({ ...m, obj: { ...o, [k]: x === '' ? undefined : x } })
  if (m.type === 'spellBonus' && k === 'add' && o.to === 'time') return <select aria-label="Casting time" value={String(o.set ?? '')} onChange={(e) => set({ ...m, obj: { ...o, set: e.target.value || undefined } })}>{CAST_TIMES.map(([x, n]) => <option key={x} value={x}>{n}</option>)}</select>
  if (Array.isArray(kind)) return kind.length > LONG ? <Choose label={label} value={v} items={kind.map(([id, name]) => ({ id, name, group: label }))} onChange={put} />
    : <select aria-label={label} value={v} onChange={(e) => put(e.target.value)}>{kind.map(([x, n]) => <option key={x} value={x}>{n}</option>)}</select>
  if (value && kind === 'text') return <ValueBox value={v} reg={reg} onChange={put} />
  return <input aria-label={label} type={kind === 'num' ? 'number' : 'text'} value={v} placeholder={kind === 'dice' ? '1d6' : undefined} onChange={(e) => put(kind === 'num' ? (e.target.value === '' ? '' : +e.target.value) : e.target.value)} />
}
const CAST_TIMES: Opt[] = [['', '—'], ['1 action', 'An Action'], ['1 bonus action', 'A Bonus Action'], ['1 reaction', 'A Reaction'], ['1 minute', '1 minute']]

function fieldsOf(t: ModType, reg: Registry): [string, string, Kind][] {
  const ab: Opt[] = reg.rules.abilities.map((a) => [a.id, a.name]), dmg: Opt[] = DAMAGE_TYPES.map((d) => [d, up(d)])
  const rolls = subs('roll', reg).flatMap(([g, o]) => o.map(([v, n]): Opt => [v, g === 'Any' ? n : `${g}: ${n}`]))
  switch (t) {
    case 'rider': return [['name', 'Called', 'text'], ['when', 'Decided', [['before', 'Before the roll'], ['hit', 'On a hit'], ['miss', 'On a miss']]], ['add', 'Adds', 'dice'], ['to', 'To', [['damage', 'Damage'], ['attack', 'The attack roll']]],
      ['oncePerTurn', 'Once per turn', 'bool'], ['weapons', 'Only with weapons that are', { list: [['finesse', 'Finesse'], ['ranged', 'Ranged'], ['light', 'Light'], ['heavy', 'Heavy'], ['thrown', 'Thrown'], ['versatile', 'Versatile'], ['reach', 'Reach'], ['two-handed', 'Two-Handed']] }],
      ['ability', 'Uses the modifier of', [['', '—'], ...ab]], ['resource', 'Spends a use of', 'text'], ['note', 'Note', 'text']]
    case 'lessDamage': return [['name', 'Called', 'text'], ['from', 'From', [['', 'Anything'], ['attack', 'An attack'], ['save', 'A save']]], ['save', 'Only these saves', { list: ab }], ['types', 'Only these damage types', { list: dmg }],
      ['evasion', 'Evasion: none on a success, half on a failure', 'bool'], ['halve', 'Halves it', 'bool'], ['reduce', 'Reduces it by', 'dice'], ['reaction', 'Takes your Reaction', 'bool'], ['resource', 'Spends a use of', 'text'], ['note', 'Note', 'text']]
    case 'rollHelp': return [['name', 'Called', 'text'], ['on', 'On', { list: rolls }], ['failed', 'Only once the roll has failed', 'bool'], ['add', 'Adds', 'dice'], ['reroll', 'Rerolls the d20', 'bool'],
      ['d20', 'Turns the d20 into', 'num'], ['only', 'Only a d20 that came up as', 'num'], ['ability', 'A skill check with this ability instead', [['', '—'], ...ab]], ['resource', 'Spends a use of', 'text'], ['keepIfFailed', "The use isn't spent if it still fails", 'bool'], ['power', "Spends this power of the item's", 'text']]
    case 'hitDice': return [['dice', 'Dice', 'dice'], ['type', 'Type', [['', "The attack's own"], ...dmg]], ['only', 'With', [['', 'Weapons and Unarmed Strikes'], ['weapon', 'Weapons'], ['melee', 'Melee weapons'], ['unarmed', 'Unarmed Strikes']]]]
    case 'dice': return [['to', 'To the damage of', [['damage', 'Every attack'], ['damage.weapon', 'Every weapon'], ['damage.melee', 'Melee attacks'], ['damage.ranged', 'Ranged attacks'], ['damage.unarmed', 'Unarmed Strikes'], ['damage.natural', 'Natural weapons'], ...weaponKinds(reg, 'damage')]],
      ['dice', 'Dice', 'dice'], ['type', 'Of the type', [['', "The attack's own"], ...dmg]]]
    case 'spellBonus': return [['to', 'Changes', [['damage', 'Damage'], ['attack', 'Spell attack rolls'], ['dc', 'Spell save DC'], ['range', 'Range, in feet'], ['time', 'Casting time']]],
      ['how', 'It', [['', 'Adds'], ['multiply', 'Multiplies by'], ['setBase', 'Sets the base to'], ['set', 'Sets it to']]], ['add', 'Value', 'text'], ['type', 'Dice of the type', [['', "The spell's own"], ...dmg]],
      ['levels', 'Only spells of level', { list: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l): Opt => [String(l), l ? String(l) : 'Cantrips']) }],
      ['ability', 'Only those cast with', [['', 'Any ability'], ...ab]],
      ['class', 'Only spells of the class', [['', 'Any class'], ...Object.values(reg.classes).map((c): Opt => [c.id, c.name])]],
      ['spell', 'Only the spell', [['', 'Any spell'], ...Object.values(reg.spells).sort((a, b) => a.name.localeCompare(b.name)).map((x): Opt => [x.id, x.name])]]]
    case 'extraAction': return [['kind', 'An extra', [['action', 'Action'], ['bonus', 'Bonus Action'], ['reaction', 'Reaction']]], ['attacks', 'Attacks it allows (blank: as usual)', 'num'], ['note', 'What it can be used for (blank: anything)', 'text']]
    case 'eachTurn': return [['heal', 'Regains Hit Points', 'dice'], ['atZero', 'Only at 0 Hit Points', 'bool'], ['temp', 'Temporary Hit Points', 'dice']]
    case 'regains': return [['dice', 'Regains', 'dice'], ['every', 'Every so many seconds (6 is a round)', 'num']]
    case 'unarmed': return [['damage', 'Damage', 'dice'], ['damageType', 'Type', [['', '—'], ...dmg]]]
    default: return []
  }
}

function ObjFields({ m, set, reg }: { m: Mod; set: (m: Mod) => void; reg: Registry }) {
  const o = m.obj ?? {}, put = (k: string, v: unknown) => set({ ...m, obj: { ...o, [k]: v === '' || v === false ? undefined : v } })
  const shown = fieldsOf(m.type, reg).filter(([k]) => k !== COLUMNS[m.type]?.sub && k !== COLUMNS[m.type]?.val && (m.type !== 'spellBonus' || (o.to === 'time' ? !['how', 'type'].includes(k) : k !== 'type' || o.to === 'damage')))
  if (!shown.length) return null
  return <div className="brew-mod-more brew-obj">
    {shown.map(([k, label, kind]) => kind === 'bool'
      ? <label key={k} className="brew-check"><input type="checkbox" checked={!!o[k]} onChange={(e) => put(k, e.target.checked)} /> {label}</label>
      : typeof kind === 'object' && 'list' in kind ? <div key={k} className="brew-group"><small className="muted">{label}</small>
        <Chips label={label} value={(o[k] as string[] | undefined) ?? []} options={kind.list} onChange={(v) => put(k, v.length ? v : undefined)} /></div>
      : k === 'spell' && m.type === 'spellBonus' ? <Field key={k} label={label}><Choose label={label} value={String(o[k] ?? '')} none="Any spell" items={spellMenu(reg)} onChange={(v) => put(k, v)} /></Field>
      : Array.isArray(kind) && kind.length > LONG ? <Field key={k} label={label}><Choose label={label} value={String(o[k] ?? '')} items={kind.map(([id, name]) => ({ id, name, group: label }))} onChange={(v) => put(k, v)} /></Field>
      : Array.isArray(kind) ? <Field key={k} label={label}><select value={String(o[k] ?? '')} onChange={(e) => put(k, e.target.value)}>{kind.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>
      : <Field key={k} label={label}><input type={kind === 'num' ? 'number' : 'text'} value={o[k] === undefined ? '' : String(o[k])} onChange={(e) => put(k, kind === 'num' ? (e.target.value === '' ? undefined : +e.target.value) : e.target.value)} /></Field>)}
  </div>
}

const FREE: Opt[] = [['long', 'Long Rest'], ['short', 'Short or Long Rest'], ['dawn', 'Dawn'], ['never', 'Never']]
/** how a spell it gives is cast */
function GrantFields({ o, set, reg }: { o: Record<string, unknown>; set: (o: Record<string, unknown>) => void; reg: Registry }) {
  const free = o.free as { by: string; n?: number; per: string } | undefined, put = (k: string, v: unknown) => set({ ...o, [k]: v === '' || v === false ? undefined : v })
  const classes = Object.values(reg.classes).map((c): Opt => [c.id, c.name])
  return <div className="brew-obj">
    <Field label="Cast with"><select value={String(o.ability ?? '')} onChange={(e) => put('ability', e.target.value)}><option value="">The ability chosen for it, or the best</option>{reg.rules.abilities.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></Field>
    <Field label="Counts as a spell of"><select value={String(o.cls ?? '')} onChange={(e) => put('cls', e.target.value)}><option value="">No class</option>{classes.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>
    <Field label="Free casts"><select value={free?.by ?? ''} onChange={(e) => put('free', e.target.value ? { by: e.target.value, ...(e.target.value === 'number' ? { n: free?.n ?? 1 } : {}), per: free?.per ?? 'long' } : undefined)}>
      <option value="">None</option><option value="number">A number</option><option value="prof">Proficiency Bonus</option>{reg.rules.abilities.map((a) => <option key={a.id} value={a.id}>{a.name} modifier</option>)}</select></Field>
    {free?.by === 'number' && <Field label="How many"><input type="number" min={1} max={20} value={free.n ?? 1} onChange={(e) => put('free', { ...free, n: Math.max(1, +e.target.value || 1) })} /></Field>}
    {free && <Field label="Back on"><select value={free.per} onChange={(e) => put('free', { ...free, per: e.target.value })}>{FREE.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Field>}
    <label className="brew-check"><input type="checkbox" checked={!!o.noSlot} onChange={(e) => put('noSlot', e.target.checked)} /> Never with a spell slot</label>
  </div>
}

function SpellChoice({ m, set, reg }: { m: Mod; set: (m: Mod) => void; reg: Registry }) {
  const spells = Object.values(reg.spells), ids = m.ids ?? []
  const schools = [...new Set(spells.map((x) => x.school ?? '').filter(Boolean))].sort().map((x): Opt => [x, up(x)])
  const lists = [...new Set(spells.flatMap((x) => x.classes ?? []))].sort().map((x): Opt => [x, reg.classes[x]?.name ?? up(x)])
  const levels = (m.levels ?? []).map(String)
  const fits = spells.filter((x) => (!m.levels?.length || m.levels.includes(x.level)) && (!m.schools?.length || m.schools.includes(x.school ?? '')) && (!m.from?.length || m.from.some((c) => x.classes?.includes(c))) && (!ids.length || ids.includes(x.id)))
  return <div className="brew-mod-more">
    <div className="brew-group"><small className="muted">Levels{levels.length ? '' : ' (any)'}</small>
      <Chips label="Levels" value={levels} options={[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((l): Opt => [String(l), l ? String(l) : 'Cantrip'])} onChange={(v) => set({ ...m, levels: v.map(Number).sort((a, b) => a - b) })} /></div>
    <div className="brew-group"><small className="muted">From the spell lists of{m.from?.length ? '' : ' (any)'}</small>
      <Chips label="Spell lists" value={m.from ?? []} options={lists} onChange={(v) => set({ ...m, from: v })} /></div>
    <div className="brew-group"><small className="muted">Schools{m.schools?.length ? '' : ' (any)'}</small>
      <Chips label="Schools" value={m.schools ?? []} options={schools} onChange={(v) => set({ ...m, schools: v })} /></div>
    <div className="brew-row"><small className="muted">Only these{ids.length ? '' : ' (none: any)'}:</small>
      <Chips label="Only these" value={ids} options={ids.map((id): Opt => [id, reg.spells[id]?.name ?? id])} onChange={(v) => set({ ...m, ids: v.length ? v : undefined })} />
      <AddMenu label="Add a spell…" title="Add a spell" items={spellMenu(reg, ids).filter((x) => spells.some((y) => y.id === x.id))} onPick={(id) => set({ ...m, ids: [...ids, id] })} /></div>
    <small className="muted">{fits.length} spell{fits.length === 1 ? '' : 's'} to choose from</small>
    <GrantFields o={m.obj ?? {}} set={(obj) => set({ ...m, obj })} reg={reg} />
    <Field label="Called"><input value={m.cname ?? ''} placeholder="Spell" onChange={(e) => set({ ...m, cname: e.target.value || undefined })} /></Field>
  </div>
}
