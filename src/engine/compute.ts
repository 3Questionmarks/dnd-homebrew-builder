import { isEffect } from './effectList'
import { passes } from './spellFilter'
import { withSwaps } from './sources'
import { castersOf, featureAbilities, type Caster } from './casters'
import { isBroken } from './body'
import { onQuest, withTraits } from './traits'
import { cursesOn } from './curses'
import { hasStudied } from './study'
import { baseEffect, effectDef } from './effects'
import { outOfHand, powersLeft, powersOn, chargesLeft, powersOf, weaponWith, type PowerOf } from './powers'
import { gearOf, KINDS, limitsOf, slotsFor, type Gear, type Limits } from './equipment'
import { exhMax, rowsFromLevels } from './exhaustion'
import { fitsIn, weaponIds, wieldedAs } from './items'
import { itemSpell, withItemSpells } from './itemSpells'
import { setCurrencies } from './coins'
import { resolveItem } from './items'
import { makeUnits, type Units } from './units'
import { evaluate, splitFormula, worded, type Vars } from './formula'
import { addsUp, explainFormula, onlyVar, type Names, type Part } from './explain'
import { classesOf, classFeatures, classProblems, givesSaves, levelOrder } from './classes'
import { hpForLevel, maxLevelOf, optionVar, settingsOf } from './settings'
import { restLength } from './timed'
import type {
  AttackDef, Character, ProfLevel, SkillDef, Choice, ChoiceOption, Effect, OptionDef, Feature, ItemDef, ItemTrait, InventoryEntry, Project, Registry,
  Unidentified,
  OwnSpell,
} from './types'
import { unfinishedItem } from './unfinished'
import { freeUses, LEVELS, slotName } from './spells'
import { saveBonus } from './extras'
import { splitTyped, withDieRules } from './dice'
import { modOf } from './statblock'
import { attacksIn, crOf, defensesOf, meldedOf, multiattack, senseOf, shapeOf, skillExtra, speedsOf, unshaped, type Shape } from './shape'
import type { HitSource } from './hits'
import { unidentifiedItem } from './unidentified'

export interface ResolvedChoice {
  key: string
  choice: Choice
  options: ChoiceOption[]
  selected: string[]
  source: string
  feature: string
}

export interface ResolvedFeature { key: string; feature: Feature; source: string; parent?: { book?: string; link?: string; levelled?: boolean } }
/** `key` is the feature or choice-option path that granted the effect, when there is one. */
export interface SourcedEffect { effect: Effect; source: string; key?: string; /** what a formula of it reads differently: `level` in a class's features is the level in that class */ at?: Record<string, number> }

/** One bonus to a stat. `group` is the kind of source, e.g. "Background (Acolyte)" or "Feats". */
export interface Contribution { source: string; amount: number; group: string; label: string }

export interface RollMods { /** what the d20 counts as, whatever it shows */ is?: { n: number; source: string }; /** the least the d20 counts as */ min?: { n: number; source: string }; /** a d20 at or below this is rolled again once */ reroll?: { n: number; source: string }; adv: string[]; dis: string[]; bonus: { expr: string; source: string }[]; autoFail: string[] }

export interface ComputedAttack {
  name: string
  /** its damage comes from magic: a spell, a magic weapon */
  magical?: boolean
  /** conditions a hit (or a failed save, with `save`) gives: glossary ids */
  conditions?: string[]
  save?: boolean
  /** its damage is one of these, picked when it's rolled; the first is `damage` */
  damageChoices?: { damage: string; damageType?: string }[]
  /** a saving throw the creature it hits makes: what failing it gives */
  after?: { dc: number; ability: string; conditions?: string[]; effect?: string }
  /** roll keys of its own, for Advantage and the like on it: attack.longsword, attack.martial, attack.finesse */
  keys?: string[]
  /** what its damage counts as, for Minimum roll and Re-roll: damage.weapon, damage.melee, damage.longsword */
  damageKeys?: string[]
  toHit: number | null
  ranged?: boolean
  damage: string
  altDamage?: string
  damageType?: string
  range?: string
  notes?: string
  source: string
  /** the inventory entry this attack comes from (weapons) */
  itemUid?: string
  /** it's a Critical Hit on this or higher, when that's lower than usual */
  crit?: number
  /** the ammunition its weapon fires */
  ammo?: string
  /** it makes its own when there's none in it */
  makesAmmo?: boolean
  /** its weapon is a side arm, so it has to be drawn first */
  sideArm?: boolean
  /** the same, but it's sheathed from a hand that's still its place */
  sheathed?: boolean
  /** attacks from features: the feature that grants it, the ability used, proficiency, and what was set by hand */
  feature?: ResolvedFeature
  ability?: string
  proficient?: boolean
  overridden?: string[]
  /** weapon properties (finesse, light…), for riders that need them */
  properties?: string[]
  /** what gives this attack Disadvantage, or Advantage, and no other */
  dis?: string[]
  adv?: string[]
  /** what more its weapon can do on a hit */
  hits?: HitSource[]
  /** what the attack bonus, the damage and the two-handed damage are made of */
  hitParts: Part[]
  damageParts: Part[]
  altDamageParts?: Part[]
}

export interface Computed {
  vars: Vars
  stat: (name: string) => number
  features: ResolvedFeature[]
  choices: ResolvedChoice[]
  effects: SourcedEffect[]
  proficiencies: Set<string>
  expertise: Set<string>
  half: Set<string>
  /** Where a proficiency comes from (feature names, "Added on the sheet"). */
  profSources: (key: string) => string[]
  /** Active conditions: manual (added by hand) and/or brought by others or 0 HP (from). */
  conditions: { id: string; manual: boolean; from: string[] }[]
  /** Active effect ids, manual and automatic. */
  activeEffects: string[]
  /** sources that stop an effect ending on its `endsOn` events */
  keptBy: (effectId: string) => string[]
  /** Resistances, immunities, vulnerabilities, condition immunities (key like resist.fire) with sources; suppressed = switched off on the sheet. */
  defenses: { key: string; sources: string[]; manual: boolean; suppressed: boolean }[]
  profLevel: (key: string) => ProfLevel
  /** Rules skills plus custom ones, with the abilities each may use and the one in use. */
  skills: { id: string; name: string; abilities: string[]; ability: string; custom: boolean; uses?: string; see?: string[] }[]
  attacks: ComputedAttack[]
  /** the form the character is in, whose numbers these are */
  shape?: Shape
  resources: { name: string; max: number; reset?: string; source: string; feature?: ResolvedFeature; baseMax?: number; /** spell slots of this level */ slot?: number; /** slots from Pact Magic, which have their own colour */ pact?: boolean; /** free uses of the added spell with this id */ spell?: string }[]
  /** the classes the character has spells from, each with its ability. None when only features with different ones give any */
  casters: Caster[]
  /** the ability of spells that have none of their own, '' without one */
  spellAbility: string
  /** spells its features give, as if added (Effect.spells) */
  granted: OwnSpell[]
  /** what stops spells from being cast (Raging) */
  noSpells: string[]
  /** features used as actions, bonus actions, reactions or otherwise (feature.action), with their limited uses */
  /** this turn's action economy: the normal three plus extras from effects */
  /** extras you can add to an attack (see Effect.rider) */
  riders: (NonNullable<Effect['rider']> & { source: string })[]
  /** what can change one of your D20 Tests (see Effect.rollHelp) */
  rollHelp: (NonNullable<Effect['rollHelp']> & { name: string; source: string })[]
  /** Hit Point Dice heal as much as they can */
  maxHitDice: boolean
  doubleHitDice: boolean
  /** the least a Death Saving Throw comes up as */
  deathSaveMin: number
  deathSaveAgain: boolean
  /** what can lower damage you take (see Effect.lessDamage) */
  lessDamage: (NonNullable<Effect['lessDamage']> & { name: string; source: string })[]
  economy: { id: string; kind: 'action' | 'bonus' | 'reaction'; source?: string; note?: string; attacks?: number }[]
  /** what stops you taking actions / Bonus Actions / Reactions (Incapacitated) */
  economyBlocked: Partial<Record<'action' | 'bonus' | 'reaction', string[]>>
  /** attacks per Attack action (Extra Attack) */
  attacksPerAction: number
  actions: { feature: ResolvedFeature; type: NonNullable<Feature['action']>; resource?: Computed['resources'][number] }[]
  notes: { text: string; source: string }[]
  /** Advantage and Disadvantage on saves against some things (Effect.saveWhen), each once with all it comes from */
  saveWhen: { kind: 'advantage' | 'disadvantage'; text: string; from: string[] }[]
  /** What applies to a D20 Test with these keys (see Effect.advantage): Advantage/Disadvantage sources, extra dice, auto-fail */
  rollMods: (keys: string[]) => RollMods
  /** A damage roll with the Minimum roll and Re-roll that go on it: `keys` are what it's the damage of (damage, damage.weapon, damage.spell.0…), its type in each part, or `main` */
  damageDice: (expr: string, keys: string[], main?: string) => string
  /** Rules option: Advantage and Disadvantage sources are counted against each other instead of cancelling outright. */
  advStacking: boolean
  warnings: string[]
  errors: string[]
  interp: (text: string) => string
  /** Whether a `requires` formula passes for this character. */
  requiresOk: (f?: string | number) => boolean
  /** Evaluate any formula against this character. */
  evalF: (f: string | number) => number
  /** What a formula comes to, as named amounts that add up to it. */
  explainF: (f: string | number) => Part[]
  /** What a stat is made of, as named amounts that add up to it. */
  explain: (stat: string) => Part[]
  /** The same, with formulas and texts read as the feature with this key reads them: `level` in a class's features is the level in that class. */
  at: (key?: string) => Computed
  /** Feet (or points) a percentage `scale` effect changed each stat by, after rounding. */
  scaled: Record<string, number>
  /** Changes made after the additions (set values, % scaling, caps), with their sources, for breakdowns. */
  adjusted: Record<string, { source: string; delta: number }[]>
  /** Display colour for each ability id (Settings override, else rules.yaml, else grey). */
  colors: Record<string, string>
  speedColors: Record<string, string>
  /** where the Armor Class comes from, and its colour */
  acKind: 'natural' | 'armor' | 'other'
  acColor: string
  /** Display helpers for the character's measurement system. */
  units: Units
  /** Every active `add` to a stat, with where it came from, e.g. hp from Dwarven Toughness. */
  contributions: (stat: string) => Contribution[]
  /** A stat before the sheet's own other modifiers / set value. */
  baseStat: (stat: string) => number
  equippedArmor?: ItemDef
  equippedShield?: ItemDef
  /** Where everything equipped is, and how many each slot takes; null with the equipment slots rule off. */
  gear: (Gear & { limits: Limits; /** drawing and stowing take nothing (rule `freeDrawing`) */ freeDrawing: boolean }) | null
  /** what the character's items can be used for, or are on for */
  powers: PowerOf[]
  /** Whether items that require attunement need it here: the attunement rule. */
  attunement: boolean
  /** Equipped items (by uid) that do nothing because another with the same name does. */
  sameNamed: Set<string>
  /** What lets Somatic components be done with full hands (War Caster). */
  somaticHandsFull: string[]
}

/** The sheet's own other modifiers and set value for a stat (not used for ability scores, which have their own). */
/** An item's name before the player renamed it. */
export const sameName = (reg: Registry, e: Character['inventory'][number]) => itemOf(reg, e.edits?.name ? { ...e, edits: { ...e.edits, name: undefined } } : e)?.name ?? e.uid
/** How much an item's effects do, to tell two of the same name apart: by the highest bonus, then by how much there is. */
const potency = ({ entry, works }: { entry: { attuned?: boolean }; works: Effect[] }) => {
  const plus = works.flatMap((e) => Object.values(e.add ?? {}).map((v) => Number(v) || 0))
  return Math.max(0, ...plus) * 1000 + works.length + plus.length + (entry.attuned ? .5 : 0)
}
/** What a dice expression comes to on average, to tell which is bigger. */
const avgOf = (s: string) => [...s.matchAll(/(\d*)d(\d+)|(\d+)/g)].reduce((n, m) => n + (m[2] ? (+(m[1] || 1) * (+m[2] + 1)) / 2 : +m[3]), 0)
const notSpeed = (x?: Record<string, string | number>) => x && Object.fromEntries(Object.entries(x).filter(([k]) => !isSpeedStat(k)))
export const requiresAttunement = (it?: ItemDef) => !!it?.attunement && /requires attunement/i.test(it.attunement)
/** What needs it, and what might: nobody knows with an unidentified item. */
export const canAttune = (it?: ItemDef) => !!it?.unidentified || requiresAttunement(it)

/** Speeds take the sheet's own modifiers (and a set base) before multipliers like Haste and Dash, so those scale them too. */
export const isSpeedStat = (name: string) => name === 'speed' || (name.startsWith('speed.') && SPEED_KINDS.includes(name.slice(6)))
export const othersSum = (char: { statAdjust?: Character['statAdjust'] }, name: string) => (char.statAdjust?.others?.[name] ?? []).reduce((n, m) => n + (m.amount || 0), 0)
/** Carrying limits: rules formulas you can change per character (other modifiers, set value). */
export const CARRY_STATS = ['carryingCapacity', 'dragLimit', 'encumberedAt', 'heavilyEncumberedAt', 'gradedLightAt', 'gradedMidAt', 'gradedHeavyAt']

export function applyAdjust(char: { statAdjust?: Character['statAdjust'] }, name: string, v: number) {
  const adj = char.statAdjust
  if (!adj) return v
  const o = adj.override?.[name]
  if (o != null) return o
  return isSpeedStat(name) ? v : v + othersSum(char, name)
}

/** Movement types besides walking; each is a stat `speed.<kind>` (0 = none). Effects add or set them, e.g. set: { speed.fly: "speed" }. */
export const SPEED_KINDS = ['climb', 'swim', 'fly', 'burrow']
/** The sizes a species can be: "Medium or Small" is two. */
export const sizesOf = (sp?: { size?: string }) => (sp?.size ?? '').split(/\s+or\s+|,\s*/).map((x) => x.trim()).filter((x) => /^(tiny|small|medium|large|huge|gargantuan)$/i.test(x))
/** For a species of more than one size, the trait that asks which. */
export function sizeFeature(sp?: { size?: string; features: Feature[] }): Feature | undefined {
  const sizes = sizesOf(sp)
  if (sizes.length < 2 || sp!.features.some((f) => (f.id ?? slug(f.name)) === 'size')) return undefined
  return { id: 'size', name: 'Size', description: `${sizes.join(' or ')}, your choice.`, choices: [{ id: 'size', name: 'Size', options: sizes.map((n) => ({ id: slug(n), name: n })) }] }
}
/** The character's size: the one picked, where its species has a choice, else its species' (Medium without one). */
export function sizeOf(char: { speciesId?: string; choices: Record<string, string[]> }, reg: { species: Record<string, { size?: string }> }): string {
  const sp = char.speciesId ? reg.species[char.speciesId] : undefined, sizes = sizesOf(sp)
  const picked = char.choices[`species:${char.speciesId}/size/size`]?.[0]
  return sizes.find((x) => x.toLowerCase() === picked) ?? sizes[0] ?? sp?.size ?? 'Medium'
}
export const DAMAGE_TYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning', 'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder']
export const DEFENSE_KINDS: [string, string][] = [['resist', 'Resistances'], ['immune', 'Immunities'], ['vulnerable', 'Vulnerabilities'], ['conditionImmune', 'Condition immunities']]
/** Special senses; each is a stat `sense.<kind>` in feet (0 = none). */
export const SENSE_KINDS = ['darkvision', 'blindsight', 'tremorsense', 'truesight']
export const SENSE_NAMES: Record<string, string> = { darkvision: 'Darkvision', blindsight: 'Blindsight', tremorsense: 'Tremorsense', truesight: 'Truesight' }
export const ARMOR_COLORS: Record<string, string> = { natural: '#7fc98f', armor: '#9fb3c8', other: '#e3b341' }
export const ARMOR_KINDS: [string, string][] = [['natural', 'Natural (no armour)'], ['armor', 'Wearing armour'], ['other', 'Set by hand']]
export const SPEED_COLORS: Record<string, string> = { walk: '#d8dbe0', climb: '#e0a84a', swim: '#4a90e2', fly: '#9ad8f0', burrow: '#b0805a' }
export const SPEED_NAMES: Record<string, string> = { walk: 'Walk', climb: 'Climb', swim: 'Swim', fly: 'Fly', burrow: 'Burrow' }

/** What entries weigh in lb. Anything inside a weightless container (at any depth) doesn't count. */
export function weightOf(reg: Registry, entries: InventoryEntry[]): number {
  const byUid = new Map(entries.map((e) => [e.uid, e]))
  const hidden = (e: InventoryEntry): boolean => {
    const seen = new Set<string>()
    for (let c = e.in ? byUid.get(e.in) : undefined; c && !seen.has(c.uid); c = c.in ? byUid.get(c.in) : undefined) {
      seen.add(c.uid)
      if (itemOf(reg, c)?.weightless) return true
    }
    return false
  }
  return entries.reduce((w, e) => { if (hidden(e)) return w; const it = itemOf(reg, e); return w + ((it?.weight ?? 0) / (it?.bundle || 1)) * e.qty }, 0)
}

/** A magic item whose magic isn't working for now: what it's made of is all that's left. */
const asleepItem = (it: ItemDef): ItemDef => ({ ...it, name: `${it.name} (dormant)`, effects: undefined, powers: undefined, spells: undefined, uses: undefined, bonus: undefined, extraDamage: undefined, onHit: undefined })
export function itemOf(reg: Registry, e: { itemId?: string; custom?: ItemDef; variant?: string; baseId?: string; edits?: Partial<ItemDef>; project?: Project; unid?: Unidentified; traits?: ItemTrait[]; running?: string[]; dormant?: number }): ItemDef | undefined {
  if (e.dormant !== undefined) { const it = itemOf(reg, { ...e, dormant: undefined }); return it && asleepItem(it) }
  const own = plainItem(reg, e), form = e.running?.length ? powersOf(own).find((p) => p.body && e.running!.includes(p.id)) : undefined
  return own && form ? { ...own, body: form.body } : own
}
function plainItem(reg: Registry, e: Parameters<typeof itemOf>[1]): ItemDef | undefined {
  const it = e.project ? unfinishedItem(e.project, (x) => itemOf(reg, x)) : e.unid ? unidentifiedItem(e.unid, (id) => resolveItem(reg, id)) : e.custom ?? (e.itemId ? resolveItem(reg, e.itemId, { variant: e.variant, baseId: e.baseId }) : undefined)
  if (it && e.traits?.length && !e.project && !e.unid) return withTraits(reg, e.edits ? itemOf(reg, { ...e, traits: undefined })! : it, e.traits)
  if (!it || !e.edits) return it
  const ed = Object.fromEntries(Object.entries(e.edits).filter(([, v]) => v !== undefined && v !== ''))
  return { ...it, ...ed }
}

export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
const optId = (o: ChoiceOption) => o.id ?? slug(o.name)

export function optionsFor(choice: Choice, reg: Registry): ChoiceOption[] {
  // what a list names comes with what homebrew replaces it with, or offers alongside it
  const coll = choice.from === 'feats' ? reg.feats : choice.from === 'options' ? reg.options : choice.from === 'spells' ? reg.spells : choice.from === 'tools' ? reg.items : undefined
  const f = choice.filter && coll ? withSwaps(coll, choice.filter) : choice.filter
  const keep = (id: string) => !f || f.includes(id)
  if (choice.options) return choice.options.map((o) => ({ ...o, id: optId(o) }))
  switch (choice.from) {
    case 'skills':
      return reg.rules.skills.filter((s) => keep(s.id)).map((s) => ({
        id: s.id, name: s.name,
        description: `${choice.grant === 'expertise' ? 'Expertise (double proficiency bonus) in' : 'Proficiency in'} ${s.name} (${reg.rules.abilities.find((a) => a.id === s.ability)?.abbr ?? s.ability}).`,
        effects: [choice.grant === 'expertise' ? { expertise: [`skill.${s.id}`] } : { proficiency: [`skill.${s.id}`] }],
      }))
    case 'abilities':
      if (choice.spellAbility) return reg.rules.abilities.filter((a) => keep(a.id)).map((a) => ({ id: a.id, name: a.name, effects: [{ spellAbility: a.id }] }))
      return reg.rules.abilities.filter((a) => keep(a.id)).map((a) => ({
        id: a.id, name: `${a.name} ${(choice.shownAmount ?? choice.amount ?? 1) < 0 ? '−' : '+'}${Math.abs(choice.shownAmount ?? choice.amount ?? 1)}`,
        description: `${(choice.shownAmount ?? choice.amount ?? 1) < 0 ? 'Decrease' : 'Increase'} your ${a.name} score by ${Math.abs(choice.shownAmount ?? choice.amount ?? 1)}.`,
        effects: [{ add: { [`score.${a.id}`]: choice.amount ?? 1 } }],
      }))
    case 'languages':
      return (reg.rules.languages ?? [])
        .map((l) => ({ ...l, id: l.id ?? slug(l.name) }))
        .filter((l) => keep(l.id) && (!choice.category || [choice.category].flat().includes(l.category ?? '')))
        .map((l) => ({
          id: l.id, name: l.name,
          description: l.description ?? [l.category && `${l.category[0].toUpperCase()}${l.category.slice(1)} language`, l.origin && `spoken by ${l.origin}`].filter(Boolean).join(', ') + '.',
          effects: [{ proficiency: [`language.${l.id}`] }],
        }))
    case 'tools':
      // every tool, or one kind ("gaming", "musical", "artisan"); a family's versions are separate tools
      return Object.values(reg.items)
        .filter((it) => it.type === 'tool' && (!choice.category || [choice.category].flat().includes(it.toolKind ?? '')))
        .flatMap((it) => it.variants?.length ? it.variants.map((v) => ({ id: v.id, name: v.name ?? v.label, utilize: it.utilize, ability: it.ability, switchedOff: it.switchedOff })) : [{ id: it.id, name: it.name, utilize: it.utilize, ability: it.ability, switchedOff: it.switchedOff }])
        .filter((t) => keep(t.id))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((t) => ({
          id: t.id, name: t.name, switchedOff: t.switchedOff,
          description: `Proficiency with ${t.name}${t.ability ? ` (${reg.rules.abilities.find((a) => a.id === t.ability)?.name ?? t.ability} checks)` : ''}.${t.utilize ? ` Utilize: ${t.utilize}.` : ''}`,
          effects: [{ proficiency: [`tool.${t.id}`] }],
        }))
    case 'spells': {
      const lv = choice.level === undefined ? undefined : [choice.level].flat(), sc = choice.school === undefined ? undefined : [choice.school].flat().map((x) => x.toLowerCase())
      return Object.values(reg.spells)
        .filter((s) => keep(s.id) && (!lv || lv.includes(s.level)) && (!sc || sc.includes((s.school ?? '').toLowerCase())) && (!choice.lists?.length || choice.lists.some((c) => s.classes?.includes(c))) && (!choice.facets || passes({ def: s }, choice.facets)))
        .sort((a, b) => a.level - b.level || a.name.localeCompare(b.name))
        // its first sentence: the whole text is on the Spells tab once it's chosen
        .map((s) => ({ id: s.id, name: s.name, description: `${s.level ? `Level ${s.level}` : 'Cantrip'}${s.school ? `, ${s.school[0].toUpperCase()}${s.school.slice(1)}` : ''}. ${(s.description ?? '').split('\n')[0].match(/^.*?[.!?](?=\s|$)/)?.[0] ?? ''}`.trim(), switchedOff: s.switchedOff, ...(choice.maxLevel !== undefined ? { requires: `(${choice.maxLevel}) >= ${s.level}` } : {}), effects: [{ spells: [{ ...choice.spell, spell: s.id }] }] }))
    }
    case 'options':
      return optionsIn(choice, reg).filter((o) => keep(o.id)).map((o) => ({ id: o.id, name: o.name, description: o.description, option: o.id, switchedOff: o.switchedOff }))
    case 'feats':
      return Object.values(reg.feats)
        .filter((ft) => keep(ft.id) && (!choice.category || [choice.category].flat().includes(ft.category ?? '')))
        .map((ft) => ({ id: ft.id, name: ft.name, description: ft.description, feat: ft.id }))
    default:
      return []
  }
}

/** What a choice from a list can offer, before who's choosing is known: the list's options, with what homebrew puts in place of them or alongside them, less what the choice leaves out */
export function optionsIn(choice: Pick<Choice, 'list' | 'exclude' | 'tags'>, reg: Registry): OptionDef[] {
  const list = slug(choice.list ?? ''), all = Object.values(reg.options), inList = all.filter((o) => o.list === list).map((o) => o.id)
  const ids = new Set(withSwaps(reg.options, inList))
  return all.filter((o) => ids.has(o.id) && !choice.exclude?.includes(o.id) && (!choice.tags?.length || choice.tags.some((t) => o.tags?.includes(t))))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Who can take an option: anyone, unless it says; `who` is what's choosing, as "class:fighter" and the like */
export const mayTake = (o: OptionDef | undefined, who: string[]) => !o?.for?.length || who.includes('*') || o.for.some((w) => who.includes(w))

/** The key a feature's choices are stored under, e.g. "class:fighter/fighting_style". */
export const featureKey = (prefix: string, f: Feature) => `${prefix}/${f.id ?? slug(f.name)}`

export function compute(char0: Character, reg: Registry): Computed {
  // in another form its numbers count, without what the player changed about their own
  const shape = shapeOf(char0, reg), ownComp = shape && compute(unshaped(char0, reg), reg), char: Character = shape && !shape.rule.pool ? { ...char0, statAdjust: undefined, abilityAdjust: undefined, profOverride: shape.rule.profs ? char0.profOverride : undefined, customProfs: shape.rule.profs ? char0.customProfs : undefined, attackOverrides: undefined, defenses: undefined } : char0
  const meldedSet = meldedOf(char0, reg), working0 = meldedSet ? char.inventory.filter((e) => !meldedSet.has(e.uid)) : char.inventory
  const settings = settingsOf(char, reg)
  // the coin table follows this character's rules (values) and settings (names, colours)
  setCurrencies(settings.currencyDefs, settings.currencyLook)
  // `requires` is checked while walking, before stats exist, so it only sees options and level
  const requiresOk = (f?: string | number, at?: Record<string, number>) =>
    f === undefined || !!evaluate(f, (n) => at?.[n] ?? (n === 'level' || n === 'level.total' ? char.level : optionVar(n, settings, reg)))
  const taken = classesOf(char).flatMap((t) => (reg.classes[t.id] ? [{ ...t, cls: reg.classes[t.id] }] : []))
  const levelIn = (id?: string) => taken.find((t) => t.id === id)?.level ?? 0
  /** What `level` means to a feature or choice: the level in its class, or nothing special (a feat taken with one is the character's) */
  const classAt = (key?: string): Record<string, number> | undefined => {
    const [, kind, id] = key?.match(/^(class|subclass):([^/]+)/) ?? []
    if (!kind || key!.includes('/feat/')) return undefined
    const level = levelIn(kind === 'class' ? id : reg.subclasses[id]?.class)
    return level ? { level } : undefined
  }
  /** features' scaling values, by the feature's key: each one's, and what's inside it, read only its own */
  const scalesAt = new Map<string, Record<string, number>>()
  const atOf = (key?: string): Record<string, number> | undefined => {
    const own = classAt(key)
    if (!key || !scalesAt.size) return own
    let out = own
    for (const [k, v] of scalesAt) if (key === k || key.startsWith(`${k}/`)) out = { ...out, ...v }
    return out
  }
  const scaleValues = (f: Feature, key: string) => {
    if (!f.scales?.length) return
    const vals: Record<string, number> = {}
    for (const s of f.scales) {
      const lv = s.by === 'character' ? char.level : classAt(key)?.level ?? char.level
      const at = Object.keys(s.values).map(Number).filter((l) => l <= lv).sort((a, b) => b - a)[0]
      vals[`scale.${s.id ?? slug(s.name)}`] = at === undefined ? 0 : Number(s.values[at]) || 0
    }
    scalesAt.set(key, vals)
  }
  const features: ResolvedFeature[] = []
  const featureByKey = new Map<string, ResolvedFeature>()
  const choices: ResolvedChoice[] = []
  const effects: SourcedEffect[] = []
  const errors: string[] = []
  const warnings: string[] = []

  // ---------- 1. walk every feature source, resolving chosen options ----------
  // Non-repeatable feats taken in one place are hidden from every other feat choice.
  // The walk runs twice: the first pass only finds which feats were picked where.
  let featsTaken = new Map<string, Set<string>>()
  const collected = new Map<string, Set<string>>()
  const takenElsewhere = (featId: string, key: string) => {
    const at = featsTaken.get(featId)
    return !!at && [...at].some((k) => k !== key)
  }
  // where an effect comes from, as specific as we can say: "Fighter level 1: Proficiencies", "Dwarf: Dwarven Resilience", "Tough (feat)"
  const where = (source: string, f: Feature) => {
    if (source.startsWith('Feat: ')) { const n = source.slice(6); return f.name === n ? `${n} (feat)` : `${n} (feat): ${f.name}` }
    if (source.startsWith('Option: ')) { const n = source.slice(8); return f.name === n ? n : `${n}: ${f.name}` }
    if (source === 'Core rules' || source === 'Custom') return f.name
    return f.level ? `${source} level ${f.level}: ${f.name}` : `${source}: ${f.name}`
  }
  // who is choosing, for options that say who can take them: what a key is under ("class:fighter/…"), or the feat or option it's in
  const whoOf = new Map<string, string[]>()
  // where each feat or option is taken: kept from the first walk, so every copy knows the others
  const copies = new Map<string, Set<string>>(), copyAt = (k: string, at: string) => { if (!copies.has(k)) copies.set(k, new Set()); copies.get(k)!.add(at) }
  const whoAt = (key: string): string[] => {
    const inner = [...whoOf.keys()].filter((p) => key.startsWith(`${p}/`)).sort((a, b) => b.length - a.length)[0]
    if (inner) return whoOf.get(inner)!
    const head = key.split('/')[0]
    if (head === 'custom') return ['*']
    const [kind, id] = head.split(':')
    return kind === 'subclass' ? [head, `class:${reg.subclasses[id]?.class}`] : [head]
  }
  // proficiencies found by the first walk, and where: "or another if you have it" asks for another in place of one had from elsewhere
  let profsBefore: { key?: string; prof: string[] }[] = []
  const hadElsewhere = (id: string, key: string) => profsBefore.some((b) => b.prof.includes(id) && !(b.key === key || b.key?.startsWith(`${key}/`)))
  const PROF_PREFIX: Record<string, string> = { skills: 'skill.', tools: 'tool.', languages: 'language.' }
  const walkChoices = (list: Choice[] | undefined, prefix: string, source: string, featureName: string, depth: number, origin = featureName) => {
    if (!list || depth > 8) return
    for (const asWritten of list) {
      const key = `${prefix}/${asWritten.id}`
      const pre = asWritten.ifHave === 'another' && asWritten.filter?.length ? PROF_PREFIX[asWritten.from ?? ''] : undefined
      const had = pre ? asWritten.filter!.filter((id) => hadElsewhere(pre + id, key)) : []
      // one of them had already: choose as many, from any not had elsewhere, the others given unless chosen otherwise
      const written: Choice = had.length ? { ...asWritten, filter: undefined, choose: asWritten.filter!.length } : pre ? { ...asWritten, choose: asWritten.filter!.length } : asWritten
      const given = had.length ? asWritten.filter!.filter((id) => !had.includes(id)) : []
      // picks unlocked by level: as many as the levels reached
      const choice0 = written.levels?.length ? { ...written, choose: written.levels.filter((l) => l <= ((written.levelsBy ?? (/^(class|subclass):/.test(key) ? 'class' : 'character')) === 'class' ? atOf(key)?.level ?? char.level : char.level)).length } : written
      const who = choice0.as ? [choice0.as].flat() : whoAt(key)
      // in a feat (or option) taken more than once that wants different choices each time: not what another copy chose here
      const copy = [...whoOf.keys()].filter((p) => key.startsWith(`${p}/`)).sort((a, b) => b.length - a.length)[0], copyOf = copy && whoOf.get(copy)![0]
      const copyDef = copyOf ? (copyOf.startsWith('feat:') ? reg.feats[copyOf.slice(5)] : reg.options[copyOf.slice(7)]) : undefined
      const otherCopies = copy && copyDef?.differentChoices ? [...(copies.get(copyOf!) ?? [])].filter((p) => p !== copy).flatMap((p) => char.choices[p + key.slice(copy.length)] ?? []) : []
      const all = optionsFor(choice0, reg).filter((o) => requiresOk(o.requires, atOf(key))
        && !(o.feat && !reg.feats[o.feat]?.repeatable && takenElsewhere(o.feat, key))
        && !(o.option && (!mayTake(reg.options[o.option], who) || (!reg.options[o.option]?.repeatable && takenElsewhere(`option:${o.option}`, key))))
        && !(otherCopies.includes(o.id!) && !char.choices[key]?.includes(o.id!))
        && !(pre && hadElsewhere(pre + o.id, key)))
      // `choose: 0`: as many as they like, none of them given
      const choice = written.choose === 0 && !written.levels?.length ? { ...choice0, choose: Math.max(1, all.length), unlimited: true } : choice0
      let options = all
      // what's switched off isn't offered, unless it's chosen already or there was never a choice
      if (all.length > (choice.choose ?? 1)) options = all.filter((o) => !(o.switchedOff || (o.feat && reg.feats[o.feat]?.switchedOff)) || char.choices[key]?.includes(o.id!))
      let selected = (char.choices[key] ?? given).slice(0, written.levels?.length ? choice.choose : undefined)
      // nothing to decide when there are no more options than picks: grant them all
      if (options.length > 0 && options.length <= (choice.choose ?? 1) && !choice.allowDuplicates && !('unlimited' in choice)) {
        selected = options.map((o) => o.id!)
      }
      choices.push({ key, choice, options, selected, source, feature: featureName })
      selected.forEach((id, i) => {
        const opt = options.find((o) => o.id === id)
        if (!opt) return
        const optPrefix = `${key}/${i}`
        for (const e of opt.effects ?? []) effects.push({ effect: e, source: `${origin}: ${opt.name}`, key: optPrefix, at: atOf(optPrefix) })
        if (opt.feat) {
          if (!collected.has(opt.feat)) collected.set(opt.feat, new Set())
          collected.get(opt.feat)!.add(key)
          const ft = reg.feats[opt.feat]
          if (ft) { whoOf.set(`${optPrefix}/feat`, [`feat:${ft.id}`]); copyAt(`feat:${ft.id}`, `${optPrefix}/feat`); for (const fe of ft.features) walkFeature(fe, `${optPrefix}/feat`, `Feat: ${ft.name}`, depth + 1, Infinity, { book: ft.book, link: ft.link }) }
          else errors.push(`Unknown feat "${opt.feat}"`)
        }
        if (opt.option) {
          const k = `option:${opt.option}`
          if (!collected.has(k)) collected.set(k, new Set())
          collected.get(k)!.add(key)
          const od = reg.options[opt.option]
          // what it gives counts as the option's, and keeps the level of what it's from
          if (od) { whoOf.set(`${optPrefix}/option`, [k, ...whoAt(key)]); copyAt(k, `${optPrefix}/option`); for (const fe of od.features) walkFeature(fe, `${optPrefix}/option`, `Option: ${od.name}`, depth + 1, Infinity, { book: od.book, link: od.link }) }
          else errors.push(`Unknown option "${opt.option}"`)
        }
        for (const fe of opt.features ?? []) walkFeature(fe, optPrefix, `Option: ${opt.name}`, depth + 1)
        walkChoices(opt.choices, optPrefix, source, `${featureName}: ${opt.name}`, depth + 1, `${origin}: ${opt.name}`)
      })
    }
  }
  const walkFeature = (f: Feature, prefix: string, source: string, depth = 0, maxLevel = Infinity, parent?: ResolvedFeature['parent']) => {
    const key = `${prefix}/${f.id ?? slug(f.name)}`
    if ((f.level ?? 0) > maxLevel || !requiresOk(f.requires, atOf(key))) return
    scaleValues(f, key)
    if (!f.hidden) features.push({ key, feature: f, source, parent })
    featureByKey.set(key, { key, feature: f, source, parent })
    const origin = where(source, f)
    for (const e of f.effects ?? []) effects.push({ effect: e, source: origin, key, at: atOf(key) })
    walkChoices(f.choices, key, source, f.name, depth, origin)
  }

  const sp = char.speciesId ? reg.species[char.speciesId] : undefined
  const bg = char.backgroundId ? reg.backgrounds[char.backgroundId] : undefined
  const cls = taken.find((t) => t.starting)?.cls
  const walkAll = () => {
  for (const f of reg.rules.features ?? []) walkFeature(f, 'rules', 'Core rules')
  if (sp) {
    // more than one size ("Medium or Small"): the player picks one
    const size = sizeFeature(sp)
    if (size) walkFeature(size, `species:${sp.id}`, sp.name)
    for (const f of sp.features) walkFeature(f, `species:${sp.id}`, sp.name, 0, Infinity, { book: sp.book, link: sp.link })
    if (sp.languages?.length) effects.push({ effect: { proficiency: sp.languages.map((l) => `language.${slug(l)}`) }, source: sp.name, key: `species:${sp.id}` })
  }
  if (bg) for (const f of bg.features) walkFeature(f, `bg:${bg.id}`, bg.name, 0, Infinity, { book: bg.book, link: bg.link })
  for (const { cls: c, level, starting, subclassId } of taken) {
    for (const f of classFeatures(c, starting, settings)) walkFeature(f, `class:${c.id}`, c.name, 0, level, { book: c.book, link: c.link, levelled: true })
    const sc = subclassId ? reg.subclasses[subclassId] : undefined
    if (sc && sc.class === c.id && level >= (c.subclassLevel ?? 3)) {
      for (const f of sc.features) walkFeature(f, `subclass:${sc.id}`, sc.name, 0, level, { book: sc.book, link: sc.link, levelled: true })
    }
    if (givesSaves(starting, settings)) for (const x of c.savingThrows ?? []) effects.push({ effect: { proficiency: [`save.${x}`] }, source: `${c.name} level 1: Saving Throw Proficiencies` })
  }
  for (const f of char.customFeatures) walkFeature(f, 'custom', 'Custom')
  }
  walkAll()
  featsTaken = new Map(collected)
  profsBefore = effects.map((e) => ({ key: e.key, prof: [...(e.effect.proficiency ?? []), ...(e.effect.proficiencyOrExpertise ?? [])] }))
  features.length = 0; choices.length = 0; effects.length = 0; errors.length = 0; whoOf.clear()
  walkAll()
  // "proficiency, or Expertise if you have it": Expertise in what another effect makes them proficient in
  effects.forEach((se, i) => {
    const list = se.effect.proficiencyOrExpertise
    if (!list?.length) return
    const other = (id: string) => effects.some((o) => o !== se && o.effect.proficiency?.includes(id) && !(se.key && o.key && (o.key === se.key || o.key.startsWith(`${se.key}/`))))
    const rest = { ...se.effect }; delete rest.proficiencyOrExpertise
    const exp = list.filter(other), prof = list.filter((id) => !other(id))
    effects[i] = { ...se, effect: { ...rest, ...(prof.length ? { proficiency: [...(rest.proficiency ?? []), ...prof] } : {}), ...(exp.length ? { expertise: [...(rest.expertise ?? []), ...exp] } : {}) } }
  })

  if (shape && !shape.rule.pool) {
    // only the rules' own are left, and proficiencies if the spell lets them be kept
    const kept = effects.flatMap((x): SourcedEffect[] => (x.key?.startsWith('rules/') ? (x.effect.attack ? [] : [x]) : shape.rule.profs && (x.effect.proficiency || x.effect.expertise) ? [{ ...x, effect: { proficiency: x.effect.proficiency, expertise: x.effect.expertise, when: x.effect.when } }] : []))
    const defense = defensesOf(shape.block, DAMAGE_TYPES, Object.keys(reg.rules.conditionRules ?? {}))
    effects.splice(0, effects.length, ...kept, ...(defense.length ? [{ effect: { defense }, source: shape.block.name }] : []))
  }

  let equippedArmor: ItemDef | undefined
  let equippedShield: ItemDef | undefined
  const equippedItems: { it: ItemDef; uid: string }[] = [], worked: { entry: Character['inventory'][number]; name: string; works: Effect[] }[] = []
  const attunement = settings.options.attunement !== false
  const limits = limitsOf(settings, effects), gear = limits && gearOf(char, reg, limits)
  // equipped but not in use: side arms and what's sheathed
  const notHeld = new Set([...(gear?.side ?? []), ...(gear?.sheathed ?? [])])
  // items that require attunement only work while you're attuned to them
  // (an effect marked `withoutAttunement: true` works anyway), unless the attunement rule is off
  const asleep = (it: ItemDef, entry: Character['inventory'][number]) => onQuest(reg, entry) || attunement && requiresAttunement(it) && !entry.attuned && !(it.study?.lasts && hasStudied(char, it, entry))
  const working = (it: ItemDef, entry: Character['inventory'][number]) => (it.effects ?? []).filter((e) => (!asleep(it, entry) || e.withoutAttunement) && (!e.studied || hasStudied(char, it, entry)) && (!e.needs || !!chargesLeft(it, entry, e.needs)))
  const powers: PowerOf[] = [], floating = outOfHand(char, reg)
  for (const entry of working0) {
    const it = itemOf(reg, entry)
    if (!it) continue
    const broken = isBroken(it, entry), on = entry.equipped && !entry.in && !broken // items in containers can't be equipped
    powers.push(...powersOn(char, entry, it, !!on && !notHeld.has(entry.uid), !asleep(it, entry) && !broken))
    if (on) equippedItems.push({ it, uid: entry.uid })
    if (!on || notHeld.has(entry.uid) || floating.get(entry.uid) === 'away') { // to hand or carried, but not in use
      const works = working(it, entry).filter((e) => e.carried)
      if (works.length) worked.push({ entry, name: sameName(reg, entry), works })
      continue
    }
    if (it.type === 'armor') equippedArmor = it
    if (it.type === 'shield') equippedShield = it
    worked.push({ entry, name: sameName(reg, entry), works: working(it, entry) })
  }

  // of several with the same name, only the one that does the most works (renaming one doesn't change that)
  const sameNamed = new Set<string>()
  const stacks = (e: Character['inventory'][number]) => itemOf(reg, e)?.stacks ?? !!settings.options.sameNameItems
  for (const w of worked) {
    if (stacks(w.entry)) continue
    const alike = worked.filter((x) => x.name === w.name && !stacks(x.entry)), best = alike.reduce((a, b) => (potency(b) > potency(a) ? b : a))
    if (w !== best && (w.works.length || itemOf(reg, w.entry)?.rarity)) sameNamed.add(w.entry.uid)
  }
  const idsOf = (e: Character['inventory'][number]) => { const it = itemOf(reg, e)!; return [it.id, it.familyId, it.variantId, it.baseId] }
  const inUse = worked.filter((w) => !sameNamed.has(w.entry.uid)), withIt = (ids: string[]) => inUse.some((w) => w.works.length > 0 && idsOf(w.entry).some((i) => i && ids.includes(i)))
  const stronger = inUse.flatMap((w) => w.works.flatMap((e) => (e.strengthens ? [{ ...e.strengthens, by: itemOf(reg, w.entry)!.name }] : [])))
  for (const { entry, works } of inUse) {
    const name = itemOf(reg, entry)!.name
    for (const e of works) {
      const s = stronger.find((x) => typeof e.atLeast?.[x.stat] === 'number' && idsOf(entry).some((i) => i && x.items.includes(i)))
      effects.push(s ? { effect: { ...e, atLeast: { ...e.atLeast, [s.stat]: Math.max(+e.atLeast![s.stat], Math.min(s.max, +e.atLeast![s.stat] + s.add)) } }, source: `${name} with ${s.by}` } : { effect: e, source: name })
    }
  }

  // ---------- conditions & effects ----------
  // manual conditions (+ Unconscious at 0 HP), then everything they bring with them; each remembers why it's on
  const condRules = reg.rules.conditionRules ?? {}
  const condWhy = new Map<string, string[]>()
  const addCond = (id: string, why: string) => {
    const had = condWhy.has(id)
    condWhy.set(id, [...(condWhy.get(id) ?? []), why])
    if (!had) for (const imp of condRules[id]?.implies ?? []) addCond(imp, reg.glossary[`condition:${id}`]?.name ?? id)
  }
  powers.push(...powersLeft(char, reg))
  for (const id of char.conditions ?? []) addCond(id.replace(/^condition:/, ''), 'manual')
  if ((char.exhaustion ?? 0) > 0 && !condWhy.has('exhaustion')) addCond('exhaustion', 'manual')
  if (char.hp.current === 0) addCond('unconscious', '0 Hit Points')
  // an item's power does nothing once the item isn't in use
  const switchedOn = (char.activeEffects ?? []).filter((id) => !id.startsWith('item:') || powers.some((x) => x.id === id && x.works))
  // effects you've switched on that bring conditions with them (Hidden → Invisible)
  for (const id of switchedOn) {
    const d = effectDef(reg, id)
    for (const c of d?.conditions ?? []) addCond(c, d!.name)
  }
  for (const [id, why] of condWhy) {
    const name = reg.glossary[`condition:${id}`]?.name ?? id
    for (const e of condRules[id]?.effects ?? []) effects.push({ effect: e, source: `Condition: ${name}` })
    void why
  }
  // Exhaustion: the totals for your level in the active rule's level table
  if ((char.exhaustion ?? 0) > 0) {
    const rows = rowsFromLevels(settings.exhaustionLevels ?? [])
    const row = rows[Math.min(rows.length, char.exhaustion!) - 1]
    if (row) {
      const sp = (k: string) => Object.fromEntries(['speed', 'speed.climb', 'speed.swim', 'speed.fly', 'speed.burrow'].map((s) => [s, k]))
      effects.push({ effect: {
        ...(row.d20 ? { rollBonus: { d20: String(-row.d20) } } : {}),
        ...(row.speedFt ? { add: sp(String(-row.speedFt)) } : {}),
        ...(row.speed || row.hp ? { scale: { ...(row.speed ? sp(String(-Math.min(100, row.speed))) : {}), ...(row.hp ? { hp: String(-Math.min(100, row.hp)) } : {}) } } : {}),
        ...(row.dis.length ? { disadvantage: row.dis } : {}),
      }, source: `Condition: Exhaustion ${char.exhaustion}` })
    }
  }
  const effectDefs = reg.rules.effects ?? [], stacking = new Set(effectDefs.filter((d) => d.stacks).map((d) => `Effect: ${d.name}`))
  for (const id of switchedOn) {
    const d = effectDef(reg, id)
    for (const e of d?.effects ?? []) effects.push({ effect: e, source: `Effect: ${d!.name}` })
  }
  // automatic effects (e.g. encumbrance) apply their mechanics while their formula holds
  for (const d of effectDefs) {
    if (!d.auto || !d.effects?.length || (char.activeEffects ?? []).includes(d.id) || (char.effectsOff ?? []).includes(d.id)) continue
    // Boots of Striding and Springing: what you carry doesn't slow you
    const keeps = effects.some(({ effect }) => effect.keepsSpeed?.includes(d.id))
    for (const e of d.effects) effects.push({ effect: { ...(keeps ? { ...e, scale: notSpeed(e.scale), atMost: notSpeed(e.atMost) } : e), when: e.when ? `(${d.auto}) && (${e.when})` : String(d.auto) }, source: `Effect: ${d.name}` })
  }

  // ---------- 2. lazy, memoised stat resolver ----------
  const memo = new Map<string, number>()
  const inProgress = new Set<string>()
  const onErr = (src: string) => (m: string) => errors.push(`${src}: ${m}`)

  const ev = (f: string | number | undefined, src: string, locals?: Record<string, number>): number =>
    evaluate(f, locals ? (n) => (n in locals ? locals[n] : vars(n)) : vars, onErr(src))

  const active = (e: Effect, src: string, at?: Record<string, number>) => e.when === undefined || !!ev(e.when, `${src} (when)`, at)

  const formula = (name: string) => {
    let f: string | number | undefined = reg.rules.formulas[name], from: Record<string, number> | undefined, by: string | undefined
    for (const { effect, source, at } of effects) {
      if (!effect.override || !(name in effect.override) || !active(effect, source, at)) continue
      // Extra Attack from more than one class doesn't add up, and the better one counts
      if (name === 'attacksPerAction' && from && at && ev(effect.override[name], source, at) <= ev(f, source, from)) continue
      f = effect.override[name]; from = at; by = source
    }
    return { f, at: from, by }
  }
  const rule = (name: string, locals?: Record<string, number>) => { const { f, at } = formula(name); return ev(f, `rule ${name}`, at || locals ? { ...at, ...locals } : undefined) }

  const bonus = (stat: string) => {
    let t = 0
    for (const { effect, source, at } of effects) {
      if (effect.add && stat in effect.add && active(effect, source, at)) t += ev(effect.add[stat], source, at)
    }
    return t
  }
  /** `as`: the name to keep the changes under, when it isn't the stat's own (a skill with one of its other abilities) */
  /** the highest base an effect sets for a stat (setBase) */
  const baseByEffect = (stat: string): { v: number; source: string } | undefined => {
    let best: { v: number; source: string } | undefined
    for (const { effect, source, at } of effects) if (effect.setBase && stat in effect.setBase && active(effect, source, at)) {
      const v = ev(effect.setBase[stat], source, at)
      if (!best || v > best.v) best = { v, source }
    }
    return best
  }
  /** a base set by an effect; for Armor Class, as "base AC" is in the rules: a shield still adds, and it's used only when better */
  const setBaseOf = (stat: string, base: number): { v: number; source: string; shield?: number } | undefined => {
    const b = baseByEffect(stat)
    if (!b || stat !== 'ac') return b
    const shield = vars('shield.base') ?? 0
    return b.v + shield > base ? { v: b.v + shield, source: b.source, shield } : undefined
  }
  const finalize = (stat: string, base: number, as = stat) => {
    const own = setBaseOf(stat, base)?.v ?? base
    if (!isSpeedStat(stat)) return finalizeSetOnly(stat, own + bonus(stat), as)
    const set = char.statAdjust?.matchWalk?.[stat] ? undefined : char.statAdjust?.baseSet?.[stat]
    return finalizeSetOnly(stat, (set ?? own) + bonus(stat) + othersSum(char, stat))
  }
  const scaled: Record<string, number> = {}
  const adjusted: Record<string, { source: string; delta: number }[]> = {}
  const finalizeSetOnly = (stat: string, start: number, as = stat) => {
    let v = start
    const adj: { source: string; delta: number }[] = []
    const note = (source: string, nv: number) => { if (nv !== v) adj.push({ source, delta: nv - v }); v = nv }
    let set: { v: number; source: string } | undefined
    for (const { effect, source, at } of effects) {
      if (effect.set && stat in effect.set && active(effect, source, at)) {
        const s = ev(effect.set[stat], source, at)
        if (!set || s > set.v) set = { v: s, source }
      }
    }
    if (set) note(set.source, set.v)
    for (const { effect, source, at } of effects) {
      if (effect.atLeast && stat in effect.atLeast && active(effect, source, at)) note(source, Math.max(v, ev(effect.atLeast[stat], source, at)))
    }
    // multipliers (Haste, Dash, encumbrance tiers): compound by default (Haste + Dash on 30 ft = 120 ft),
    // or with the Rules option each one adds its share of the base (30 + 30 + 30 = 90 ft)
    // Each multiplier gets its own line. Penalties (negative) go first, so an Encumbered −30% takes 10 ft off a
    // 30 ft Speed before Haste and Dash double what's left. Each step rounds to 5 ft (halves away from 0).
    const compound = settings.options.speedMultiply !== 'base'
    const steps: { p: number; source: string; round?: 'down' | 'nearest' | 'up' }[] = []
    for (const { effect, source, at } of effects) {
      const m = effect.multiply?.[stat]
      if (m !== undefined && active(effect, source, at)) {
        const by = typeof m === 'object' ? m.by : m
        steps.push({ p: (ev(by, source, at) - 1) * 100, source, round: (typeof m === 'object' && m.round) || 'down' })
      }
      if (effect.scale && stat in effect.scale && active(effect, source, at)) {
        // each Dash adds your Speed, not what the Dash before it made of it: they count as one step
        const p = ev(effect.scale[stat], source, at), same = stacking.has(source) && steps.find((s) => s.source === source)
        if (same) same.p += p; else steps.push({ p, source })
      }
    }
    steps.sort((a, b) => a.p - b.p)
    const round5 = (x: number) => Math.sign(x) * Math.round(Math.abs(x) / 5) * 5
    const before = v
    if (v > 0) for (const st of steps) {
      if (Math.abs(st.p) < 1e-9) continue
      const from = compound ? v : before
      // Speed rounds to 5 ft; anything else (the Hit Point maximum) rounds down
      const r = st.round, by = (from * st.p) / 100, n = r === 'up' ? Math.ceil : r === 'nearest' ? Math.round : Math.floor
      note(st.source, Math.max(0, stat.startsWith('speed') ? (r ? n((v + by) / 5) * 5 : v + round5(by)) : r ? n(v + by) : Math.floor(v + by)))
    }
    if (v !== before) scaled[stat] = v - before
    for (const { effect, source, at } of effects) {
      if (effect.atMost && stat in effect.atMost && active(effect, source, at)) note(source, Math.min(v, ev(effect.atMost[stat], source, at)))
    }
    adjusted[as] = adj
    return v
  }

  // Proficiencies are collected once. The cache is created before filling it so that a
  // `when` condition that reads a skill can't recurse forever.
  let profCache: { p: Set<string>; x: Set<string>; h: Set<string>; src: Map<string, string[]>; jack: string[] } | undefined
  const profs = () => {
    if (profCache) return profCache
    const c = profCache = { p: new Set<string>(), x: new Set<string>(), h: new Set<string>(), src: new Map<string, string[]>(), jack: [] as string[] }
    const from = (k: string, s: string) => c.src.set(k, [...(c.src.get(k) ?? []), s])
    for (const { effect, source, at } of effects) {
      if (!effect.proficiency && !effect.expertise && !effect.halfProficiency && !effect.halfOnChecks) continue
      if (!active(effect, source, at)) continue
      effect.proficiency?.forEach((s) => { c.p.add(s); from(s, source) })
      effect.expertise?.forEach((s) => { c.x.add(s); c.p.add(s); from(s, `${source} (expertise)`) })
      effect.halfProficiency?.forEach((s) => { if (s === '*checks') c.jack.push(source); else { c.h.add(s); from(s, `${source} (half)`) } })
      if (effect.halfOnChecks) c.jack.push(source)
    }
    for (const k of c.p) c.h.delete(k)
    for (const cp of char.customProfs ?? []) { c.p.add(cp.key); from(cp.key, 'Added on the sheet') }
    for (const [k, lv] of Object.entries(char.profOverride ?? {})) {
      c.p.delete(k); c.x.delete(k); c.h.delete(k)
      if (lv === 'half') c.h.add(k)
      if (lv === 'prof' || lv === 'expertise') c.p.add(k)
      if (lv === 'expertise') c.x.add(k)
    }
    return c
  }

  /** half proficiency: given for it, or on every check without proficiency (Jack of All Trades) */
  const halfOn = (key: string) => profs().h.has(key) || (!!profs().jack.length && !profs().p.has(key) && /^(skill|tool|check)\.|^initiative$/.test(key) && char.profOverride?.[key] === undefined)
  const abilityIds = new Set(reg.rules.abilities.map((a) => a.id))
  const allSkills = [...reg.rules.skills, ...(char.customSkills ?? []).map((s) => ({ ...s, custom: true }))]
  /** abilities a skill may use: Rules-step setting, else rules.yaml (ability + abilities) */
  const skillAbilities = (id: string) => {
    const s = allSkills.find((x) => x.id === id)
    if (!s) return []
    const set = settings.skillAbilities[id]
    return set?.length ? set : [...new Set([s.ability, ...((s as SkillDef).abilities ?? [])])]
  }
  /** the ability a skill uses now: the sheet's pick, else the highest of its abilities */
  const skillAbility = (id: string) => {
    const pick = char.skillAbility?.[id]
    if (pick && abilityIds.has(pick)) return pick
    const abs = skillAbilities(id)
    return abs.reduce((best, a) => ((vars(a) ?? -99) > (vars(best) ?? -99) ? a : best), abs[0])
  }

  const SPELL_RULES: Record<string, string> = { dc: 'spellSaveDC', attack: 'spellAttack' }
  const casters = castersOf(char, reg)
  /** What spells without a class or ability of their own are cast with, such as an item's: the best of what the character has. */
  const spellAbility = (): string => (casters.length ? casters.map((x) => x.ability) : featureAbilities(char, reg)).reduce<string>((best, a) => (a && (!best || (vars(a) ?? -99) > (vars(best) ?? -99)) ? a : best), '')
  /** What a spell stat goes by: spell.dc is the usual one, spell.dc.wizard a class's and spell.dc.int an ability's. */
  const castWith = (id?: string): { ab: string; cls: boolean } | undefined => {
    if (id === undefined) return { ab: spellAbility(), cls: false }
    if (abilityIds.has(id)) return { ab: id, cls: false }
    const ab = casters.find((x) => x.own && x.id === id)?.ability
    return ab ? { ab, cls: true } : undefined
  }
  const unarmored = () => {
    let best = rule('unarmoredAC')
    for (const { effect, source, at } of effects) {
      if (effect.unarmoredAC !== undefined && active(effect, source, at)) best = Math.max(best, ev(effect.unarmoredAC, source, at))
    }
    return best
  }

  /** What a stat is before what's added to it, in another form. */
  const formBase: Record<string, number> = {}
  const formed = (name: string): number | undefined => {
    const { block: b, rule: keep } = shape!, own = ownComp!, [head, id, forced] = name.split('.'), kept = (a: string) => !!keep.scores?.includes(a)
    const from = (base: number, as = name) => { formBase[name] = base; return finalize(name, base, as) }
    if (name === 'hp') return keep.pool ? b.hp : own.stat('hp')
    if (name === 'hitDie' || name === 'laterHitDice' || head === 'slots' || head === 'spell') return own.vars(name)
    if (head === 'score') { if (kept(id)) return own.stat(name); const base = b.scores?.[id] ?? 10; formBase[name] = base; return finalizeSetOnly(name, base + bonus(name)) }
    if (name === 'speed') return from(speedsOf(b).walk)
    if (head === 'speed' && SPEED_KINDS.includes(id)) return from(speedsOf(b)[id] ?? 0)
    if (head === 'sense' && SENSE_KINDS.includes(id)) return from(senseOf(b, id))
    if (name === 'ac') return from(Math.max(b.ac, unarmored(), keep.gear ? rule('armorClass') : 0))
    if (name === 'carryMult') { const at = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'].indexOf((b.size ?? '').toLowerCase().split(' ')[0]); return [0.5, 1, 1, 2, 4, 8][at] ?? 1 }
    // whoever possesses a body keeps everything else of their own
    if (keep.pool) return undefined
    if (name === 'prof') return keep.profs ? undefined : from(b.pb ?? 2 + Math.max(0, Math.floor((crOf(b.cr) - 1) / 4)))
    if (name === 'initiative') return from((b.init ?? modOf(b.scores?.dex ?? 10)) - modOf(b.scores?.dex ?? 10) + (vars('dex') ?? 0))
    const better = (listed: number, own: number) => (keep.profs ? Math.max(listed, own) : listed)
    if (head === 'save' && abilityIds.has(id)) return from(better(saveBonus(b, id) - modOf(b.scores?.[id] ?? 10) + vars(id)!, rule('savingThrow', { mod: vars(id)!, ...profOf(name) })))
    if (head === 'skill') {
      const key = `skill.${id}`, def = allSkills.find((s) => s.id === id), ab = forced ?? skillAbility(id)
      if (!def || !ab || !abilityIds.has(ab)) return undefined
      const base = better((skillExtra(b, def.name, def.ability) ?? 0) + vars(ab)!, rule('skill', { mod: vars(ab)!, ...profOf(key) }))
      formBase[name] = base
      return finalize(key, base, name)
    }
    return undefined
  }
  const raw = (name: string): number | undefined => {
    if (name === 'shaped') return shape ? 1 : 0
    if (shape) { const v = formed(name); if (v !== undefined) return v }
    if (name === 'level' || name === 'level.total') return char.level
    // how many items are attuned, and (with equipment slots) worn: in all or of a kind, not counting hands, side arms or anything else
    if (name === 'attuned') return char.inventory.filter((e) => e.attuned && canAttune(itemOf(reg, e))).length
    if (name === 'worn' || name.startsWith('worn.')) {
      if (!limits || !gear) return 0
      const kind = name.slice(5)
      return limits.slots.filter((s) => (kind ? (s.accepts as string[]).includes(kind) : !(s.accepts as string[]).every((k) => k === 'other'))).reduce((n, s) => n + (gear.worn[s.id]?.length ?? 0), 0)
    }
    if (name === 'exhaustion') return char.exhaustion ?? 0
    if (name === 'exhaustion.max') return exhMax(settings.options)
    // damaged since your turn started (Cloak of Displacement)
    if (name === 'hurt') return char.turnUsed?.hurt ? 1 : 0
    if (name === 'hp.current') return char.hp.current ?? vars('hp')
    if (name === 'revived') return char.settings?.revived ?? 0
    if (name === 'raised') return char.settings?.raised ?? 0
    if (name === 'deathSaves.success') return char.deathSaves?.success ?? 0
    if (name === 'deathSaves.fail') return char.deathSaves?.fail ?? 0
    if (name.startsWith('condition.')) return condWhy.has(name.slice(10)) ? 1 : 0
    if (name.startsWith('effect.spell.')) return activeEffectIds().some((x) => x.startsWith('spell:') && x.slice(6).split(/[~@+]/, 1)[0] === name.slice(13)) ? 1 : 0
    if (name.startsWith('effect.')) return activeEffectIds().some((x) => x === name.slice(7) || baseEffect(x) === name.slice(7)) ? 1 : 0
    if (name === 'hitDie') return cls?.hitDie ?? 0
    if (name === 'laterHitDice') return levelOrder(char).slice(1).reduce((n, id) => n + (reg.classes[id] ? Math.floor(reg.classes[id].hitDie / 2) + 1 : 0), 0)
    if (name === 'prof') return finalize('prof', rule('proficiencyBonus'))
    if (name === 'armored') return equippedArmor ? 1 : 0
    // a weapon in each hand: two held weapons, neither a side arm nor put away
    if (name === 'twoWeapons') return equippedItems.filter((x) => x.it.type === 'weapon' && !notHeld.has(x.uid)).length >= 2 ? 1 : 0
    if (name === 'shield') return equippedShield ? 1 : 0
    if (name.startsWith('armor.') && equippedArmor) {
      if (name === 'armor.base') return ev(equippedArmor.ac, equippedArmor.name)
      if (name === `armor.${equippedArmor.armorType}`) return 1
      return 0
    }
    if (name === 'armor.base') return 0
    if (name === 'shield.base') return equippedShield ? ev(equippedShield.ac ?? 2, equippedShield.name) : 0
    if (name === 'unarmored') return unarmored()
    if (name === 'speed.base') return sp?.speed ?? 30
    if (name === 'carried') return carriedWeight()
    if (name === 'carryMult') {
      // 2024 PHB Carrying Capacity table: Tiny ×½, Small/Medium ×1, Large ×2, Huge ×4, Gargantuan ×8
      const size = sizeOf(char, reg)
      return /gargantuan/i.test(size) ? 8 : /huge/i.test(size) ? 4 : /large/i.test(size) ? 2 : /tiny/i.test(size) ? 0.5 : 1
    }
    if (name.startsWith('option.')) return optionVar(name, settings, reg)
    if (name === 'xp') return settings.xp
    if (name === 'workSpeed') return finalize(name, 1)
    if (name === 'foodNeed') return finalize(name, typeof settings.options.foodPerRest === 'number' ? settings.options.foodPerRest : 10)
    if (name === 'restHours.short' || name === 'restHours.long' || name === 'restHours.full') return finalize(name, restLength(name.slice(10) as 'short', settings.options))
    if (name.startsWith('class.')) return levelIn(name.slice(6))
    if (name.startsWith('subclass.')) return taken.some((t) => t.subclassId === name.slice(9)) ? 1 : 0
    if (name.startsWith('species.')) {
      // species.elf, or a subspecies: species.elf.drow, an option chosen in one of its choices
      const [id, opt] = name.slice(8).split('.')
      return char.speciesId === id && (!opt || Object.entries(char.choices).some(([k, v]) => k.startsWith(`species:${id}/`) && v.includes(opt))) ? 1 : 0
    }
    if (name.startsWith('expert.')) return profs().x.has(name.slice(7)) ? 1 : 0
    // how many proficiencies (or Expertise) of a kind: profs.skill, experts.skill, profs.any
    if (name.startsWith('profs.') || name.startsWith('experts.')) { const [set, kind] = name.split('.'), all = set === 'profs' ? profs().p : profs().x; return [...all].filter((x) => kind === 'any' || x.startsWith(`${kind}.`)).length }
    if (name === 'spellcasting') return casters.length ? 1 : 0
    if (name.startsWith('feat.')) return featsTaken.has(name.slice(5)) ? 1 : 0
    if (name.startsWith('feats.tag.')) { const t = name.slice(10); return [...featsTaken.keys()].filter((id) => reg.feats[id]?.tags?.includes(t)).length }
    if (name.startsWith('dm.')) return char.settings?.dmAllows?.includes(name.slice(3)) ? 1 : 0
    if (name.startsWith('has.')) return profs().p.has(name.slice(4)) ? 1 : 0
    if (name.startsWith('bonus.')) return bonus(name.slice(6))
    // the carrying limits can be changed on the sheet, so effects see the changed values
    if (name.startsWith('rule.')) return CARRY_STATS.includes(name.slice(5)) ? (vars(name.slice(5)) ?? 0) : rule(name.slice(5))
    if (name.startsWith('score.')) {
      const id = name.slice(6)
      const adj = char.abilityAdjust
      const override = adj?.override?.[id]
      if (override != null) return override
      const other = (adj?.other?.[id] ?? 0) + (adj?.others?.[id] ?? []).reduce((a, o) => a + (o.amount || 0), 0)
      // base + bonuses can't go past the maximum; `set` / `atLeast` effects (e.g. magic items) still can
      const capped = Math.min((char.baseScores[id] ?? 10) + other + bonus(name), vars(`max.${id}`) ?? 20)
      return finalizeSetOnly(name, capped)
    }
    if (name.startsWith('max.')) {
      const id = name.slice(4)
      const adj = char.abilityAdjust
      const override = adj?.maxOverride?.[id]
      if (override != null) return override
      const other = (adj?.maxOthers?.[id] ?? []).reduce((a, o) => a + (o.amount || 0), 0)
      return finalize(name, rule('abilityMax') + other)
    }
    if (abilityIds.has(name)) return finalize(`mod.${name}`, rule('abilityModifier', { score: vars(`score.${name}`)! }))
    if (name.startsWith('save.')) {
      const id = name.slice(5)
      return finalize(name, rule('savingThrow', {
        mod: vars(id)!, proficient: profs().p.has(name) ? 1 : 0, expertise: profs().x.has(name) ? 1 : 0, half: profs().h.has(name) ? 1 : 0,
      }))
    }
    if (name.startsWith('skill.')) {
      // skill.<id> uses its current ability; skill.<id>.<ability> uses that ability (split rows)
      const [id, forced] = name.slice(6).split('.')
      const key = `skill.${id}`
      const ab = forced ?? skillAbility(id)
      if (!ab || !abilityIds.has(ab)) return undefined
      return finalize(key, rule('skill', {
        mod: vars(ab)!, proficient: profs().p.has(key) ? 1 : 0, expertise: profs().x.has(key) ? 1 : 0, half: halfOn(key) ? 1 : 0,
      }) + bonus('skills') + bonus(`check.${ab}`) + bonus('check'), name)
    }
    // a plain ability check: the modifier, and what adds to all checks or that ability's
    if (name.startsWith('check.') && abilityIds.has(name.slice(6))) {
      const ab = name.slice(6)
      return finalize(name, vars(ab)! + (halfOn(name) ? Math.floor((vars('prof') ?? 0) / 2) : 0) + bonus('check'))
    }
    if (name === 'maxDex') return finalize(name, 2)
    if (name.startsWith('sense.') && SENSE_KINDS.includes(name.slice(6))) {
      const k = name.slice(6)
      const f = sp?.senses?.[k] ?? (sp?.details?.[k[0].toUpperCase() + k.slice(1)]?.match(/\d+/)?.[0])
      return finalize(name, f === undefined ? 0 : ev(f, sp!.name))
    }
    if (name === 'ac') return finalize('ac', rule('armorClass'))
    if (name === 'hp') {
      if (settings.hpOverride !== null) return settings.hpOverride
      let base: number
      if (settings.hpMode === 'fixed' && settings.hpFixed.type === 'average') base = rule('hitPoints')
      else {
        let rolled = 0
        const order = levelOrder(char)
        for (let i = 0; i < char.level - 1; i++) rolled += hpForLevel(settings, reg.classes[order[i + 1]]?.hitDie ?? 0, i)
        base = rule('hitPointsManual', { rolled })
      }
      const adjust = settings.hpBonus + settings.hpAdjust.reduce((a, x) => a + (x.amount || 0), 0)
      return finalize('hp', base + adjust)
    }
    if (name === 'initiative') {
      const lv = char.profOverride?.initiative ?? (profs().x.has('initiative') ? 'expertise' : profs().p.has('initiative') ? 'prof' : halfOn('initiative') ? 'half' : 'none')
      const p = vars('prof') ?? 0
      return finalize('initiative', rule('initiative') + (lv === 'expertise' ? 2 * p : lv === 'prof' ? p : lv === 'half' ? Math.floor(p / 2) : 0))
    }
    if (name === 'speed') return finalize('speed', rule('speed'))
    // before its multipliers, for another speed that equals it: Haste and Dash change that one themselves
    if (name === 'speed.walk') { const w = vars('speed') ?? 0; return Math.max(0, w - (scaled.speed ?? 0)) }
    if (name.startsWith('speed.') && SPEED_KINDS.includes(name.slice(6))) {
      // walking speed before its multipliers, so Haste or Dash isn't applied twice
      if (char.statAdjust?.matchWalk?.[name]) { const w = vars('speed') ?? 0; return finalize(name, w - (scaled.speed ?? 0)) }
      const f = sp?.speeds?.[name.slice(6)]
      return finalize(name, f === undefined ? 0 : ev(f, sp!.name))
    }
    if (name.startsWith('spell.')) {
      const [, kind, id] = name.split('.'), how = castWith(id), f = SPELL_RULES[kind]
      if (!f || !how) return undefined
      // what goes for all your spells counts for a class's and an ability's too
      return finalize(name, rule(f, { mod: how.ab ? vars(how.ab) ?? 0 : 0 }) + (id ? bonus(`spell.${kind}`) + othersSum(char, `spell.${kind}`) : 0) + (how.ab && (how.cls || !id) ? bonus(`spell.${kind}.${how.ab}`) : 0))
    }
    if (name.startsWith('slots.')) return finalize(name, 0)
    if (name.startsWith('passive.')) return finalize(name, rule('passive', { skill: vars(`skill.${name.slice(8)}`)! }))
    if (name in reg.rules.formulas) return finalize(name, rule(name))
    return undefined
  }

  const vars: Vars = (name) => {
    if (memo.has(name)) return memo.get(name)
    if (inProgress.has(name)) {
      errors.push(`Circular reference while computing "${name}"`)
      return 0
    }
    inProgress.add(name)
    let v = raw(name)
    inProgress.delete(name)
    if (v !== undefined) {
      baseMemo.set(name, v)
      v = applyAdjust(char, name, v)
      memo.set(name, v)
    }
    return v
  }
  /** Weight carried in lb: every inventory item and what's carried for the party, plus coins when the coin-weight rule is on. */
  const carriedWeight = () => {
    let w = weightOf(reg, working0) + weightOf(reg, reg.party?.items ?? [])
    if (settings.options.coinWeight) {
      const coins = [char.currency, reg.party?.coins ?? {}].flatMap((c) => Object.values(c)).reduce((a, b) => a + (b || 0), 0)
      w += coins * ev(reg.rules.formulas.coinWeight ?? 0.02, 'rule coinWeight')
    }
    return Math.round(w * 100) / 100
  }
  const baseMemo = new Map<string, number>()
  const stat = (n: string) => vars(n) ?? 0
  // effects on by hand, plus automatic ones whose formula holds (unless switched off)
  let effCache: string[] | undefined
  function activeEffectIds(): string[] {
    if (effCache) return effCache
    effCache = [...(char.activeEffects ?? [])]
    for (const d of reg.rules.effects ?? []) {
      if (d.auto && !(char.effectsOff ?? []).includes(d.id) && !effCache.includes(d.id) && ev(d.auto, `effect ${d.name}`)) effCache.push(d.id)
    }
    return effCache
  }
  /** Replace {formula} parts of a text with their values. */
  const units = makeUnits(settings.units)
  // which kind of thing an effect came from, for grouping bonuses in the UI
  const groupOf = (key: string | undefined, source: string) => {
    if (!key) return reg.items && Object.values(reg.items).some((i) => i.name === source) ? 'Items' : 'Other'
    if (key.includes('/feat/')) return 'Feats'
    if (key.startsWith('species:')) return `Species (${sp?.name ?? 'species'})`
    if (key.startsWith('bg:')) return `Background (${bg?.name ?? 'background'})`
    if (key.startsWith('class:') || key.startsWith('subclass:')) {
      return /ability_score_improvement|\/asi\d*(\/|$)/.test(key) ? 'Ability Score Improvements' : `Class features (${(key.startsWith('class:') ? reg.classes[key.slice(6).split('/')[0]]?.name : reg.classes[reg.subclasses[key.slice(9).split('/')[0]]?.class]?.name) ?? 'class'})`
    }
    if (key.startsWith('custom')) return 'Custom features'
    if (key.startsWith('rules')) return 'Core rules'
    return 'Other'
  }
  /** With its numbers filled in, keeping its marks. */
  const filled = (text: string, at?: Record<string, number>) => units.text(text.replace(/\{([^}]+)\}/g, (_, inner: string) => { const { f, tpl } = splitFormula(inner); return worded(ev(f, text, at), tpl) }))
  const interp = (text: string, at?: Record<string, number>) => filled(text
    .replace(/\[(\w+)(?:=[^\]]+)?\]([\s\S]*?)\[\/\1\]/g, '$2')
    .replace(/\*\*([^*]+)\*\*/g, '$1'), at)

  // ---------- what the numbers are made of ----------
  const byHand = (amount: number): Part => ({ amount, label: 'Set by hand', keep: true })
  const abilityName = (id: string) => reg.rules.abilities.find((a) => a.id === id)?.name ?? id
  const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
  /** "Fighter level 1: Fighting Style: Archery" is Archery, from the rest of it. */
  const partOf = (source: string, amount: number, first = false): Part => {
    const feat = source.match(/^(.*) \(feat\)(?:: (.*))?$/), path = feat ? [feat[1], ...(feat[2]?.split(': ') ?? [])] : source.split(': ')
    const at = first ? 0 : path.length - 1, rest = [...path.slice(first ? 1 : 0, first ? 2 : -1), ...(feat ? ['Feat'] : [])]
    return { amount, label: path[at], sub: rest.join(' · ') || undefined }
  }
  /** What effects add to a stat. Ability scores go by what gave them, since the last thing named is only the ability picked. */
  const added = (key: string): Part[] => effects.filter(({ effect, source, at }) => effect.add && key in effect.add && active(effect, source, at))
    .map(({ effect, source, at }) => partOf(source, ev(effect.add![key], source, at), key.startsWith('score.')))
  const varName = (v: string, at?: Record<string, number>): string => {
    const [head, ...more] = v.split('.'), id = more.join('.')
    if (abilityIds.has(v)) return abilityName(v)
    if (v === 'prof') return 'Proficiency'
    // `level` in a class's features is the level in that class
    if (v === 'level') return at?.level !== undefined && at.level !== char.level ? 'Class level' : 'Level'
    if (v === 'level.total') return 'Level'
    if (v === 'hitDie') return `${cls?.name ?? 'Class'} Hit Die`
    if (v === 'laterHitDice') return 'Hit Dice after level 1, average'
    if (v === 'rolled') return 'Hit Dice after level 1'
    if (v === 'ac') return 'Armor Class'
    if (v === 'hp') return 'Hit Points'
    if (head === 'score') return `${abilityName(id)} score`
    if (head === 'save') return `${abilityName(id)} save`
    if (head === 'skill') return allSkills.find((s) => s.id === id.split('.')[0])?.name ?? id
    if (head === 'passive') return `Passive ${allSkills.find((s) => s.id === id)?.name ?? id}`
    if (head === 'class') return `${reg.classes[id]?.name ?? capital(id)} level`
    if (head === 'option') return reg.rules.options?.find((o) => o.id === id)?.name ?? id
    return capital((id || v).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[._]/g, ' ').toLowerCase())
  }
  const namesOf = (at?: Record<string, number>, base?: string): Names => ({
    vars: at ? (n) => (n in at ? at[n] : vars(n)) : vars, name: (v) => varName(v, at), base, keep: (v) => abilityIds.has(v),
    expand: (v) => {
      if (v === 'armor.base' && equippedArmor) return explainFormula(equippedArmor.ac, { ...namesOf(undefined, equippedArmor.name), more: 'Magic armor' })
      if (v === 'shield.base') return equippedShield ? explainFormula(equippedShield.ac ?? 2, { ...namesOf(undefined, equippedShield.name), more: 'Magic shield' }) : []
      if (v === 'unarmored') return unarmoredParts()
      if (v === 'speed.base') return [{ amount: vars(v) ?? 0, label: sp?.name ?? 'Base', sub: sp && 'Base speed' }]
      if (v.startsWith('bonus.')) return added(v.slice(6))
      if (v.startsWith('rule.') && !CARRY_STATS.includes(v.slice(5))) return ruleParts(v.slice(5))
      return undefined
    },
  })
  /** What a rule's formula comes to here. `by`: which ability `mod` is, and the proficiency it was given. */
  const ruleParts = (name: string, locals?: Record<string, number>, by?: { mod?: string; score?: string; skill?: string; proficient?: number; expertise?: number; half?: number }, from?: Record<string, number>): Part[] => {
    const { f, at, by: source } = formula(name), all = at || locals ? { ...at, ...locals } : undefined
    const own = source ? partOf(source, 0) : undefined, names = namesOf(all, own?.label)
    const one = onlyVar(f)
    // the Proficiency Bonus and ability modifiers come from one number: say which, not the arithmetic
    if (one === 'level' || one === 'level.total' || (one === 'score' && by?.score))
      return [{ amount: ev(f, `rule ${name}`, all), label: `${one === 'score' ? `${abilityName(by!.score!)} score` : names.name(one)} ${names.vars(one) ?? 0}`, sub: own?.label, keep: true }]
    const parts = explainFormula(f, {
      ...names, keep: (v) => v === 'mod' || abilityIds.has(v),
      name: (v) => (v === 'mod' && by?.mod ? varName(by.mod) : names.name(v)),
      expand: (v) => (v === 'mod' && by?.mod && !abilityIds.has(by.mod) ? explainFormula(by.mod, namesOf(from))
        : v === 'skill' && by?.skill ? explain(by.skill) : names.expand!(v)),
    })
    const prof = varName('prof')
    return parts.map((p) => (by?.expertise && p.label === `${prof} × 2` ? { ...p, label: prof, sub: 'Expertise, doubled' }
      : by?.half && p.label === `${prof} ÷ 2, rounded down` ? { ...p, label: `Half ${prof.toLowerCase()}` } : own && p.label === own.label ? { ...p, sub: own.sub } : p))
  }
  const unarmoredParts = (): Part[] => {
    let best = rule('unarmoredAC'), parts = () => ruleParts('unarmoredAC').map((p) => (p.label === 'Base' ? { ...p, label: 'Unarmored' } : p))
    for (const { effect, source, at } of effects) {
      if (effect.unarmoredAC === undefined || !active(effect, source, at)) continue
      const v = ev(effect.unarmoredAC, source, at)
      if (v <= best) continue
      const own = partOf(source, 0)
      best = v; parts = () => explainFormula(effect.unarmoredAC, namesOf(at, own.label)).map((p) => (p.label === own.label ? { ...p, sub: own.sub } : p))
    }
    return parts()
  }
  const profOf = (key: string) => ({ proficient: profs().p.has(key) ? 1 : 0, expertise: profs().x.has(key) ? 1 : 0, half: halfOn(key) ? 1 : 0 })
  /** What a stat starts from, before what effects and the player add. */
  const baseParts = (name: string): Part[] | undefined => {
    const [head, id, forced] = name.split('.')
    if (abilityIds.has(name)) return ruleParts('abilityModifier', { score: vars(`score.${name}`)! }, { score: name })
    if (head === 'score') return [{ amount: char.baseScores[id] ?? 10, label: 'Base score' }]
    if (head === 'max') return ruleParts('abilityMax')
    if (name === 'prof') return ruleParts('proficiencyBonus')
    if (name === 'ac') return ruleParts('armorClass')
    if (name === 'speed') return ruleParts('speed')
    if (head === 'save') return ruleParts('savingThrow', { mod: vars(id) ?? 0, ...profOf(name) }, { mod: id, ...profOf(name) })
    if (head === 'skill') {
      const ab = forced ?? skillAbility(id), key = `skill.${id}`
      return ab && abilityIds.has(ab) ? [...ruleParts('skill', { mod: vars(ab)!, ...profOf(key) }, { mod: ab, ...profOf(key) }), ...added('skills'), ...added(`check.${ab}`), ...added('check')] : undefined
    }
    if (head === 'check' && abilityIds.has(id) && !forced) {
      const half = halfOn(name) ? Math.floor((vars('prof') ?? 0) / 2) : 0
      return [{ amount: vars(id) ?? 0, label: reg.rules.abilities.find((x) => x.id === id)?.name ?? id, keep: true }, ...(half ? [{ amount: half, label: 'Half proficiency', sub: profs().jack.join(', ') }] : []), ...added('check')]
    }
    if (name === 'maxDex') return [{ amount: 2, label: 'Medium armor' }]
    if (head === 'passive') return ruleParts('passive', { skill: vars(`skill.${id}`) ?? 0 }, { skill: `skill.${id}` })
    if (name === 'initiative') {
      const lv = char.profOverride?.initiative ?? (profs().x.has(name) ? 'expertise' : profs().p.has(name) ? 'prof' : halfOn(name) ? 'half' : 'none'), p = vars('prof') ?? 0
      return [...ruleParts('initiative'), ...(lv === 'expertise' ? [{ amount: 2 * p, label: 'Proficiency', sub: 'Expertise, doubled' }] : lv === 'prof' ? [{ amount: p, label: 'Proficiency' }] : lv === 'half' ? [{ amount: Math.floor(p / 2), label: 'Half proficiency' }] : [])]
    }
    if (name === 'hp') {
      const list = settings.hpMode === 'fixed' && settings.hpFixed.type === 'average' ? ruleParts('hitPoints')
        : ruleParts('hitPointsManual', { rolled: levelOrder(char).slice(1, char.level).reduce((n, k, i) => n + hpForLevel(settings, reg.classes[k]?.hitDie ?? 0, i), 0) })
      return [...list, { amount: settings.hpBonus, label: 'Your own bonus' }, ...settings.hpAdjust.map((m) => ({ amount: m.amount || 0, label: m.note || 'Your own bonus' }))]
    }
    if (head === 'speed' && SPEED_KINDS.includes(id)) return char.statAdjust?.matchWalk?.[name]
      ? [{ amount: (vars('speed') ?? 0) - (scaled.speed ?? 0), label: 'Walking speed' }] : [{ amount: ev(sp?.speeds?.[id], sp?.name ?? ''), label: sp?.name ?? 'Base' }]
    if (head === 'spell') {
      const how = castWith(forced), f = SPELL_RULES[id]
      if (!f || !how) return undefined
      return [...ruleParts(f, { mod: how.ab ? vars(how.ab) ?? 0 : 0 }, how.ab ? { mod: how.ab } : {}), ...(forced ? added(`spell.${id}`) : []), ...(how.ab && (how.cls || !forced) ? added(`spell.${id}.${how.ab}`) : []),
        ...(forced ? (char.statAdjust?.others?.[`spell.${id}`] ?? []).map((m) => ({ amount: m.amount || 0, label: m.note || 'Your own modifier' })) : [])]
    }
    if (head === 'slots') return []
    if (head === 'sense') return [{ amount: ev(sp?.senses?.[id] ?? sp?.details?.[capital(id)]?.match(/\d+/)?.[0], sp?.name ?? ''), label: sp?.name ?? 'Base' }]
    return name in reg.rules.formulas ? ruleParts(name) : undefined
  }
  const explain = (name: string): Part[] => {
    const total = stat(name), adj = char.statAdjust, [head, id] = name.split('.')
    const set = adj?.override?.[name] ?? (head === 'score' ? char.abilityAdjust?.override?.[id] : head === 'max' ? char.abilityAdjust?.maxOverride?.[id] : name === 'hp' ? settings.hpOverride : null)
    if (set != null) return [byHand(total)]
    if (shape && !(name in formBase) && ownComp && ((name === 'hp' && !shape.rule.pool) || head === 'spell' || (head === 'score' && shape.rule.scores?.includes(id)))) return ownComp.explain(name)
    if (shape?.rule.pool && name === 'hp') return [{ amount: total, label: shape.block.name, sub: shape.spell.name }]
    const formInit = name === 'initiative' && name in formBase && shape ? (shape.block.init ?? modOf(shape.block.scores?.dex ?? 10)) - modOf(shape.block.scores?.dex ?? 10) : 0
    const base = formInit ? [{ amount: formBase[name] - formInit, label: 'Dexterity', sub: shape!.block.name }, { amount: formInit, label: shape!.block.name, sub: 'its Initiative, more than its Dexterity' }]
      : name in formBase ? [{ amount: formBase[name], label: shape!.block.name, sub: shape!.spell.name }] : baseParts(name)
    if (!base) return addsUp([], total)
    const key = head === 'skill' ? `skill.${id}` : abilityIds.has(name) ? `mod.${name}` : name
    const own = (list?: { amount: number; note: string }[]): Part[] => (list ?? []).map((m) => ({ amount: m.amount || 0, label: m.note || 'Your own modifier' }))
    const start = isSpeedStat(name) && !adj?.matchWalk?.[name] ? adj?.baseSet?.[name] : undefined, byEffect = setBaseOf(key, (base ?? []).reduce((n, p) => n + p.amount, 0))
    const parts = [...(start != null ? [{ amount: start, label: 'Base set by hand' }] : byEffect ? [{ ...partOf(byEffect.source, byEffect.v - (byEffect.shield ?? 0)), sub: 'sets the base' }, ...(byEffect.shield ? [{ amount: byEffect.shield, label: equippedShield?.name ?? 'Shield' }] : [])] : base), ...added(key)], mine = own(adj?.others?.[name])
    if (head === 'score') {
      // one feature's changes to a score read as one: "every other score" adds to each, and a chosen score takes it back
      for (let i = parts.length - 1; i > 0; i--) {
        const j = parts.findIndex((p, k) => k < i && p.label === parts[i].label && p.sub === parts[i].sub && p.label !== 'Base score')
        if (j >= 0) { parts[j] = { ...parts[j], amount: parts[j].amount + parts[i].amount }; parts.splice(i, 1) }
      }
      parts.push(...own([...(char.abilityAdjust?.other?.[id] ? [{ amount: char.abilityAdjust.other[id], note: '' }] : []), ...(char.abilityAdjust?.others?.[id] ?? [])]))
      const over = parts.reduce((n, p) => n + p.amount, 0) - (vars(`max.${id}`) ?? 20)
      if (over > 0) parts.push({ amount: -over, label: `Maximum of ${vars(`max.${id}`)}` })
    }
    if (head === 'max') parts.push(...own(char.abilityAdjust?.maxOthers?.[id]))
    // a speed's own modifiers come before what multiplies it, everything else's after
    if (isSpeedStat(name)) parts.push(...mine)
    parts.push(...(adjusted[head === 'skill' ? name : key] ?? []).map((x) => partOf(x.source, x.delta)))
    if (!isSpeedStat(name)) parts.push(...mine)
    return addsUp(parts, total)
  }

  // ---------- 3. attacks ----------
  const attacks: ComputedAttack[] = []
  // with extra damage of another type, the formula names each part's type so the roll is split by type
  const typedDmg = (it: ItemDef, main: string) => {
    const all = (it.extraDamage ?? []).filter((x) => x.dice?.trim()), extra = all.filter((x) => !x.dice.trim().startsWith('-'))
    // dice taken off come off the attack's own
    for (const x of all) if (!extra.includes(x)) main += ` - ${x.dice.trim().slice(1)}`
    if (!extra.length) return main
    if (extra.every((x) => !x.type || x.type === it.damageType)) return main + extraDice(extra)
    return [`${main}${it.damageType ? ` ${it.damageType}` : ''}`, ...extra.map((x) => `${x.dice.trim()}${x.type ? ` ${x.type}` : ''}`)].join(' + ')
  }
  const extraDice = (l: { dice: string }[]) => l.map((x) => ` + ${x.dice.trim()}`).join('')
  const fmtDmg = (dice: string, b: number) => (b === 0 ? dice : `${dice}${b > 0 ? '+' : '-'}${Math.abs(b)}`)
  const { p } = profs()
  // dice that something adds to every hit (enlarged, a potion)
  const onHits = (...kinds: ('weapon' | 'melee' | 'unarmed')[]) => effects.filter(({ effect, source, at }) => effect.hitDice && kinds.includes(effect.hitDice.only ?? kinds[0]) && active(effect, source, at))
    .map(({ effect, source, at }) => ({ dice: interp(effect.hitDice!.dice, at), type: effect.hitDice!.type ?? '', from: source.split(': ').at(-1)! }))

  /** the dice effects add to the damage of attacks these keys are for */
  const diceFor = (keys: string[]) => effects.filter(({ effect, source, at }) => effect.dice && keys.includes(effect.dice.to) && active(effect, source, at))
    .map(({ effect, source, at }) => ({ dice: interp(effect.dice!.dice, at), type: effect.dice!.type ?? '', from: source.split(': ').at(-1)! }))
  const attackFrom = (a: AttackDef, source: string, extra = 0, profOverride?: boolean, at?: Record<string, number>) => {
    const abId = a.ability ?? 'str'
    const mod = abilityIds.has(abId) ? stat(abId) : ev(abId, `${source}: ${a.name}`, at)
    const proficient = profOverride ?? (a.proficient !== false)
    const toHit = rule('attackBonus', { mod, proficient: proficient ? 1 : 0 }) + ev(a.toHit, a.name, at) + extra + bonus('attack')
    const dmgB = (a.addAbilityToDamage === false ? 0 : rule('damageBonus', { mod })) + extra + bonus('damage')
    const by = { mod: abId, proficient: proficient ? 1 : 0 }
    return { toHit, dmgB, mod,
      hitParts: [...ruleParts('attackBonus', { mod, proficient: by.proficient }, by, at), ...explainFormula(a.toHit, namesOf(at, a.name)), ...added('attack')],
      dmgParts: [...(a.addAbilityToDamage === false ? [] : ruleParts('damageBonus', { mod }, by, at)), ...added('damage')] }
  }

  // what's in your hands comes before your side arms
  const inHand = gear ? [...equippedItems].sort((a, b) => Number(notHeld.has(a.uid)) - Number(notHeld.has(b.uid))) : equippedItems
  const grudges = cursesOn(char, reg).filter((x) => x.curse.others)
  for (const { it: own0, uid } of inHand) {
    const mine = powers.filter((x) => x.uid === uid), lit = mine.filter((x) => x.on && x.works).map((x) => x.p), turned = lit.find((p) => p.becomes), into = turned && reg.items[turned.becomes!]
    if (turned?.becomes === 'nothing' || mine.some((x) => x.p.needed && !(x.on && x.works))) continue
    const held = weaponWith(into ? { ...wieldedAs(own0, into), type: 'weapon', ranged: into.ranged, bonus: undefined } : own0, lit)
    if (!held.damage || !['weapon', 'rod', 'staff', 'wand'].includes(held.type)) continue
    // without the attunement it needs, a magic weapon is an ordinary one
    const awake = asleep(held, char.inventory.find((e) => e.uid === uid)!) ? { ...held, bonus: undefined, extraDamage: undefined, crit: undefined } : held, cast = withItemSpells(awake, (char.activeEffects ?? []).flatMap((id) => (id.startsWith(`on:${uid}:`) ? itemSpell(reg, id) ?? [] : [])), stat), more = held.ranged ? onHits('weapon') : onHits('weapon', 'melee')
    const passive = held === awake && !into ? [own0.onHit ?? []].flat().filter((h) => !h.with || withIt(h.with)) : []
    const hits: HitSource[] = [...passive.flatMap((h) => { const on = h.during ? mine.find((x) => x.p.id === h.during && x.on && x.works) : undefined; return h.during && !on ? [] : [{ ...h, while: h.ends ? on : undefined }] }),
      ...mine.filter((x) => x.works && x.p.onHit).map((x) => ({ name: x.p.name, dice: x.p.roll, save: x.p.forces, on20: x.p.onHit === 20, gives: x.p.gives, x }))]
    const it0 = more.length ? { ...cast.it, extraDamage: [...(cast.it.extraDamage ?? []), ...more] } : cast.it
    // a bonus to one weapon, or to every weapon of its kind (simple, martial) or with a property (finesse, thrown)
    const kinds0 = [...weaponIds(it0), ...new Set([it0.category, ...(it0.properties ?? []).map((x) => x.toLowerCase().split(' ')[0])].filter((x): x is string => !!x))], ids = kinds0
    const rolled = diceFor(['damage', 'damage.weapon', it0.ranged ? 'damage.ranged' : 'damage.melee', ...ids.map((x) => `damage.${x}`)])
    const it = rolled.length ? { ...it0, extraDamage: [...(it0.extraDamage ?? []), ...rolled] } : it0
    const sum = (kind: string) => ids.reduce((n, id) => n + bonus(`${kind}.${id}`), 0), addedTo = (kind: string) => ids.flatMap((id) => added(`${kind}.${id}`))
    const props = it.properties ?? []
    let ability = it.ranged ? 'dex' : 'str'
    if (props.includes('finesse')) ability = stat('dex') > stat('str') ? 'dex' : 'str'
    if (it.attackAbility) ability = it.attackAbility
    const proficient = it.proficient ?? (p.has(`weapon.${it.category}`) || ids.some((id) => p.has(`weapon.${id}`)))
    const extra = (it.bonus ?? 0) + sum('attack')
    const { toHit, dmgB, hitParts, dmgParts } = attackFrom({ name: it.name, ability }, it.name, extra, proficient)
    const dmgExtra = sum('damage') + (it.ranged ? bonus('damage.ranged') : bonus('damage.melee')) + bonus(`damage.${ability}`)
    const kind = it.ranged ? 'ranged' : 'melee', hit = toHit + (it.ranged ? bonus('attack.ranged') : bonus('attack.melee'))
    const own: Part[] = [{ amount: it.bonus ?? 0, label: cast.from ?? (it.rarity ? 'Magic weapon' : 'Weapon bonus') }, ...addedTo('attack')]
    const dmgOf = (dice: string): Part[] => [{ amount: 0, dice, type: it.damageType, label: it.name },
      ...addsUp([...dmgParts, ...own, ...addedTo('damage'), ...added(`damage.${kind}`), ...added(`damage.${ability}`)], dmgB + dmgExtra),
      ...(it.extraDamage ?? []).filter((x) => x.dice?.trim()).map((x) => ({ amount: 0, dice: x.dice.trim(), type: x.type || it.damageType, label: x.from ?? it.name }))]
    attacks.push({
      name: it.name, keys: [...ids.map((x) => `attack.${x}`), ...(proficient ? ['attack.proficient'] : [])], damageKeys: ['damage.weapon', `damage.${kind}`, ...ids.map((x) => `damage.${x}`)], ranged: !!it.ranged, toHit: hit, hitParts: addsUp([...hitParts, ...own, ...added(`attack.${kind}`)], hit), damageParts: dmgOf(it.damage!), altDamageParts: it.versatile ? dmgOf(it.versatile) : undefined,
      damage: typedDmg(it, fmtDmg(it.damage!, dmgB + dmgExtra)),
      altDamage: it.versatile ? typedDmg(it, fmtDmg(it.versatile, dmgB + dmgExtra)) : undefined,
      damageType: [it.damageType, ...(it.extraDamage ?? []).filter((x) => x.dice && x.type).map((x) => `${x.dice} ${x.type}`)].filter(Boolean).join(' + '), range: it.range, notes: props.join(', ') || undefined,
      // the attack type, as D&D Beyond shows it
      ...(it.rarity || it.bonus || it.tags?.includes('magic') ? { magical: true } : {}),
      source: it.ranged ? 'Ranged Weapon' : 'Melee Weapon', itemUid: uid, crit: it.crit, ammo: it.ammo, makesAmmo: it.makesAmmo, sideArm: notHeld.has(uid) || undefined, sheathed: gear?.sheathed.includes(uid) || undefined, ability, proficient, properties: (it.properties ?? []).map((x) => x.toLowerCase()), hits: hits.length ? hits : undefined, dis: grudges.some((x) => x.e?.uid !== uid) ? grudges.filter((x) => x.e?.uid !== uid).map((x) => `Cursed: ${x.it.name}`) : undefined,
    })
    if (!proficient && !warnings.includes(`Not proficient with ${it.name}`)) warnings.push(`Not proficient with ${it.name}`)
  }
  for (const { effect, source, key, at } of effects) {
    if (!effect.attack || !active(effect, source, at)) continue
    // one without a name of its own is called what gives it
    const named = effect.attack.name || source, o = char.attackOverrides?.[named] ?? {}
    const a: AttackDef = { ...effect.attack, name: named, ...(o.ability ? { ability: o.ability } : {}), ...(o.proficient !== undefined ? { proficient: o.proficient } : {}) }
    const bare = a.name === 'Unarmed Strike', sort = bare ? 'unarmed' : a.natural ? 'natural' : undefined
    if (bare) for (const { effect: e, source: from, at: t } of effects) {
      // the biggest die, as with more than one feature that changes it
      if (e.unarmed?.damage && active(e, from, t) && avgOf(interp(e.unarmed.damage, t)) > avgOf(interp(a.damage ?? '0', at))) { a.damage = interp(e.unarmed.damage, t); a.damageType = e.unarmed.damageType ?? a.damageType }
    }
    if (a.martialArts) {
      if (!a.ability || a.ability === 'str' || a.ability === 'dex') a.ability = stat('dex') > stat('str') ? 'dex' : 'str'
      for (const { effect: e, source: from, at: t } of effects) if (e.unarmed?.damage && active(e, from, t) && avgOf(interp(e.unarmed.damage, t)) > avgOf(interp(a.damage ?? '0', at))) a.damage = interp(e.unarmed.damage, t)
    }
    // a spell's numbers: the spell attack bonus, and no modifier on its damage unless it says so
    const spellish = a.kind === 'spell', saving = !!a.save || !!a.damageOnly
    if (spellish && a.addAbilityToDamage === undefined) a.addAbilityToDamage = false
    const base0 = attackFrom(a, source, 0, undefined, at)
    const base = spellish ? { ...base0, toHit: stat('spell.attack') + ev(a.toHit, a.name, at) + bonus('attack'), hitParts: [{ amount: stat('spell.attack'), label: 'Spell attack bonus' }, ...explainFormula(a.toHit, namesOf(at, a.name)), ...added('attack')] } : base0
    const toHit = base.toHit + (sort ? bonus(`attack.${sort}`) : 0), dmgB = base.dmgB + (sort ? bonus(`damage.${sort}`) : 0)
    const dc = a.save ? (a.save.dc !== undefined && a.save.dc !== '' ? ev(a.save.dc, a.name, at) : spellish ? stat('spell.dc') : 8 + stat('prof') + stat(abilityIds.has(a.ability ?? '') ? a.ability! : 'con')) : 0
    const abName = (id: string) => reg.rules.abilities.find((x) => x.id === id)?.name ?? id
    const conds = (a.conditions ?? []).map((c) => (reg.glossary[`condition:${c}`] ?? reg.glossary[c])?.name ?? c.replace(/^./, (x) => x.toUpperCase())).join(' and ')
    const told = [a.save && `DC ${dc} ${abName(a.save.ability)} saving throw${a.save.half ? ', half damage on a success' : ''}`,
      a.area && `${a.area.size}-foot ${a.area.shape}`,
      conds && (a.save ? `on a failure: ${conds}` : `on a hit: ${conds}`), a.save ? a.onFail && `on a failure: ${a.onFail}` : a.onHit && `on a hit: ${a.onHit}`,
      a.save ? a.onSave && `on a success: ${a.onSave}` : a.onMiss && `on a miss: ${a.onMiss}`, a.notes && interp(a.notes, at)].filter(Boolean).join('; ')
    const hitParts = sort ? [...base.hitParts, ...added(`attack.${sort}`)] : base.hitParts, dmgParts = sort ? [...base.dmgParts, ...added(`damage.${sort}`)] : base.dmgParts
    // its own damage in parts, each adding to the one before or starting another choice
    const choices: { damage: string; damageType?: string }[][] = [[{ damage: a.damage ?? '', damageType: a.damageType }]]
    for (const x of a.more ?? []) if (x.damage?.trim()) { if (x.or) choices.push([x]); else choices.at(-1)!.push(x) }
    const ands = (g: { damage: string; damageType?: string }[]) => g.slice(1).map((x) => ({ dice: interp(x.damage, at), type: x.damageType ?? '', from: a.name }))
    const riderMore = !o.damage && a.damage ? [...(bare ? onHits('unarmed') : []), ...(sort ? diceFor(['damage', `damage.${sort}`]) : [])] : []
    const more = !o.damage && a.damage ? [...ands(choices[0]), ...riderMore] : [], main = a.damage ? fmtDmg(interp(a.damage, at), dmgB) : '—', mainType = o.damageType ?? a.damageType, asWeapon = { damageType: mainType, extraDamage: more } as ItemDef
    const typesOf = (t: string | undefined, m: { dice: string; type: string }[]) => [t, ...m.filter((x) => x.type).map((x) => `${x.dice} ${x.type}`)].filter(Boolean).join(' + ') || undefined
    const damageChoices = o.damage || choices.length < 2 || !choices.every((g) => g[0].damage.trim()) ? undefined : choices.map((g) => {
      const m = [...ands(g), ...riderMore]
      return { damage: typedDmg({ damageType: g[0].damageType, extraDamage: m } as ItemDef, fmtDmg(interp(g[0].damage, at), dmgB)), damageType: typesOf(g[0].damageType, m) }
    })
    const af = a.after, afterDc = af ? (af.save.dc !== undefined && af.save.dc !== '' ? ev(af.save.dc, a.name, at) : spellish ? stat('spell.dc') : 8 + stat('prof') + stat(abilityIds.has(a.ability ?? '') ? a.ability! : 'con')) : 0
    const afterConds = (af?.conditions ?? []).map((c) => (reg.glossary[`condition:${c}`] ?? reg.glossary[c])?.name ?? c).concat(af?.applies ? [effectDef(reg, af.applies)?.name ?? af.applies] : []).join(' and ')
    const afterText = af && `${a.save ? 'on a failure' : 'on a hit'}: DC ${afterDc} ${abName(af.save.ability)} saving throw${afterConds || af.onFail ? `, failed: ${[afterConds, af.onFail].filter(Boolean).join('; ')}` : ''}`
    const overridden = Object.keys(o).filter((k) => o[k as keyof typeof o] !== undefined && o[k as keyof typeof o] !== null)
    attacks.push({
      name: a.name, ...(sort ? { damageKeys: [`damage.${sort}`] } : {}), ...(sort || a.proficient !== false ? { keys: [...(sort ? [`attack.${sort}`] : []), ...(a.proficient !== false ? ['attack.proficient'] : [])] } : {}), toHit: saving ? null : (o.toHit ?? toHit), damage: o.damage ?? typedDmg(asWeapon, main),
      damageType: typesOf(mainType, more), range: o.range ?? (a.longRange && a.range ? `${a.range.replace(/\s*(ft\.?|feet)$/i, '')}/${a.longRange}` : a.range),
      notes: o.notes ?? ([told, damageChoices && `or ${damageChoices.slice(1).map((c) => (splitTyped(c.damage) || !c.damageType ? c.damage : `${c.damage} ${c.damageType}`)).join(', or ')}`, afterText].filter(Boolean).join('; ') || undefined),
      ...(damageChoices ? { damageChoices } : {}), ...(af ? { after: { dc: afterDc, ability: af.save.ability, ...(af.conditions?.length ? { conditions: af.conditions.map((c) => (reg.glossary[`condition:${c}`] ? `condition:${c}` : c)) } : {}), ...(af.applies ? { effect: af.applies } : {}) } } : {}),
      source: source === a.name ? ((o.range ?? a.range) && !/reach/i.test(o.range ?? a.range ?? '') ? 'Ranged Attack' : 'Melee Attack') : source,
      ...(a.conditions?.length ? { conditions: a.conditions.map((c) => (reg.glossary[`condition:${c}`] ? `condition:${c}` : c)) } : {}), ...(a.save ? { save: true } : {}), ...(a.kind === 'spell' || a.magical ? { magical: true } : {}),
      feature: key ? featureByKey.get(key) : undefined, ability: a.ability ?? 'str', proficient: a.proficient !== false, overridden,
      hitParts: saving ? [] : o.toHit != null ? [byHand(o.toHit)] : addsUp(hitParts, toHit),
      damageParts: o.damage ? [{ ...byHand(0), dice: o.damage, type: o.damageType ?? a.damageType }] : a.damage ? [{ amount: 0, dice: interp(a.damage, at), type: o.damageType ?? a.damageType, label: a.name }, ...addsUp(dmgParts, dmgB), ...more.map((x) => ({ amount: 0, dice: x.dice, type: x.type || mainType, label: x.from }))] : [],
    })
  }
  for (const { e, r } of shape ? attacksIn(shape.block) : []) {
    const ranged = !!r.attack!.ranged, kind = ranged ? 'ranged' : 'melee', toHit = r.attack!.bonus + bonus('attack') + bonus(`attack.${kind}`), more = bonus('damage') + bonus(`damage.${kind}`), name = e.name.replace(/ \([^)]*\)$/, '')
    const split = splitTyped(r.damage ?? ''), damage = more && split ? split.map((x, i) => `${x.expr}${i ? '' : ` ${more < 0 ? '-' : '+'} ${Math.abs(more)}`}${x.type ? ` ${x.type}` : ''}`).join(' + ') : r.damage
    attacks.push({ name, ranged, toHit, damage: damage || '—', damageType: split?.map((x) => x.type).filter(Boolean).join(' + ') || undefined, range: e.text.match(/(?:reach|range) [\d/]+ (?:ft\.?|feet)/i)?.[0], source: shape!.block.name,
      hitParts: addsUp([{ amount: r.attack!.bonus, label: shape!.block.name }, ...added('attack'), ...added(`attack.${kind}`)], toHit), damageParts: [{ amount: 0, dice: r.damage, label: name }, ...added('damage'), ...added(`damage.${kind}`)] })
  }
  // special containers: only certain items fit, and only so many (a Quiver holds 20 Arrows)
  for (const box of char.inventory) {
    const bit = itemOf(reg, box)
    if (!bit?.holds) continue
    const inside = char.inventory.filter((x) => x.in === box.uid)
    const wrong = inside.filter((x) => !fitsIn(bit, itemOf(reg, x)))
    if (wrong.length) warnings.push(`${bit.name} only holds ${bit.holds.label}: ${wrong.map((x) => itemOf(reg, x)?.name).join(', ')} doesn't fit`)
    const n = inside.filter((x) => fitsIn(bit, itemOf(reg, x))).reduce((k, x) => k + x.qty, 0)
    if (bit.holds.count !== undefined && n > bit.holds.count) warnings.push(`${bit.name} holds ${bit.holds.count} ${bit.holds.label}, but has ${n} in it`)
  }
  const attunedCount = char.inventory.filter((e) => e.attuned && canAttune(itemOf(reg, e))).length
  { const max = exhMax(settings.options); if ((char.exhaustion ?? 0) >= max) warnings.push(`Exhaustion level ${char.exhaustion}: by your Exhaustion rule, the character dies`) }
  warnings.push(...classProblems(char, settings, reg, (a) => stat(`score.${a}`)))
  if (char.level > maxLevelOf(settings, reg)) warnings.push(`Level ${char.level} is above the highest the rules allow, ${maxLevelOf(settings, reg)}`)
  if (attunement && attunedCount > stat('attunementSlots')) warnings.push(`Attuned to ${attunedCount} items, but you have only ${stat('attunementSlots')} attunement slots`)
  if (equippedArmor?.armorType && !equippedArmor.proficient && !p.has(`armor.${equippedArmor.armorType}`)) {
    warnings.push(`Not proficient with ${equippedArmor.armorType} armor (${equippedArmor.name})`)
  }

  if (limits && gear) {
    // a feature's extra ring goes to the first slot that takes rings
    for (const [k] of KINDS) { const s = slotsFor(limits, k)[0]; if (s && s.count !== null) s.count = Math.max(0, s.count + bonus(`slot.${k}`)) }
    for (const s of limits.slots) {
      if (s.count === null) continue
      const n = gear.worn[s.id]?.length ?? 0
      if (n > s.count) warnings.push(`${s.name}: ${n} worn, but you can only wear ${s.count}`)
    }
    for (const u of gear.loose) { const e = char.inventory.find((x) => x.uid === u)!; warnings.push(`${itemOf(reg, e)?.name}: no slot takes it`) }
    if (limits.side !== null && gear.side.length > limits.side) warnings.push(`${gear.side.length} side arms, but you can only have ${limits.side}`)
  }

  // ---------- 4. resources & notes ----------
  const resources: Computed['resources'] = []
  const notes: Computed['notes'] = [], saveWhen: Computed['saveWhen'] = []
  for (const { effect, source, key, at } of effects) {
    if (!active(effect, source, at)) continue
    if (effect.resource) {
      const baseMax = ev(effect.resource.max, source, at)
      const set = char.resourceMax?.[effect.resource.name]
      resources.push({ ...effect.resource, max: set ?? baseMax, baseMax, source, feature: key ? featureByKey.get(key) : undefined })
    }
    if (effect.note) notes.push({ text: interp(effect.note, at), source })
    for (const kind of ['advantage', 'disadvantage'] as const) {
      const text = effect.saveWhen?.[kind] && filled(effect.saveWhen[kind], at), same = saveWhen.find((x) => x.kind === kind && x.text === text)
      if (same) { if (!same.from.includes(source)) same.from.push(source) } else if (text) saveWhen.push({ kind, text, from: [source] })
    }
  }

  for (const slot of LEVELS) {
    const max = Math.max(0, Math.floor(stat(`slots.${slot}`)))
    if (max) resources.push({ name: slotName(slot), max, baseMax: max, reset: 'long rest', source: 'Spell slots', slot })
  }
  // spells features give: cast with what they say, or the ability picked for the feature that gives them
  const rootOf = (key = '') => features.map((f) => f.key).filter((k) => key === k || key.startsWith(`${k}/`)).sort((a, b) => b.length - a.length)[0] ?? key
  const granted: OwnSpell[] = []
  // what the player picks for a feature's spells, where it doesn't say: the ability, or which of their classes they count for
  const pickFor = (root: string, kind: 'ability' | 'class', options: ChoiceOption[]): string | undefined => {
    if (options.length <= 1) return options[0]?.id
    const key = `${root}/~${kind}`, f = features.find((x) => x.key === root)
    let ch = choices.find((x) => x.key === key)
    if (!ch) {
      ch = { key, choice: { id: `~${kind}`, name: kind === 'ability' ? 'Spellcasting ability' : 'Its spells count as spells of', from: kind === 'ability' ? 'abilities' : 'classes' }, options,
        selected: (char.choices[key] ?? []).filter((x) => options.some((o) => o.id === x)).slice(0, 1), source: f?.source ?? '', feature: f?.feature.name ?? '' }
      choices.push(ch)
    }
    return ch.selected[0]
  }
  const abilityOpts = (ids: string[]): ChoiceOption[] => [...new Set(ids)].flatMap((id) => { const a = reg.rules.abilities.find((x) => x.id === id); return a ? [{ id, name: a.name }] : [] })
  const MENTAL = ['int', 'wis', 'cha']
  const classCasters = casters.filter((x) => x.own && x.id && x.ability)
  for (const { effect, source, key, at } of effects) {
    if (!effect.spells?.length || !active(effect, source, at)) continue
    const root = rootOf(key), picked = effects.find((x) => x.effect.spellAbility && rootOf(x.key) === root && active(x.effect, x.source, x.at))?.effect.spellAbility
    for (const g of effect.spells) {
      if (g.atLevel && (at?.level ?? char.level) < g.atLevel) continue
      // a spell homebrew replaces with one other is that one
      const was = reg.spells[g.spell]?.replacedBy, spell = was?.length === 1 ? was[0] : g.spell, id = `${root}~${spell}`
      if (granted.some((x) => x.id === id)) continue
      // "choose": one of the classes the character has
      const cls = g.cls === 'choose' ? pickFor(root, 'class', taken.map((t) => ({ id: t.id, name: t.cls.name }))) : g.cls
      // without one written: their class's spellcasting ability, picked between several, or any of Int, Wis and Cha without a class
      const asClass = cls ? casters.find((x) => x.own && x.id === cls)?.ability : undefined
      const written = choices.some((c) => c.choice.spellAbility && c.key.startsWith(`${root}/`))
      const ability = g.ability && g.ability !== 'choose' ? g.ability : picked ?? (asClass || written ? undefined
        : pickFor(root, 'ability', abilityOpts(g.ability === 'choose' || !classCasters.length ? MENTAL : classCasters.map((x) => x.ability!))))
      granted.push({ id, spell, from: features.find((f) => f.key === root)?.feature.name ?? source, given: true,
        ...(ability ? { ability } : {}), ...(g.free ? { free: g.free } : {}), ...(g.noSlot ? { noSlot: true } : {}), ...(cls ? { cls } : {}), ...(g.castAt ? { castAt: g.castAt } : {}), ...(g.time ? { time: g.time } : {}), ...(g.range ? { range: g.range } : {}), ...(g.prepared ? { prepared: true } : {}), ...(g.components !== undefined ? { components: g.components } : {}), ...(g.concentration !== undefined ? { concentration: g.concentration } : {}) })
    }
  }
  for (const { id, ...f } of freeUses([...(settings.spells?.list ?? []), ...granted], settings.spells?.edits, reg, stat, (f) => ev(f, 'Spells'))) resources.push({ ...f, baseMax: f.max, spell: id })
  const noSpells = [...new Set([
    ...effects.filter(({ effect, source, at }) => effect.noSpells && active(effect, source, at)).map(({ source }) => source.replace(/^(Condition|Effect): /, '')),
    ...(shape && !shape.rule.spells && !shape.rule.pool ? [shape.spell.name] : []),
    ...(equippedArmor?.armorType && !profs().p.has(`armor.${equippedArmor.armorType}`) ? [`no training with ${equippedArmor.name}`] : []),
  ])]

  const rollMods = (keys: string[]): RollMods => {
    const ks = new Set(keys), out: RollMods = { adv: [], dis: [], bonus: [], autoFail: [] }
    // a roll with proficiency also counts as one of those: check.proficient, save.proficient (attacks carry attack.proficient)
    for (const k of keys) if (/^(skill|tool|save)\./.test(k) && profs().p.has(k)) { ks.add('proficient'); ks.add(k.startsWith('save.') ? 'save.proficient' : 'check.proficient') }
    if (ks.has('attack.proficient')) ks.add('proficient')
    const hit = (list?: string[]) => (list ?? []).some((k) => ks.has(k))
    for (const { effect, source, at } of effects) {
      if (!(effect.advantage || effect.disadvantage || effect.rollBonus || effect.autoFail || effect.d20Is || effect.d20Min || effect.reroll) || !active(effect, source, at)) continue
      if (hit(effect.advantage) && !out.adv.includes(source)) out.adv.push(source)
      if (hit(effect.disadvantage) && !out.dis.includes(source)) out.dis.push(source)
      const is = Object.entries(effect.d20Is ?? {}).find(([k]) => ks.has(k))
      if (is) out.is = { n: is[1], source }
      for (const [field, list] of [['min', effect.d20Min], ['reroll', effect.reroll]] as const) for (const [k, f] of Object.entries(list ?? {})) {
        if (!ks.has(k)) continue
        const n = ev(f, source, at)
        if (n > 0 && n > (out[field]?.n ?? 0)) out[field] = { n, source }
      }
      if (hit(effect.autoFail) && !out.autoFail.includes(source)) out.autoFail.push(source)
      for (const [k, f] of Object.entries(effect.rollBonus ?? {})) {
        if (!ks.has(k)) continue
        const s = String(f).trim()
        if (/\d*d\d/.test(s)) out.bonus.push({ expr: s, source })
        else { const n = ev(s, source, at); if (n) out.bonus.push({ expr: String(n), source }) }
      }
    }
    return out
  }
  const damageDice = (expr: string, keys: string[], main?: string) => {
    const rules: { kind: 'min' | 'reroll'; key: string; n: number }[] = []
    for (const { effect, source, at } of effects) {
      if (!(effect.d20Min || effect.reroll) || !active(effect, source, at)) continue
      for (const [kind, list] of [['min', effect.d20Min], ['reroll', effect.reroll]] as const) for (const [k, f] of Object.entries(list ?? {})) if (k === 'damage' || k.startsWith('damage.')) rules.push({ kind, key: k, n: ev(f, source, at) })
    }
    if (!rules.length) return expr
    const ks = new Set(['damage', ...keys])
    return withDieRules(expr, (type) => {
      const out: { min?: number; reroll?: number } = {}
      for (const r of rules) {
        const t = r.key.slice(7)
        if (!(DAMAGE_TYPES.includes(t) ? t === type?.toLowerCase() : ks.has(r.key)) || r.n <= 0) continue
        if (r.n > (out[r.kind] ?? 0)) out[r.kind] = r.n
      }
      return out
    }, main)
  }

  // touch the common stats so errors surface
  ;['ac', 'hp', 'initiative', 'speed', 'prof'].forEach(stat)

  const evalAt = (at?: Record<string, number>) => ({ interp: (t: string) => interp(t, at), evalF: (f: string | number) => ev(f, 'display', at), explainF: (f: string | number) => addsUp(explainFormula(f, namesOf(at)), ev(f, 'display', at)), requiresOk: (f?: string | number) => requiresOk(f, at) })
  const acKind: Computed['acKind'] = char.statAdjust?.override?.ac != null ? 'other' : equippedArmor ? 'armor' : 'natural'
  const out: Computed = {
    vars, stat, explain, features, choices, effects, proficiencies: p, expertise: profs().x, half: profs().h,
    profSources: (k) => profs().src.get(k) ?? [],
    conditions: [...condWhy.entries()].map(([id, why]) => ({ id, manual: why.includes('manual'), from: why.filter((w) => w !== 'manual') })),
    activeEffects: activeEffectIds(),
    keptBy: (id: string) => effects.filter(({ effect, source, at }) => effect.keeps?.some((k) => isEffect(id, k)) && active(effect, source, at)).map((x) => x.source),
    defenses: (() => {
      const map = new Map<string, string[]>()
      for (const { effect, source, at } of effects) {
        if (!effect.defense || !active(effect, source, at)) continue
        for (const d of effect.defense) map.set(d, [...(map.get(d) ?? []), source])
      }
      const removed = new Set(char.defenses?.remove ?? [])
      const list = [...map.entries()].map(([key, sources]) => ({ key, sources, manual: false, suppressed: removed.has(key) }))
      for (const k of char.defenses?.add ?? []) if (!map.has(k)) list.push({ key: k, sources: [], manual: true, suppressed: false })
      return list
    })(),
    profLevel: (k) => (profs().x.has(k) ? 'expertise' : profs().p.has(k) ? 'prof' : halfOn(k) ? 'half' : 'none'),
    skills: allSkills.map((s) => ({ id: s.id, name: s.name, abilities: skillAbilities(s.id), ability: skillAbility(s.id), custom: 'custom' in s,
      uses: (s as SkillDef).uses, see: (s as SkillDef).see })),
    attacks, resources, notes, saveWhen, casters, spellAbility: spellAbility(), noSpells, granted,
    riders: effects.filter(({ effect, source, at }) => effect.rider && active(effect, source, at)).map(({ effect, source, at }) => ({ ...effect.rider!, add: effect.rider!.add && `${interp(effect.rider!.add, at)}${effect.rider!.type && effect.rider!.to !== 'attack' ? ` ${effect.rider!.type}` : ''}`, note: effect.rider!.note && interp(effect.rider!.note, at), source })),
    rollHelp: effects.filter(({ effect, source, at }) => effect.rollHelp && active(effect, source, at)).map(({ effect, source, at }) => {
      const h = effect.rollHelp!
      return { ...h, name: h.name ?? source.split(': ').at(-1)!, add: h.add === undefined ? undefined : interp(String(h.add), at), source }
    }),
    lessDamage: effects.filter(({ effect, source, at }) => effect.lessDamage && active(effect, source, at)).map(({ effect, source, at }) => {
      const l = effect.lessDamage!
      return { ...l, name: l.name ?? source.split(': ').at(-1)!, reduce: l.reduce === undefined ? undefined : interp(String(l.reduce), at), note: l.note && interp(l.note, at), source }
    }),
    doubleHitDice: effects.some(({ effect, source, at }) => effect.doubleHitDice && active(effect, source, at)),
    deathSaveAgain: effects.some(({ effect, source, at }) => effect.deathSaveAgain && active(effect, source, at)),
    deathSaveMin: Math.max(0, ...effects.map(({ effect, source, at }) => (effect.deathSaveMin && active(effect, source, at) ? effect.deathSaveMin : 0))),
    maxHitDice: effects.some(({ effect, source, at }) => effect.maxHitDice && active(effect, source, at)),
    economy: [
      ...(['action', 'bonus', 'reaction'] as const).flatMap((k) => {
        const n = Math.max(0, char.economyBase?.[k] ?? (() => { const f = `${k === 'action' ? 'actions' : k === 'bonus' ? 'bonusActions' : 'reactions'}PerTurn`; return formula(f).f === undefined ? finalize(f, 1) : stat(f) })())
        return Array.from({ length: n }, (_, i) => ({ id: i ? `${k}${i + 1}` : k, kind: k }))
      }),
      ...effects.filter(({ effect, source, at }) => effect.extraAction && active(effect, source, at)).map(({ effect, source }) => ({ id: `extra:${source}`, kind: effect.extraAction!.kind, source, note: effect.extraAction!.note, attacks: effect.extraAction!.attacks })),
    ],
    economyBlocked: (() => {
      const out: Partial<Record<'action' | 'bonus' | 'reaction', string[]>> = {}
      for (const { effect, source, at } of effects) if (effect.noActions && active(effect, source, at)) for (const k of effect.noActions) out[k] = [...(out[k] ?? []), source.replace(/^(Condition|Effect): /, '')]
      return out
    })(),
    attacksPerAction: shape && !shape.rule.pool ? multiattack(shape.block) : formula('attacksPerAction').f === undefined ? Math.max(1, finalize('attacksPerAction', 1)) : Math.max(1, stat('attacksPerAction')),
    shape, actions: (shape && !shape.rule.pool ? [] : features).filter((f) => f.feature.action).map((f) => ({ feature: f, type: f.feature.action!, resource: resources.find((r) => r.feature?.key === f.key) })), rollMods, damageDice, advStacking: settings.options.advStacking === true, warnings, ...evalAt(), at: (key) => { const at = atOf(key); return at ? { ...out, ...evalAt(at) } : out }, scaled, adjusted, units,
    acKind, acColor: settings.armorColors[acKind] ?? ARMOR_COLORS[acKind],
    speedColors: Object.fromEntries(Object.keys(SPEED_COLORS).map((k) => [k, settings.speedColors[k] ?? SPEED_COLORS[k]])),
    colors: Object.fromEntries(reg.rules.abilities.map((a) => [a.id, settings.abilityColors[a.id] ?? a.color ?? '#9aa0ab'])),
    baseStat: (n) => { vars(n); return baseMemo.get(n) ?? 0 },
    contributions: (stat) => effects
      .filter(({ effect, source, at }) => effect.add && stat in effect.add && active(effect, source, at))
      .map(({ effect, source, key, at }) => ({ source, amount: ev(effect.add![stat], source, at), group: groupOf(key, source), label: source.split(': ').at(-1)! })), errors: [...new Set(errors)], equippedArmor, equippedShield,
    gear: limits && gear && { ...gear, limits, freeDrawing: settings.options.freeDrawing === true }, powers,
    attunement, sameNamed,
    somaticHandsFull: effects.filter(({ effect, source, at }) => effect.somaticHandsFull && active(effect, source, at)).map((x) => x.source),
  }
  // what they have is still theirs, even while it can't be used
  if (ownComp) Object.assign(out, { warnings: ownComp.warnings, resources: ownComp.resources, gear: ownComp.gear, sameNamed: ownComp.sameNamed })
  return out
}

/** Conditions to keep (as manual) when `id` ends: its `remains` list, e.g. Prone after Unconscious. */
export function endCondition(reg: Registry, conds: string[] | undefined, id: string): string[] {
  const on = (conds ?? []).map((x) => x.replace(/^condition:/, '')).filter((x) => x !== id)
  for (const r of reg.rules.conditionRules?.[id]?.remains ?? []) if (!on.includes(r)) on.push(r)
  return on
}
