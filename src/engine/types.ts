import type { DiceLook } from './diceLook'
import type { SheetLayout } from './sheetLayout'
import type { Dur } from './timed'
import type { CurrencyDef, CurrencyLook } from './coins'
// Content formats. Every content file (YAML or JSON) is one of these shapes.
// See content/README.md for the authoring guide.

export type Formula = string | number

export type ProfLevel = 'none' | 'half' | 'prof' | 'expertise'

/** A single mechanical effect. All keys are optional and combine. */
export interface Effect {
  /** On an item that requires attunement: this effect works even while you aren't attuned. */
  withoutAttunement?: boolean
  /** On an item: only while its pool with this id has any left. */
  needs?: string
  /** On an item: also works while it's only carried, as with "while it's on your person" (a Luckstone). */
  carried?: boolean
  /** On a book that has to be studied (`study`): only once it has been. */
  studied?: boolean
  /** While these items (ids) are in use too, the score they give is `add` higher, up to `max` (Hammer of Thunderbolts) */
  strengthens?: { items: string[]; stat: string; add: number; max: number }
  /** Hit Points it gives back as time passes, every so many seconds, while you have at least 1 */
  regains?: { dice: string; every: number }
  /** Temporary Hit Points it gives at each dawn (Sun card) */
  dawnTemp?: number
  /** Temporary Hit Points it gives each dawn, as a Short or Long Rest ends, as each of your turns starts, or once as the effect it's in starts */
  tempHp?: { amount: Formula; on: TempOn }
  /** a failed Death Saving Throw is rolled again. Being healed ends the effect */
  deathSaveAgain?: boolean
  /** Death Saving Throws come up as at least this much */
  deathSaveMin?: number
  /** Hit Point Dice you spend heal twice as much */
  doubleHitDice?: boolean
  /** Only applies when this formula is truthy, e.g. "armored", "!shield", "level >= 5". */
  when?: Formula
  /** Add to any stat, e.g. { ac: 1, "skill.stealth": "prof" , "score.str": 2 } */
  add?: Record<string, Formula>
  /** Force a stat to a value (applied after all adds; highest set wins). */
  set?: Record<string, Formula>
  /** Raise a stat to at least this value (e.g. a belt that makes Strength 21). */
  atLeast?: Record<string, Formula>
  /** caps a stat, e.g. { speed: 5 } */
  atMost?: Record<string, Formula>
  /** changes a stat by a percentage of itself, rounded to the nearest 5 (speeds), e.g. { speed: -25 } */
  scale?: Record<string, Formula>
  /** multiplies a stat, after what adds to it: { speed: 1.5 }, or { speed: { by: 1.25, round: up } }. Rounds down unless it says; speeds to 5 ft */
  multiply?: Record<string, Formula | { by: Formula; round?: 'down' | 'nearest' | 'up' }>
  /** replaces a stat's base, before what adds to it (highest wins): { speed: 60 } and Longstrider still adds 10 ft */
  setBase?: Record<string, Formula>
  /** Grant proficiency, e.g. ["skill.athletics", "save.wis", "armor.heavy", "weapon.martial", "tool.thieves"] */
  proficiency?: string[]
  /** Double proficiency bonus on these skills. */
  expertise?: string[]
  /** Dice added to the damage of some attacks: `to` damage, damage.melee, damage.ranged, damage.<weapon id, kind or property>, damage.unarmed or damage.natural */
  dice?: { to: string; dice: string; type?: string }
  /** What goes for some spells (by spell level, the ability cast with, the class, or one spell): more damage (a number or dice), attack, DC or range, or a casting time */
  spellBonus?: { to: 'damage' | 'attack' | 'dc' | 'range' | 'time'; /** what it does with `add`: adds it (the default), multiplies by it, sets the base to it, or sets it */ how?: 'multiply' | 'setBase' | 'set'; add?: Formula; set?: string; type?: string; levels?: number[]; ability?: string; class?: string; spell?: string }
  /** Half proficiency bonus (rounded down) on these, unless proficient; `*checks` is every ability check without it */
  halfProficiency?: string[]
  /** Proficiency in these; Expertise instead in any the character is already proficient in from elsewhere */
  proficiencyOrExpertise?: string[]
  /** Half proficiency bonus on every ability check that doesn't already add it: skills, tools, plain checks and Initiative (Jack of All Trades) */
  halfOnChecks?: boolean
  /** Alternative unarmored AC formula; the best one is used (e.g. barbarian "10 + dex + con"). */
  unarmoredAC?: Formula
  /** Somatic components can be done with weapons or a Shield in every hand (War Caster) */
  somaticHandsFull?: boolean
  /** Replace a rule formula from rules.yaml entirely, e.g. { proficiencyBonus: "1 + ceil(level / 3)" } */
  override?: Record<string, Formula>
  /** A limited-use resource tracked on the sheet. */
  resource?: { name: string; max: Formula; reset?: string }
  /** Changes your Unarmed Strikes, e.g. { damage: 1d8, damageType: slashing } */
  unarmed?: { damage?: string; damageType?: string }
  /** Dice every hit of yours deals on top, with a weapon and an Unarmed Strike alike or only one of them; without a type, the attack's own. */
  hitDice?: { dice: string; type?: string; only?: 'weapon' | 'melee' | 'unarmed' }
  /** Hit Point Dice you spend heal as much as they can (Potion of Vitality) */
  maxHitDice?: boolean
  /** Effects (rules.yaml ids) that can't change your Speed, e.g. [encumbered, overCapacity] */
  keepsSpeed?: string[]
  /** You can't cast spells while it's on (Raging). */
  noSpells?: boolean
  /** An extra attack shown in the attack list. */
  attack?: AttackDef
  /** At the start of each of your turns: Hit Points you regain (`atZero`: only at 0), and Temporary Hit Points you get */
  eachTurn?: { heal?: Formula; atZero?: boolean; temp?: Formula }
  /** When you would drop to 0 Hit Points you drop to 1 instead, and the effect ends (Death Ward) */
  wards?: boolean
  /** Spells it gives, on the character's Spells tab without being added (Magic Initiate, Fey Touched) */
  spells?: GrantSpell[]
  /** the spells the same feature gives are cast with this ability (picked with a choice of `spellAbility: true`) */
  spellAbility?: string
  /** Free-text note shown on the sheet (e.g. "Advantage on saves vs. poison"). */
  note?: string
  /** Effects that don't end on their `endsOn` events while this is active, e.g. keeps: [hidden] lets you attack and stay hidden. */
  keeps?: string[]
  /** An extra action, Bonus Action or Reaction this turn (Haste, Action Surge); note says what it can be used for. */
  extraAction?: { kind: 'action' | 'bonus' | 'reaction'; note?: string; attacks?: number }
  /** you can't take these while it's on (Incapacitated: all three) */
  noActions?: ('action' | 'bonus' | 'reaction')[]
  /**
   * Something you can add to an attack in the attack menu (maneuvers, Sneak Attack, later Smites).
   * when: before = decide before rolling; hit = after you hit (adds to damage); miss = after you miss (adds to the attack roll)
   * add: dice/number to add; resource: spends one use; oncePerTurn; weapons: only with weapons that have one of these properties (or 'ranged')
   */
  rider?: { name: string; when: 'before' | 'hit' | 'miss'; add?: string; /** the damage type of what it adds */ type?: string; to?: 'damage' | 'attack'; resource?: string; oncePerTurn?: boolean; weapons?: string[]; ability?: string; note?: string; /** what using it takes: a Bonus Action, a Reaction */ takes?: 'action' | 'bonus' | 'reaction' }
  /**
   * Something that lowers damage you take, offered in the damage menu (Evasion, Uncanny Dodge, Parry).
   * from: only an attack's or a save's damage; save: only these saves; types: only these damage types
   * evasion: a success on a save for half takes none, a failure half (on without asking); halve: half the damage;
   * reduce: dice or a number off it, may hold {formula}. reaction / resource: what using it spends.
   */
  lessDamage?: { name?: string; from?: 'attack' | 'save'; save?: string[]; types?: string[]; /** only magical damage, or only damage that isn't */ magic?: 'magical' | 'nonmagical'; evasion?: boolean; halve?: boolean; reduce?: string; reaction?: boolean; resource?: string; note?: string }
  /**
   * Something that can change a D20 Test of yours, offered where the roll is made (Tactical Mind). on: the rolls it works on, as for `advantage`.
   * ability: make a skill check with this ability instead, chosen before the roll. After it: reroll the d20 and/or add dice or a number, may hold {formula}.
   * failed: only once the roll has failed; resource: what using it spends, and keepIfFailed: not if the roll still fails.
   */
  rollHelp?: { name?: string; on: string[]; ability?: string; reroll?: boolean; /** turn the d20 into this. only: just one that came up as that */ d20?: number; only?: number; /** the power of the item's that this spends */ power?: string; add?: string; failed?: boolean; resource?: string; keepIfFailed?: boolean }
  /** Defenses: resist.<damage>, immune.<damage>, vulnerable.<damage>, conditionImmune.<condition>. <damage> can be `all`; `.magical` or `.nonmagical` after it limits it to that damage. */
  defense?: string[]
  /**
   * Advantage / Disadvantage on your own D20 Tests, applied when you roll on the sheet. Keys:
   * d20 (every D20 Test), check, check.<ability>, skill.<id>, tool.<id>, initiative,
   * save, save.<ability>, deathSave, attack, attack.melee, attack.ranged
   */
  advantage?: string[]
  disadvantage?: string[]
  /**
   * Advantage or Disadvantage on saves against only some things, which the sheet can't know when it rolls: listed under
   * Saving throws. What they're for, after "Advantage": "against spells". May hold {formula}.
   */
  saveWhen?: { advantage?: string; disadvantage?: string }
  /** Extra dice or numbers on those rolls (same keys), e.g. { attack: "1d4", save: "1d4" } or { d20: "-2 * exhaustion" } */
  rollBonus?: Record<string, Formula>
  /** The d20 of these rolls counts as this, and nothing changes it: { initiative: 1 } */
  d20Is?: Record<string, number>
  /** The d20 of these rolls counts as at least this: Reliable Talent's `{ check.proficient: 10 }` */
  d20Min?: Record<string, Formula>
  /** The d20 of these rolls is rolled again, once, at or below this: Halfling Luck's `{ d20: 1 }` */
  reroll?: Record<string, Formula>
  /** Rolls that fail automatically (same keys), e.g. [save.str, save.dex] while Paralyzed */
  autoFail?: string[]
}

export interface AttackDef {
  name: string
  /** a natural weapon (claws, bite, horns): takes what goes for natural attacks */
  natural?: boolean
  /** Ability used for to-hit/damage: str | dex | ... or a formula. Defaults to str. */
  ability?: string
  /** Extra to-hit beyond ability + proficiency. */
  toHit?: Formula
  /** Set false to skip proficiency. Default true. */
  proficient?: boolean
  /** Dice; may contain {formula} parts, e.g. "{ceil(level / 2)}d6" */
  damage?: string
  damageType?: string
  /** No attack roll, only damage (e.g. Sneak Attack). */
  damageOnly?: boolean
  /** Add ability modifier to damage. Default true. */
  addAbilityToDamage?: boolean
  range?: string
  notes?: string
  /** weapon: a weapon's numbers; spell: the spell attack bonus and spell save DC; general: neither */
  /** its damage counts as magical, though it isn't a spell */
  magical?: boolean
  kind?: 'weapon' | 'spell' | 'general'
  /** a saving throw instead of an attack roll. dc: a formula; without one, the spell save DC (spell) or 8 + Proficiency Bonus + the ability's modifier */
  save?: { ability: string; dc?: Formula; half?: boolean }
  /** what else happens, in words */
  onHit?: string
  onMiss?: string
  onFail?: string
  onSave?: string
  /** conditions a hit or a failed save gives */
  conditions?: string[]
  longRange?: string
  /** an area: a cone, cube, cylinder, emanation, line or sphere of this many feet */
  area?: { shape: string; size: number }
  /** uses the Martial Arts die and Strength or Dexterity, whichever is better, as a Monk's Unarmed Strike */
  martialArts?: boolean
  /** more damage: each adds to the one before, or with `or`, starts another choice ("1d6 fire + 1d8 cold", or "2d6 acid") */
  more?: { damage: string; damageType?: string; or?: boolean }[]
  /** a saving throw the creature it hits makes, and what failing it does */
  after?: { save: { ability: string; dc?: Formula }; conditions?: string[]; applies?: string; onFail?: string }
}

export interface ChoiceOption {
  id?: string
  name: string
  /** Only offered when this formula is true, e.g. "option.feats" */
  requires?: Formula
  description?: string
  effects?: Effect[]
  /** Pull in a feat's features by id. */
  feat?: string
  /** Pull in an option's features, from a list (OptionDef), by id. */
  option?: string
  /** Its item is switched off under Sources. */
  switchedOff?: boolean
  /** Nested choices revealed when this option is picked. */
  choices?: Choice[]
  /** shorter words for the sheet */
  short?: string
  /** a prerequisite, as a feat's: the words, and the check (unmet ones warn, and can be taken anyway) */
  prerequisite?: string
  prerequisiteCheck?: string
  /** features it gives when picked, each of which can be an action */
  features?: Feature[]
}

export interface Choice {
  id: string
  name?: string
  /** its own words, and shorter ones for the sheet */
  description?: string
  short?: string
  /** How many to pick. Default 1. */
  choose?: number
  /** Picks unlocked by level, one level for each: [1, 1, 1, 8, 8, 8] is 3 at level 1 and 3 more at 8. Replaces `choose`. */
  levels?: number[]
  /** what those levels count: levels in this class (the default under a class or subclass) or character level (elsewhere) */
  levelsBy?: 'class' | 'character'
  /** Allow picking the same option more than once (e.g. +1 to the same ability twice). */
  allowDuplicates?: boolean
  /** Explicit option list... */
  options?: ChoiceOption[]
  /** ...or a generated list: skills | abilities | feats | <any item tag> */
  from?: 'skills' | 'abilities' | 'feats' | 'languages' | string
  /** Restrict generated list to these ids. */
  filter?: string[]
  /** For from: abilities — how much to add per pick. Default 1. */
  amount?: number
  /** For from: abilities — the change to show, when the feature's effects add the rest (every score +1, this one −1 more: −0... shown as its total). */
  shownAmount?: number
  /** For from: feats — only feats in this category (or any of these categories). */
  category?: string | string[]
  /** feats taken here don't need the DM's permission their prerequisite asks for (an Epic Boon at level 19) */
  skipsDm?: boolean
  /** a pick can be swapped for another only after a Long Rest, or when the character gains a level */
  swap?: 'long' | 'level'
  /** worked out: `choose: 0` was written, as many as they like */
  unlimited?: boolean
  /** For from: spells — of these levels (0 = cantrips), schools, and class lists; and how the picked spells are cast */
  level?: number | number[]
  school?: string | string[]
  lists?: string[]
  spell?: Omit<GrantSpell, 'spell'>
  /** and these, as the spell search has them: tag, type (of damage), attack, save, time, keep (concentration, ritual), condition */
  facets?: Partial<Record<'tag' | 'type' | 'attack' | 'save' | 'time' | 'keep' | 'condition', string[]>>
  /** no higher than this level: a formula, "max(1, int)" */
  maxLevel?: Formula
  /** For from: abilities — the pick is the ability its feature's spells are cast with, not an increase */
  spellAbility?: boolean
  /** For from: options — the list it picks from ("fighting_style"), and */
  list?: string
  /** ...not these options, by id; only options with one of these tags; */
  exclude?: string[]
  /** For from: skills, tools or languages, with `filter`: those are given, but one the character already has from elsewhere is swapped for one they choose */
  ifHave?: 'another'
  tags?: string[]
  /** ...and who it picks as, for options that say who can take them ("class:fighter"): by default, what gives the choice */
  as?: string | string[]
  /** For from: skills — grant proficiency (default) or expertise. */
  grant?: 'proficiency' | 'expertise'
}

/** Something an action or feature does to other creatures in the campaign, on their own sheets. */
export interface TargetUse {
  /** what this way of using it is called, when there's more than one ("Assist an ability check") */
  label?: string
  /** instead of choosing anyone: an effect that goes on yourself (Help distracting an enemy, who has no sheet) */
  applies?: string
  /** an effect they get (rules.yaml effects id), or a condition */
  effect?: string
  condition?: string
  /** the skill or tool the effect is about has to be one the user is proficient with (Help) */
  proficient?: boolean
  /** Hit Points or Temporary Hit Points they get: a number or dice, with {formulas} */
  heal?: string | number
  temp?: string | number
  /** how many it reaches (default 1), and whether you can be one of them */
  targets?: Formula
  self?: boolean
  /** you concentrate on it, and it ends for them when you stop */
  concentration?: boolean
  /** how long the effect lasts, in rounds (default: as the effect says) */
  rounds?: Formula
  /** sides of the die the effect gives (Bardic Inspiration) */
  die?: Formula
}

/** How one feature changes the text of another. With only `feature`, its own short text is added to the other's. */
export interface Improvement {
  feature: string
  /** the improved feature's short text from now on */
  short?: string
  /** added after the improved feature's short text */
  adds?: string
  /** the improved feature's whole description from now on; without it, this feature's own is added under its name */
  description?: string
}

/** A number of a feature's own that changes as you level (Rage Damage 2, then 3 at 9th): `scale.<id>` in that feature's formulas only.
 * `values` by level, the highest reached counts. It counts levels in the class for a class's features unless `by: character`. */
export type TempOn = 'dawn' | 'short' | 'long' | 'turn' | 'start'

export interface ScaleValue { id?: string; name: string; values: Record<number, number>; by?: 'class' | 'character' }

export interface Feature {
  id?: string
  name: string
  level?: number
  /** numbers of its own that change as you level */
  scales?: ScaleValue[]
  description?: string
  /** What matters when using it, without flavour or what it gains later: shown on the sheet and in tooltips, with the whole description in its side panel. */
  short?: string
  /** It improves another feature, by name or id, and is shown in that one's text while the character has it. */
  improves?: string | Improvement | (string | Improvement)[]
  effects?: Effect[]
  /** an effect of its own, which using it switches on: its modifiers, and how long it lasts */
  effect?: Omit<EffectDef, 'id' | 'name'> & { name?: string }
  choices?: Choice[]
  /** Classes: only for a character who starts in this class, not one who multiclasses into it (its starting proficiencies). */
  startingOnly?: boolean
  /** a character's own: the card it's from, as the id its effect would have. What's left to use of it is counted under that. */
  card?: string
  /** Hide from the feature list (pure mechanics). */
  hidden?: boolean
  /** Shown under Actions on the sheet: what it takes to use it. 'other' = used as part of something else (e.g. Reckless Attack). */
  action?: 'action' | 'bonus' | 'reaction' | 'other'
  /** an effect that using it switches on (spending one of its uses), e.g. Rage → raging */
  applies?: string
  /** what using it does to other creatures: using it asks who */
  target?: TargetUse | TargetUse[]
  /** actions it lets you take with this kind of action, by name: [Dash, Disengage, Hide] for Cunning Action */
  takes?: string[]
  /** Temporary Hit Points gained when it's used this way */
  tempHp?: Formula
  /** a Use button that rolls this (and heals by it with heal: true), spending a use of `resource` (another feature's, e.g. Tactical Mind → Second Wind) or the feature's own */
  use?: { roll?: string; heal?: boolean; resource?: string; label?: string }
  /** When this happens the sheet offers to use it: 'drop-to-0' = reduced to 0 HP but not killed outright; setHp = HP you end on instead */
  trigger?: { on: 'drop-to-0' | 'use' | ReactionOn; setHp?: number; of?: string; /** damage of these types only */ types?: string[]; /** only magical damage, or only damage that isn't */ magic?: 'magical' | 'nonmagical' }
  /** Only granted when this formula is true, e.g. "option.feats" */
  requires?: Formula
  /** Page in the source book (the book comes from the class/species/etc.). */
  page?: number | string
  /** Online reader location; defaults to the parent's page plus "#Level<N><Name>" for class features. */
  link?: string
}

/** One starting-equipment option (A, B, C…). Items are names from the item catalog, optionally with a count: "8 Javelin". */
export interface StartingOption { label: string; items?: (string | { item: string; qty?: number })[]; gold?: number; description?: string }

export interface ClassDef {
  kind?: 'class'
  id: string
  name: string
  description?: string
  /** the book's class table: extra column names, and rows of [level, features, ...column values] */
  featureTable?: { columns: string[]; rows: (string | number)[][] }
  hitDie: number
  savingThrows?: string[]
  /** Multiclassing. `abilities`: its primary abilities, one group for each it takes: [[str, dex]] is either, [[dex], [wis]] both.
   * `features`: what it gives in place of the ones marked startingOnly when it isn't the first class. */
  multiclass?: { abilities?: string[][]; features?: Feature[] }
  /** the ability it casts spells with */
  spellcasting?: string
  /** kinds of Spellcasting Focus its spells can use, besides those that work for the class anyway: ids of rules.yaml focuses */
  spellFocus?: string[]
  /** Level at which a subclass is chosen. */
  subclassLevel?: number
  subclassLabel?: string
  features: Feature[]
  source?: string
  /** Switched off under Sources: characters that have it keep it, but it isn't offered. */
  switchedOff?: boolean
  /** homebrew: this hides the entry with this id, which it stands in for everywhere */
  replaces?: string
  /** homebrew: offered wherever the entry with this id is, as a choice with it */
  alongside?: string
  /** filled in when loading: what replaces this, and what is offered with it */
  replacedBy?: string[]
  alongsideBy?: string[]
  /** homebrew it can't be used without, as `kind:id` (`spell:frost_ray`) */
  needsHomebrew?: string[]
  /** books it can't be used without, by name: switched off while one is */
  needsBooks?: string[]
  /** filled in when loading: what it needs that's missing or switched off, which switches it off too */
  unmet?: string[]
  /** Source book name, shown in Settings so it can be switched off. */
  book?: string
  /** Page in the source book. */
  page?: number | string
  /** Where this is in the book's online reader, relative to the book url, e.g. character-classes#Fighter */
  link?: string
  startingEquipment?: StartingOption[]
}

export interface SubclassDef {
  kind?: 'subclass'
  id: string
  name: string
  /** Parent class id. Inferred from the folder when loaded from content/classes/<class>/. */
  class: string
  description?: string
  /** the ability it casts spells with, when the class itself has no spells (Eldritch Knight: int) */
  spellcasting?: string
  /** kinds of Spellcasting Focus it lets the class's spells use (Eldritch Knight: arcane) */
  spellFocus?: string[]
  features: Feature[]
  source?: string
  /** Switched off under Sources: characters that have it keep it, but it isn't offered. */
  switchedOff?: boolean
  /** homebrew: this hides the entry with this id, which it stands in for everywhere */
  replaces?: string
  /** homebrew: offered wherever the entry with this id is, as a choice with it */
  alongside?: string
  /** filled in when loading: what replaces this, and what is offered with it */
  replacedBy?: string[]
  alongsideBy?: string[]
  /** homebrew it can't be used without, as `kind:id` (`spell:frost_ray`) */
  needsHomebrew?: string[]
  /** books it can't be used without, by name: switched off while one is */
  needsBooks?: string[]
  /** filled in when loading: what it needs that's missing or switched off, which switches it off too */
  unmet?: string[]
  /** Source book name, shown in Settings so it can be switched off. */
  book?: string
  /** Page in the source book. */
  page?: number | string
  /** Where this is in the book's online reader, relative to the book url, e.g. character-classes#Fighter */
  link?: string
}

/** For the random name button. A plain list is first names only. */
export type SpeciesNames = { first?: string[]; last?: string[] } | string[]

export interface SpeciesDef {
  kind?: 'species'
  id: string
  name: string
  description?: string
  /** Longer lore, shown in the Details section. Separate paragraphs with a blank line. */
  lore?: string
  /** Free-form facts shown in the Details section, e.g. { Lifespan: About 350 years, Height: ... } */
  details?: Record<string, string>
  /** Default Humanoid. */
  creatureType?: string
  speed?: number
  /** Other speeds, e.g. { fly: 30, swim: "speed" } (formulas; "speed" = equal to your Speed). */
  speeds?: Record<string, Formula>
  /** Senses in feet, e.g. { darkvision: 60 } (else read from details.Darkvision). */
  senses?: Record<string, Formula>
  size?: string
  /** Extra size text, e.g. "about 4–5 feet tall" */
  sizeNote?: string
  /** Names the random name button can give a new character of this species. */
  names?: SpeciesNames
  /** Languages this species always knows (2024 species grant none; older and homebrew ones often do). */
  languages?: string[]
  /** words to sort and find it by */
  tags?: string[]
  features: Feature[]
  source?: string
  /** Switched off under Sources: characters that have it keep it, but it isn't offered. */
  switchedOff?: boolean
  /** homebrew: this hides the entry with this id, which it stands in for everywhere */
  replaces?: string
  /** homebrew: offered wherever the entry with this id is, as a choice with it */
  alongside?: string
  /** filled in when loading: what replaces this, and what is offered with it */
  replacedBy?: string[]
  alongsideBy?: string[]
  /** homebrew it can't be used without, as `kind:id` (`spell:frost_ray`) */
  needsHomebrew?: string[]
  /** books it can't be used without, by name: switched off while one is */
  needsBooks?: string[]
  /** filled in when loading: what it needs that's missing or switched off, which switches it off too */
  unmet?: string[]
  /** Source book name, shown in Settings so it can be switched off. */
  book?: string
  /** Page in the source book. */
  page?: number | string
  /** Where this is in the book's online reader, relative to the book url, e.g. character-classes#Fighter */
  link?: string
}

export interface BackgroundDef {
  kind?: 'background'
  id: string
  name: string
  description?: string
  startingEquipment?: StartingOption[]
  /** Suggestion tables for the personal characteristics, e.g. { traits: [...], ideals: [...], bonds: [...], flaws: [...] } */
  personality?: Partial<Record<'traits' | 'ideals' | 'bonds' | 'flaws', string[]>>
  /** words it's found by, shown on its card */
  tags?: string[]
  features: Feature[]
  source?: string
  /** Switched off under Sources: characters that have it keep it, but it isn't offered. */
  switchedOff?: boolean
  /** homebrew: this hides the entry with this id, which it stands in for everywhere */
  replaces?: string
  /** homebrew: offered wherever the entry with this id is, as a choice with it */
  alongside?: string
  /** filled in when loading: what replaces this, and what is offered with it */
  replacedBy?: string[]
  alongsideBy?: string[]
  /** homebrew it can't be used without, as `kind:id` (`spell:frost_ray`) */
  needsHomebrew?: string[]
  /** books it can't be used without, by name: switched off while one is */
  needsBooks?: string[]
  /** filled in when loading: what it needs that's missing or switched off, which switches it off too */
  unmet?: string[]
  /** Source book name, shown in Settings so it can be switched off. */
  book?: string
  /** Page in the source book. */
  page?: number | string
  /** Where this is in the book's online reader, relative to the book url, e.g. character-classes#Fighter */
  link?: string
}

/** One of a list of options features pick from: a fighting style, a maneuver, an invocation (content/options). Like a feat, it has features. */
export interface OptionDef extends Omit<FeatDef, 'kind'> {
  kind?: 'option'
  /** the list it's in: its name as written ("Fighting Style"); once loaded, the list's id (fighting_style) */
  list: string
  /** filled in when loading: the list's name */
  listName?: string
  /** who can take it, when not everything with the list can: "class:paladin", "subclass:battle_master", "feat:fighting_initiate", "species:elf", "bg:soldier". A subclass counts as its class too. */
  for?: string[]
}

export interface FeatDef {
  kind?: 'feat'
  id: string
  name: string
  /** origin | general | epic_boon | racial | any homebrew category */
  category?: string
  /** Extra labels shown on the feat, e.g. [racial, dwarf] */
  tags?: string[]
  /** Shown to the player, e.g. "Level 4+, Strength 13+" */
  prerequisite?: string
  /** Formula checked against the character, e.g. "level >= 4 && score.str >= 13" */
  prerequisiteCheck?: Formula
  /** the prerequisite as parts, from which the two above are made when they're not given (engine/prereq.ts) */
  requires?: import('./prereq').Requires
  /** the check with the DM's permission taken as given: when it's true but prerequisiteCheck isn't, only the DM is missing */
  prerequisiteDm?: Formula
  description?: string
  /** see Feature.short */
  short?: string
  repeatable?: boolean
  /** taken more than once, each time's choices must be different ones (an ability score, a skill…) */
  differentChoices?: boolean
  features: Feature[]
  source?: string
  /** Switched off under Sources: characters that have it keep it, but it isn't offered. */
  switchedOff?: boolean
  /** homebrew: this hides the entry with this id, which it stands in for everywhere */
  replaces?: string
  /** homebrew: offered wherever the entry with this id is, as a choice with it */
  alongside?: string
  /** filled in when loading: what replaces this, and what is offered with it */
  replacedBy?: string[]
  alongsideBy?: string[]
  /** homebrew it can't be used without, as `kind:id` (`spell:frost_ray`) */
  needsHomebrew?: string[]
  /** books it can't be used without, by name: switched off while one is */
  needsBooks?: string[]
  /** filled in when loading: what it needs that's missing or switched off, which switches it off too */
  unmet?: string[]
  /** Source book name, shown in Settings so it can be switched off. */
  book?: string
  /** Page in the source book. */
  page?: number | string
  /** Where this is in the book's online reader, relative to the book url, e.g. character-classes#Fighter */
  link?: string
}

/** What being under an item's curse means (engine/curses.ts). */
export interface ItemCurse {
  /** putting it on is enough, without attuning */
  worn?: boolean
  effects?: Effect[]
  /** a weapon: Disadvantage on attacks with any other */
  others?: boolean
  /** the save you make when another creature damages you while you have the item, and what failing it brings on */
  hurt?: CurseHurt
  /** the same at the end of each Long Rest */
  rest?: CurseHurt
}
export interface CurseHurt { name: string; ability: string; dc: number; text?: string }
/** What reading a book for long enough does (engine/study.ts). */
export interface ItemStudy {
  hours: number
  /** the hours only count if they're all within this many days */
  within?: number
  /** ability scores that go up for good, and how high */
  raises?: Record<string, number>; max?: number
  /** or the reader picks one that goes up and another that goes down */
  choose?: { raises: number; max: number; lowers: number; min: number }
  /** you have to be attuned to it to read it */
  attuned?: boolean
  /** it has no magic left afterwards */
  spent?: boolean
  /** what it does afterwards stays without being attuned to it */
  lasts?: boolean
  /** its powers and spells only work afterwards */
  first?: boolean
}
/** An item's own Armor Class and Hit Points (engine/body.ts). */
export interface ItemBody {
  ac: number
  hp: number
  /** damage types, or `all` */
  immune?: string[]
  resist?: string[]
  vulnerable?: string[]
  /** it regains 1 Hit Point every so many seconds */
  mends?: number
  /** counted apart from the item's others: a boat it turns into, a part of it */
  id?: string
  /** its parts, each with Hit Points of its own */
  parts?: string[]
  /** less damage than this in one go does nothing */
  threshold?: number
  /** what else there is to it */
  note?: string
}
/** Charges kept apart from the item's others: a power or spell takes them with `from` its id. */
export interface ChargePool { id: string; name: string; max?: number; /** rolled for how many it has, when that isn't set */ dice?: string; /** dice regained at dawn */ regain?: string }
/** The save you make on attuning to it. */
export interface AttuneSave { name: string; ability: string; dc: number; /** what failing it does */ text: string; /** creature types that don't make it */ spares?: string[] }
/** One card of a deck like the Deck of Many Things, which is a magic item of its own too (engine/deck.ts). */
export interface CardDef {
  /** what's on the card: "Sun" */ title: string
  text: string
  /** its picture (ui/Icon.tsx), its colour, and what goes off when it's revealed (dice3d/effects.ts) */
  icon: string; color: string; fx: string[]
  /** how likely it is to come up next to the others: in a deck of thirteen cards, and in a larger one. The same as any other without it */
  odds?: [number, number]
  /** it doesn't go back in the deck */ leaves?: boolean
  /** no more cards are drawn after it */ stops?: boolean
  /** draws that don't count towards those declared: ones you have to make, and ones you may */ draws?: number; may?: number
  /** this many cards are drawn with it, of which one is kept */ offers?: number
  does?: CardDoes
}
/** What a card does besides its power's effect (`powers`). `until`: only for as long as that effect lasts. */
export interface CardDoes {
  /** a score goes up, and another down */ raise?: { by: number; max?: number; lower?: number; until?: boolean }
  /** one of these scores goes down by this many */ lower?: { abilities: string[]; dice: string; until?: boolean }
  /** valuables appear: one of these */ valuables?: { n: number | string; gp: number; tag: 'gem' | 'art' | 'ore' }[]; /** all of them rather than one */ allValuables?: boolean
  /** instead of its effect, you can draw this many more */ orDraw?: number
  /** you lose every coin and ordinary thing, or this share of your coins up to so many GP a level */ ruin?: 'all' | { share: number; perLevel: number }
  /** every magic item is gone, or one at random stops working until dawn */ talons?: 'all' | 'one'
  /** Expertise in one of these. `until`: only for as long as its effect lasts */ expertise?: string[]; until?: boolean
  /** how often the power with this id can be used: dice. Without an id, so many of its powers, each once */ uses?: { power?: string; dice: string }
  /** something ordinary appears, for this many days */ item?: { name: string; description: string; days: number }
  temp?: number
  /** these scores go up for good */ scores?: { abilities: string[]; by: number; max: number }
  /** one of these, {pick} in its effects */ pick?: string[]
  /** proficiency in this many skills (`until`: only for as long as its effect lasts, with one of them), or in one of these saving throws */ skills?: number; saves?: string[]
  /** rolled once, {pick} in its effects. `name`: "7 languages" */ count?: { dice: string; name: string }
  /** you're older or younger, by a d20 */ ages?: string
  /** your Hit Points go up with their maximum: by this many, or by what `count` rolled */ hp?: number | 'count'
  /** damage you take: dice of a type, "(3d6)d6 bludgeoning" for a fall. `drains`: your maximum goes down as much ({pick}), but not under this */ damage?: string; drains?: number
  /** you drop to 0 Hit Points */ down?: boolean
  /** Exhaustion levels: dice */ exhaustion?: string
  /** what finishing this rest does */ rest?: 'short' | 'long'
  /** instead of its effect, you can draw this many fewer */ fewer?: number
  /** you can stop drawing */ halts?: boolean
}
/** A deck of such cards. */
export interface DeckDef { /** the most cards that can be declared */ most?: number; /** days before it can be drawn from again */ wait?: number; sets: { name: string; cards: string[]; /** in 100, how many such decks are like this */ chance: number }[] }
/** A card in someone's deck: an item's id, or one the DM made up. */
export interface DeckCard { id: string; own?: { title: string; text: string; leaves?: boolean }; /** it has left the deck */ gone?: boolean }
/** Cards being drawn from a deck, one at a time. */
export interface Drawing {
  id: string; /** the deck's name, or the card's when it's a single one */ name: string; /** the deck, by inventory uid */ deck?: string; single?: boolean; /** when that was, on a real clock */ when: number
  declared: number; /** draws still to make, and extra ones the player can make or leave */ left: number; may: number
  /** the character's clock when it was declared or the last card was drawn */ last: number
  drawn: DrawnCard[]; /** it's finished */ over?: boolean
}
export interface DrawnCard { id: string; /** the ones it lets you keep one of */ offers?: DeckCard[]; own?: DeckCard['own']; /** it flew from the deck by itself */ flew?: boolean; /** its magic has happened, and what came of it */ done?: boolean; said?: string }

export interface ItemDef {
  /** it's a card from a deck, or a deck */
  card?: CardDef
  deck?: DeckDef
  body?: ItemBody
  pools?: ChargePool[]
  attuneSave?: AttuneSave
  /** How many random properties of each kind it has. */
  randomProperties?: Partial<Record<PropertyKind, number | string>>
  /** Different things it holds, counted as its charges (engine/contents.ts). */
  inside?: ItemContents
  /** A Mixed Potion: what's in it, and what came of it (engine/mixing.ts). Without steps, that's rolled when it's drunk. */
  mix?: { parts: MixPart[]; steps?: MixStep[]; note?: string }
  /** Made at the end of a Long Rest, and good for this long. */
  brews?: { item: string; hours: number }
  /** Its inside is an extradimensional space, which can't be put in another. */
  extradimensional?: boolean
  /** Food put in it is gone. */
  devours?: boolean
  /** What it passes for: another item's id. */
  looksLike?: string
  /** It can be told to say things. */
  phrases?: { most: number; words: number }
  /** An attack with it is a Critical Hit on this or higher. */
  crit?: number
  /** How many of this item, whatever the version, can be in use at once. */
  most?: number
  /** What attuning to it brings with it. */
  curse?: ItemCurse
  /** A book that has to be read for hours. */
  study?: ItemStudy
  kind?: 'item'
  id: string
  name: string
  /** weapon | armor | shield | gear | tool | consumable | ... (free) */
  type: string
  category?: string
  tags?: string[]
  weight?: number
  /** Hours it takes one person to make as many as are sold together. Only used where the rule for it (`itemTimes`) is on. */
  craftHours?: number
  /** Hours it takes to attune to, instead of what the rules say. */
  attuneHours?: number
  cost?: string
  /** Magic item rarity: common | uncommon | rare | very rare | legendary | artifact */
  rarity?: string
  /** Containers: how much weight (lb) they hold. */
  capacity?: number
  /** Special containers: only these items fit (ids, base items or 'prefix*'), and at most `count` of them. Quiver: arrows, 20. */
  holds?: { kinds: string[]; count?: number; label: string }
  /** Containers that ammunition can be taken from as part of an attack (Quiver, Pouch). Ones made for it (`holds`) always can. */
  atHand?: boolean
  /** What it counts as for casting spells: kinds of Spellcasting Focus (rules.yaml focuses) and classes whose spells it works for, by id, or true for any spell. */
  focus?: string[] | true
  /** Containers whose contents don't count toward what you carry (Bag of Holding…). */
  weightless?: boolean
  /** Name colour set on the sheet (overrides the rarity colour). */
  color?: string
  /** Extra damage dice of other types, e.g. [{ dice: '1d6', type: 'fire' }] (weapons). */
  extraDamage?: { dice: string; type: string; /** what adds them, when it isn't the item itself */ from?: string }[]
  /** Weapons and ammunition: what more happens to what they hit. */
  onHit?: OnHit | OnHit[]
  /** Ammunition: when it loses its magic. hit: once it hits; effect: once its `onHit` has been rolled. Missing: never. */
  fades?: 'hit' | 'effect'
  /** Ammunition that doesn't break: all of it can be recovered, not half. */
  unbreakable?: boolean
  /** DMG guideline value in GP (magic items): a suggestion for the DM, not a shop price. */
  value?: number
  /** e.g. "Requires Attunement by a Spellcaster" */
  attunement?: string
  /** Not a weapon by its type, but can be fought with as this one, e.g. Mace for a rod. Magic staffs are Quarterstaffs unless this is false. */
  wieldAs?: string | false
  /** What a magic weapon/armor is made from, e.g. "Any Simple or Martial" */
  base?: string
  /** a generic form (content/items/generic.yaml) it takes unset stats from, e.g. weight */
  generic?: string
  /** Weapon mastery property (PHB 2024), e.g. "Sap". */
  mastery?: string
  /** Ammunition a ranged weapon fires, e.g. "Arrows". */
  ammo?: string
  /**
   * Versions of this item, chosen per copy (Quaal's Feather Token: Anchor, Bird…; Weapon, +1/+2/+3).
   * A variant overrides any field (rarity, cost, effects…); its description is added after the entry's.
   */
  variants?: ItemVariant[]
  /** Filled in by the loader: mundane items a `base:` item can be made from (more than one = you choose). */
  baseOptions?: string[]
  /** On a resolved copy: the entry it came from, the chosen version and the chosen base item. */
  familyId?: string
  variantId?: string
  baseId?: string
  /** Pieces per purchase (ammunition): weight and cost are per bundle. */
  bundle?: number
  /** type: pack - items it unpacks into, e.g. ["Backpack", "10 Torches"]. */
  contents?: string[]
  description?: string
  // weapon
  damage?: string
  damageType?: string
  properties?: string[]
  versatile?: string
  /** Ranged weapons use dex. */
  ranged?: boolean
  range?: string
  /** Nobody knows what it does yet: made up by engine/unidentified.ts, never written in content. */
  unidentified?: true
  /** Properties of the weapon it's made from that it doesn't have. */
  without?: string[]
  /** Makes its own ammunition when none is loaded. */
  makesAmmo?: boolean
  /** Magic bonus to hit and damage. */
  bonus?: number
  /** Whether it can be equipped (default: weapons, armor, worn magic items, containers and foci). */
  equippable?: boolean
  /** Where it goes when equipped: head, eyes, neck, cloak, armor, robe, bracers, gloves, belt, ring, feet, clothes, hand or other, or the id of one of the Custom slots. Worked out from its type and name when missing. */
  slot?: string
  /** Works alongside others of the same name, or doesn't, whatever the rule says. */
  stacks?: boolean
  /** Food value for the resting food rule (Rations: 10, one day's food). */
  food?: number
  /** Set on the sheet: the ability its attacks use (str | dex), instead of working it out. */
  attackAbility?: string
  /** Proficient or not with this weapon or armor, whatever your proficiencies say (Elven Chain, or set on the sheet). */
  proficient?: boolean
  // armor
  /** light | medium | heavy */
  armorType?: string
  /** AC formula when worn, e.g. "11 + dex", "14 + min(dex, 2)", "18" */
  ac?: Formula
  /** Effects while equipped (magic items etc). */
  effects?: Effect[]
  source?: string
  /** Switched off under Sources: characters that have it keep it, but it isn't offered. */
  switchedOff?: boolean
  /** homebrew: this hides the entry with this id, which it stands in for everywhere */
  replaces?: string
  /** homebrew: offered wherever the entry with this id is, as a choice with it */
  alongside?: string
  /** filled in when loading: what replaces this, and what is offered with it */
  replacedBy?: string[]
  alongsideBy?: string[]
  /** homebrew it can't be used without, as `kind:id` (`spell:frost_ray`) */
  needsHomebrew?: string[]
  /** books it can't be used without, by name: switched off while one is */
  needsBooks?: string[]
  /** filled in when loading: what it needs that's missing or switched off, which switches it off too */
  unmet?: string[]
  /** Source book name, shown in Settings so it can be switched off. */
  book?: string
  /** Page in the source book. */
  page?: number | string
  /** Where this is in the book's online reader, relative to the book url, e.g. character-classes#Fighter */
  link?: string
  /** The parts of the description marked as an action, by its name: read from [use=Name]…[/use] in it (engine/powers.ts). */
  uses?: Record<string, string>
  /** Charges, as a number or dice ("1d3"). Read from the description when not given. */
  charges?: number | string
  /** How many of them it has when it's new, when that isn't all. */
  newCharges?: number
  /** What its charges are called: bead, dose, ounce. */
  unit?: string
  /** What it does when it's used or switched on (engine/powers.ts). */
  powers?: ItemPower[]
  /** Spells cast from it, with the charges each takes: 2, "1-3" for up to the player, 0 for as often as you like, or `dawn` for once a day. "2 eye": from the pool with that id. */
  spells?: Record<string, number | string | SpellFromItem>
  /** Tools: the ability their checks use, what Utilize does, what they craft. */
  toolKind?: 'artisan' | 'gaming' | 'musical' | 'other' | string
  ability?: string
  utilize?: string
  craft?: string
  /** Tools: skills that usually go with its checks (proficiency in both gives Advantage). */
  skills?: string[]
}

// ---- Spells ----

/** One thing a spell rolls: an attack, a saving throw, damage or healing. */
export interface SpellPart {
  /** what it's called when a spell has several ("Explosion") */
  name?: string
  /** a spell attack, in melee or at range */
  attack?: 'melee' | 'ranged'
  /** the ability of the targets' saving throw, and what a success does to the damage */
  save?: string
  /** an ability check with the spellcasting ability (Dispel Magic, against a spell above the slot's level) */
  check?: boolean
  saved?: 'half' | 'none' | 'full'
  /** dice with their type: "8d6 fire", or "5d6 fire + 5d6 radiant" */
  damage?: string
  /** the type of its damage is chosen from these when it's cast */
  types?: string[]
  heal?: string
  temp?: string
  /** the spellcasting ability modifier is added to its damage or healing */
  addMod?: boolean
  /** what each spell slot level above the spell's own adds: "1d6 fire" */
  upcast?: string
}
/** A Material component the sheet can look for: an item (by id) or a thing in words, what it costs, and whether casting uses it up */
export interface SpellCost { what?: string; item?: string; gp?: number; used?: boolean }
/** Conditions or an effect a spell gives those it's cast on, offered with a "Give" button once it's rolled */
export interface SpellAfflict {
  conditions?: string[]
  /** an effect from the rules (or of your own) */
  effect?: string
  /** when: on a failed save (the spell's, or `save` of its own), on a hit, or whatever happens */
  when?: 'fail' | 'hit' | 'always'
  save?: string
  /** how long: as long as the spell (the default), this many rounds, or until the end of your next turn */
  rounds?: number
  untilTurn?: boolean
  /** it ends when your Concentration does */
  concentration?: boolean
  /** they can repeat the save at the start or end of each of their turns to end it */
  repeat?: 'start' | 'end'
}
/** Who or what a spell can be cast on, as a player reads it */
export interface SpellTarget { kind: 'self' | 'any' | 'creature' | 'object' | 'ally' | 'enemy' | 'point' | 'other'; /** and yourself too */ self?: boolean; text?: string }
/** What a spell is from a spell slot level (`slot`) or a character level (`level`) on: each field here takes the place of its own */
export interface SpellStep {
  slot?: number
  level?: number
  damage?: string
  types?: string[]
  heal?: string
  temp?: string
  targets?: number
  times?: number
  rounds?: number
  duration?: string
  afflicts?: SpellAfflict[]
  /** false: it no longer needs Concentration */
  concentration?: boolean
}
/** Something a spell lets you do while it lasts: attack again, move it, roll the damage of whoever walks into it. */
export interface SpellLater extends SpellPart {
  name: string
  /** what it takes from your turn; without it, nothing */
  takes?: 'action' | 'bonus' | 'reaction'
  /** a reminder: when, how far */
  note?: string
  /** it rolls what the spell itself does. Otherwise it's what is said here, if anything */
  rolls?: boolean
  /** more damage for each round since it was cast */
  grows?: string
  /** one damage die fewer for each round after the first */
  fades?: boolean
  /** a change to another of the spell's `picks` */
  repick?: boolean
  /** what it rolls on a table */
  tables?: SpellTable[]
  /** only a die, with no damage */
  dice?: string
  /** an effect from rules.yaml it switches on (Dash) */
  gives?: string
  /** the spell ends with it */
  ends?: boolean
  /** it takes on a form, or another one; `leaves`: it goes back out of it */
  forms?: boolean
  leaves?: boolean
  /** only there while in one of the spell's forms, or only while not */
  inForm?: boolean
  /** whoever it was cast on does it, not the caster (Dragon's Breath) */
  by?: 'target'
}
/** A new form: which creatures it can be, and what's kept of the character. */
export interface ShapeRule {
  /** whoever is in the form can end it with this (Animal Shapes: a Bonus Action) */
  endAs?: 'action' | 'bonus'
  /** creature types it has to be, or can't be */
  types?: string[]
  not?: string[]
  /** the highest Challenge Rating, when it isn't the level of whoever changes */
  cr?: number
  /** the largest it can be */
  size?: string
  /** ability scores that stay their own */
  scores?: string[]
  /** they keep their proficiencies, spellcasting, or the use of their equipment */
  profs?: boolean
  spells?: boolean
  gear?: boolean
  /** it ends once its Temporary Hit Points are gone */
  fragile?: boolean
  /** its Hit Points take the place of theirs, and aren't Temporary Hit Points */
  pool?: boolean
  /** they can change to another form while it lasts, which takes an action */
  again?: boolean
  /** the form isn't taken on when it's cast, but with one of `later` */
  later?: boolean
}
/** Dice whose result decides what happens. Without `rows`, only a number to know. */
export interface SpellTable {
  name?: string
  dice: string
  /** what follows the number: "miles" */
  unit?: string
  /** only when this was picked */
  only?: string
  /** a button that rolls it again ("Another target") */
  again?: string
  rows?: SpellRow[]
}
/** One result, up to and including `to` (by what was picked, where that matters). */
export interface SpellRow extends SpellPart {
  to: number | Record<string, number>
  text?: string
  /** more to roll for it, and what each result is called */
  dice?: { name: string; dice: string; names?: string[]; unit?: string }[]
  /** roll on the table so many more times, and not this result again */
  rolls?: number
  not?: number
}
/** content/spells. */
export interface SpellDef extends SpellPart {
  id: string
  name: string
  /** other names it's known by */
  aliases?: string[]
  book?: string
  page?: number
  link?: string
  source?: string
  switchedOff?: boolean
  /** homebrew: this hides the entry with this id, which it stands in for everywhere */
  replaces?: string
  /** homebrew: offered wherever the entry with this id is, as a choice with it */
  alongside?: string
  /** filled in when loading: what replaces this, and what is offered with it */
  replacedBy?: string[]
  alongsideBy?: string[]
  /** homebrew it can't be used without, as `kind:id` (`spell:frost_ray`) */
  needsHomebrew?: string[]
  /** books it can't be used without, by name: switched off while one is */
  needsBooks?: string[]
  /** filled in when loading: what it needs that's missing or switched off, which switches it off too */
  unmet?: string[]
  /** 0 = a cantrip */
  level: number
  school?: string
  /** its icon and colour, instead of those of its damage type or school */
  icon?: string
  tint?: string
  /** a character's choice, from its edits: its spell writing (true) or its icon (false) */
  rune?: boolean
  /** the classes with it on their list */
  classes?: string[]
  /** action, bonus, reaction, or a time in words ("10 minutes") */
  time?: string
  /** when its Reaction can be taken */
  trigger?: string
  /** cast right after a hit with a weapon or Unarmed Strike, from the attack menu: `melee` ones only, or any. Its damage is the attack's, unless the target saves first */
  onHit?: 'melee' | 'any'
  ritual?: boolean
  concentration?: boolean
  range?: string
  area?: string
  /** letters: "VSM" */
  components?: string
  material?: string
  /** its Material components with a price or a particular item, for the sheet to look for; without it, they're read from `material` */
  costs?: SpellCost[]
  /** who or what it can be cast on */
  target?: SpellTarget
  /** conditions or an effect it gives those it's cast on */
  afflicts?: SpellAfflict[]
  /** how it's different at higher spell slot levels, or character levels */
  at?: SpellStep[]
  duration?: string
  /** the duration in rounds, when it can be counted */
  rounds?: number
  /** how long it lasts from these levels on, in rounds; -1 = without a limit */
  roundsAt?: Record<number, number>
  /** it needs no Concentration from this level on */
  freeAt?: number
  /** casting it rolls nothing yet: what it rolls comes with `later` */
  quiet?: boolean
  /** what it lets you do on later turns */
  later?: SpellLater[]
  description?: string
  /** damage grows at character levels 5, 11 and 17 */
  cantrip?: boolean
  /** how many of its rolls there are (Scorching Ray: 3), what each level above its own adds, and what one is called */
  times?: number
  timesUp?: number
  timesName?: string
  /** there are more of its rolls, not more dice, at levels 5, 11 and 17 (Eldritch Blast) */
  timesCantrip?: boolean
  /** more things it rolls */
  also?: SpellPart[]
  /** the conditions it can give its targets, to search by */
  inflicts?: string[]
  /** what it's for, to search by: SPELL_TAGS in spellFilter.ts */
  tags?: string[]
  /** who what it does while it lasts goes on: only yourself, or anyone it's cast on */
  on?: 'self' | 'any'
  /** how many it reaches, and how many more with each level above its own */
  targets?: number
  targetsUp?: number
  /** what it heals is shared out between them (Mass Heal) */
  split?: boolean
  /** what it does while it lasts. {pick} is what was chosen from `picks`, `slot` the level it's cast at */
  effects?: Effect[]
  picks?: string[]
  pickNames?: string[]
  /** how the spell differs with each of its `picks` */
  forms?: Record<string, Partial<Pick<SpellDef, 'effects' | 'save' | 'saved' | 'on'>> & { damage?: string | null; heal?: string | null; temp?: string | null }>
  /** a number that's fixed when it's cast, `amount` in its effects: the spellcasting ability modifier, or dice, which those who get it also regain as Hit Points */
  amount?: string
  /** what it does to its caster can end before the spell does (Mislead) */
  apart?: boolean
  conditions?: string[]
  endsOn?: string[]
  untilTurn?: boolean
  /** the creatures it brings, which go in Extras: which can be picked, how many (a formula of slot and mod), and how they differ from their stat block.
   *  `as`: creature types to pick from. `one`: a new one replaces the last. `peaceful`: it can't attack. `fragile`: any damage ends the spell.
   *  `either`: groups of its own number each, only one of which can be picked from, `slot` being the lowest spell slot for it. */
  summons?: { either?: { from: string[]; count: string; slot?: number }[]; from?: string[]; cr?: string; as?: string[]; count?: string; change?: Partial<CreatureDef>; one?: boolean; peaceful?: boolean; fragile?: boolean; /** anything with a stat block up to this Challenge Rating */ upTo?: number; /** only with this way of casting it, one of `ways` */ way?: string }
  /** ways to cast it; the first is the one that gives a new form */
  ways?: string[]
  /** it goes on a weapon instead of a creature (itemSpells.ts) */
  onWeapon?: {
    /** only one that isn't magical, one of these (item ids), or one that's in its caster's hand for as long as it lasts */ nonmagical?: boolean; only?: string[]; held?: boolean
    /** to attack and damage rolls, and what it is from these slot levels on */ bonus?: number; bonusAt?: Record<number, number>
    /** it can use the caster's spellcasting ability */ ability?: boolean
    /** its damage die, and what it is from these character levels on */ die?: string; dieAt?: Record<number, string>
    /** the damage type it can deal instead */ type?: string
    /** more damage of that type from these character levels on */ extraAt?: Record<number, string>
    /** casting it is an attack with the weapon, from the attack menu */ strike?: boolean
  }
  /** what it takes off or gives back at once (restore.ts). `conditions`: those it ends, "{pick}" for the chosen one; besides conditions, exhaustion
   *  is one level of it, and curse, scores and max are curses and what lowers ability scores and the Hit Point maximum. `full`: all Hit Points.
   *  `revives`: the dead come back with this many Hit Points. `ordeal`: with -4 on D20 Tests, 1 less after each Long Rest */
  restores?: { conditions?: string[]; curses?: boolean; full?: boolean; stable?: boolean; revives?: number | 'full'; ordeal?: boolean; /** only for those dead no longer than this */ within?: { n: number; unit: 'minute' | 'hour' | 'day' | 'year' }; /** it gets them to their feet: Prone ends */ rises?: boolean; /** the benefits of a Short Rest, once until a Long Rest */ rest?: boolean }
  /** it turns whoever it's cast on into a creature (shape.ts) */
  shape?: ShapeRule
  /** what its caster is under for as long as it goes on. `shaped` is 1 while in another form */
  onCaster?: Effect[]
  /** it ends other spells: those up to the level it's cast at, and higher ones with a check */
  dispels?: boolean
  /** what it's rolled on when it's cast */
  tables?: SpellTable[]
  /** other rolls it may call for, offered once it's cast */
  aside?: SpellPart[]
  /** its caster can regain half the damage it deals */
  drains?: boolean
  /** each d8 that rolls an 8 adds another, up to the spellcasting ability modifier (Sorcerous Burst) */
  bursts?: boolean
  /** two dice that match let it hit another target, as many times as its level (Chromatic Orb) */
  leaps?: boolean
  /** an item it makes, which is gone when the spell ends */
  makes?: { item: Omit<ItemDef, 'id'>; qty: number }
  /** an effect from rules.yaml it gives instead (Haste: hasted) */
  gives?: string
}

/** One line of a stat block. `only`: just in these of its forms. */
export interface BlockEntry { name: string; text: string; only?: string[] }
/** content/creatures: a stat block. In numbers and texts {slot}, {attack}, {dc}, {mod} and {pb} are those of whoever summoned it
 *  and the spell slot, and other names in braces are its form's `words`. */
export interface CreatureDef {
  id: string
  name: string
  book?: string
  page?: number
  link?: string
  source?: string
  switchedOff?: boolean
  /** homebrew: this hides the entry with this id, which it stands in for everywhere */
  replaces?: string
  /** homebrew: offered wherever the entry with this id is, as a choice with it */
  alongside?: string
  /** filled in when loading: what replaces this, and what is offered with it */
  replacedBy?: string[]
  alongsideBy?: string[]
  /** homebrew it can't be used without, as `kind:id` (`spell:frost_ray`) */
  needsHomebrew?: string[]
  /** books it can't be used without, by name: switched off while one is */
  needsBooks?: string[]
  /** filled in when loading: what it needs that's missing or switched off, which switches it off too */
  unmet?: string[]
  size?: string
  type?: string
  alignment?: string
  /** a number, or one worked out from what's above: "11 + {slot}" */
  ac?: number | string
  hp?: number | string
  hpDice?: string
  init?: number
  speed?: string
  scores?: Record<string, number>
  /** saving throws that aren't just the ability's modifier */
  saves?: Record<string, number>
  skills?: string
  gear?: string
  resist?: string
  immune?: string
  vulnerable?: string
  senses?: string
  languages?: string
  cr?: string
  pb?: number
  traits?: BlockEntry[]
  actions?: BlockEntry[]
  bonusActions?: BlockEntry[]
  reactions?: BlockEntry[]
  legendary?: BlockEntry[]
  /** its Speed when the spell is of this level or more */
  fast?: { level: number; speed: string }
  /** kinds of it to pick from when it's summoned; each can change anything above. `cost`: how many it counts as */
  forms?: (Partial<Omit<CreatureDef, 'id' | 'forms'>> & { name: string; words?: Record<string, string>; cost?: number })[]
  /** only comes from its spell, so it isn't offered by itself */
  spellOnly?: boolean
  description?: string
}

/** What a player has changed about one of their spells. */
export interface SpellEdit {
  name?: string
  /** the ability it's cast with */
  ability?: string
  /** added to its attack rolls and its save DC, or what they are instead */
  hit?: number
  dc?: number
  setHit?: number
  setDc?: number
  /** its dice instead of the spell's own, and what's added to the damage or healing */
  damage?: string
  more?: string
  /** one damage type for all of it */
  type?: string
  time?: string
  range?: string
  duration?: string
  concentration?: boolean
  ritual?: boolean
  note?: string
  /** its icon and colour on the sheet and the hotbar */
  icon?: string
  color?: string
  /** its spell writing instead of its icon (true), its icon (false), or as the settings say */
  rune?: boolean
}
/** How many free uses: a number, the Proficiency Bonus ("prof") or an ability modifier (its id, at least 1). */
export interface FreeUses { by: 'number' | 'prof' | string; /** with by: number, how many: a number or a formula */ n?: Formula; per: 'short' | 'long' | 'dawn' | 'never' }
/** A spell a feature gives, and how it's cast: with this ability, free uses, never with a slot, as a spell of a class. */
export interface GrantSpell {
  spell: string; ability?: string; free?: FreeUses; noSlot?: boolean; cls?: string
  /** the level its free casts are cast at */
  castAt?: number
  /** another casting time ("1 bonus action") */
  time?: string
  /** its range in feet changed: set to a number, multiplied, or more added */
  range?: { set?: number; times?: number; add?: number }
  /** it counts against the spells the character can prepare */
  prepared?: boolean
  /** its components: "none", or "VS" without Material */
  components?: string
  /** whether it needs Concentration, when not as the spell says */
  concentration?: boolean
  /** given only from this level: class level for a class's feature, else character level */
  atLevel?: number
}
/** A spell added to a character by hand. */
export interface OwnSpell {
  id: string
  /** a spell from the content, or one made up here */
  spell?: string
  custom?: Omit<SpellDef, 'id'>
  /** where it's from ("Fey Touched") */
  from?: string
  /** the class it counts as a spell of, which it's then cast like */
  cls?: string
  /** the ability what gives it says it's cast with, when no class decides that */
  ability?: string
  /** it can't be cast with a spell slot */
  noSlot?: boolean
  free?: FreeUses
  /** a feature gives it: it isn't removed or changed here */
  given?: boolean
  castAt?: number
  time?: string
  range?: GrantSpell['range']
  components?: string
  concentration?: boolean
  prepared?: boolean
}
export interface SpellBook {
  list?: OwnSpell[]
  /** by spell: "own:<id>" or "item:<inventory uid>:<power>" */
  edits?: Record<string, SpellEdit>
  /** the ability of spells that nothing gives one, for a character without a spellcasting class */
  ability?: string
  /** another ability for all spells of a class, instead of the class's own */
  classAbility?: Record<string, string>
  /** a note on the spell slots of each level */
  slotNotes?: Record<string, string>
}

/** A saving throw someone else makes. fail: what happens to them besides damage. saved: what a success does to the damage (only: it's for those who succeed). */
export interface ForcedSave { ability: string; dc: number; fail?: string; saved?: 'half' | 'none' | 'only' }
/** Something more that a hit can do, offered after the roll since only the player knows what was hit. */
export interface OnHit {
  /** when it applies ("Against Dragons") or what it's called */
  name: string
  /** extra damage, of the weapon's type if it says none */
  dice?: string
  save?: string | ForcedSave
  note?: string
  /** instead, chosen before the attack: this much more to hit and to damage, or only to hit, Advantage, and what it's a Critical Hit on */
  bonus?: number
  toHit?: Formula
  advantage?: boolean
  crit?: number
  /** only when the d20 is a 20, or at least this */
  on20?: boolean | number
  /** of the ones in a group only one applies */
  group?: string
  /** what the damage gives you: as many Temporary Hit Points, or half as many Hit Points back */
  gives?: 'temp' | 'halfHeal'
  /** only while this power of the item is on. ends: which this ends */
  during?: string
  ends?: boolean
  /** only while one of these items (ids) is in use too */
  with?: string[]
}

/** Something an item does when it's used, or while it's switched on. */
/** A spell cast from an item, with more than what it costs: what casting it takes when that's not as usual, and what it does. */
export type SpellFromItem = { cost: number | string } & Partial<Omit<ItemPower, 'name' | 'charges'>>
export interface ItemPower {
  name: string
  id?: string
  /** the entry it's listed in under Actions, where several share one: "Transfer Bonus to Armor Class" for +1, +2 and +3 */
  under?: string
  /** what it says under Actions, when that isn't marked in the description */
  text?: string
  /** what using it takes (other: nothing), and what switching it off does */
  action?: 'action' | 'bonus' | 'reaction' | 'other'
  off?: 'action' | 'bonus' | 'reaction'
  /** charges it spends: 1, or "1-3" for up to the player */
  charges?: number | string
  /** the pool they come from (`pools`), when it has several */
  from?: string
  /** once used, a d6 that comes up at least this gives the use back at once */
  again?: number
  /** how often it can be used, until: dawn (default), short or long (a rest) */
  uses?: number
  per?: 'dawn' | 'short' | 'long'
  /** how long before it works again once it's over: "1d12 hours", "10 days" */
  wait?: string
  /** rounds it stays on (10 = 1 minute), or a time to roll ("2d4 minutes"); without it, until it's switched off */
  lasts?: number | string
  /** using it uses the item up. What it does stays on whoever drank it, without the item */
  consumes?: boolean
  /** a card: what it does when it's drawn from a deck, which having the card alone doesn't give */
  drawn?: boolean
  /** who else it can be used on: nobody (false), someone else instead of you (true: potions, unless they say otherwise), or you and up to this many others */
  others?: boolean | number
  /** another player is asked before it goes on their character */
  harmful?: boolean
  /** it attacks: the bonus to hit, with `roll` as the damage. attacks: how many times */
  attack?: number
  attacks?: number
  /** a saving throw it makes others roll */
  forces?: ForcedSave
  /** what it can do to you. chance: how likely in 100, always if it says none; roll: the damage; destroys: the item is gone too */
  risk?: { name: string; chance?: number; roll: string; destroys?: boolean }
  /** turns the d20 of the last D20 Test into this. only: just one that came up as this */
  d20?: number
  only?: number
  /** rolls and spends one of your Hit Point Dice with it: {hitDie} in `roll` */
  hitDie?: boolean
  /** what it rolled is kept, for the power with this as its `during` */
  records?: boolean
  /** it ends once you make a D20 Test with one of these keys (see Effect.advantage) */
  endsOnRoll?: string[]
  /** weapons: used when it hits, with `roll` as extra damage (20: only when the d20 is a 20) */
  onHit?: boolean | 20
  gives?: OnHit['gives']
  /** attacks with the weapon itself: `advantage` with Advantage */
  strikes?: true | 'advantage'
  /** takes in a spell: its level is added to the charges. all: how many levels it can take in over its existence. over: what happens past its most charges */
  absorbs?: { all?: number; over?: string }
  /** a saving throw of yours: only a failed one switches it on */
  save?: { ability: string; dc: number }
  /** conditions it ends (exhaustion: every level) */
  cures?: string[]
  /** Temporary Hit Points it gives */
  temp?: number
  /** GP it gives */
  gold?: number
  /** an oil: a nonmagical melee weapon, or up to 20 pieces of ammunition, that deals Piercing or Slashing damage becomes this version of one */
  coats?: { weapon: string; ammunition: string }
  /** rounds it can be on for in all, however often it's switched, until a Long Rest (or `per`). burnsUp: for good, and then the item is gone */
  pool?: number
  burnsUp?: boolean | string
  /** the pool of the item's that it needs something left in */
  needs?: string
  /** the item's Armor Class and Hit Points while it's on */
  body?: ItemBody
  /** takes one of the different things it holds, picked by the player or by chance */
  pulls?: 'pick' | 'chance'
  /** takes them out unseen */
  tips?: boolean
  /** how likely in 100 that something happens. destroys: the item is gone then */
  chance?: { of: number; /** 100 */ die?: number; name: string; destroys?: boolean }
  /** a skill check of yours */
  check?: { skill: string; dc: number }
  /** a die of this many sides whose number the player picks */
  sides?: number
  /** what was put in the item is gone */
  empties?: boolean
  /** asks how many of these you've used before: each is `per` in 100 for `instead` */
  gamble?: { ask: string; per: number; name: string; instead: string }
  /** ends at the start of your next turn */
  untilTurn?: boolean
  /** ends with your next Long Rest */
  untilRest?: boolean
  /** a card: it's soon over (an attacker, the next fight), so it stays an effect. Otherwise what has no end is a feature (cardFeatures.ts) */
  passes?: boolean
  /** while it's on: effects, a reminder, conditions you have, changes to the weapon, or the weapon it turns into (its id, or `nothing` for something you can't attack with) */
  effects?: Effect[]
  note?: string
  conditions?: string[]
  weapon?: Partial<Pick<ItemDef, 'bonus' | 'damage' | 'damageType' | 'versatile' | 'extraDamage' | 'range'>>
  becomes?: string
  /** there's no weapon to attack with unless this is on (Sun Blade) */
  needed?: boolean
  /** while it's on, the item isn't in your hand: free = it goes on working as if it were (Animated Shield), away = it doesn't */
  hands?: 'free' | 'away'
  /** ends when you do this (attack), or have one of these conditions */
  endsOn?: string[]
  endsWith?: string[]
  /** of the ones in a group, only one is on at a time */
  group?: string
  /** only offered while this other power is on, which ends once its uses are spent. `starts`: how many switching that on takes up */
  during?: string
  starts?: number
  /** works while the item is only carried, not worn or held */
  carried?: boolean
  /** dice it rolls, where `charges` is how many are spent, and whether they're Hit Points you regain or damage you take */
  roll?: string
  heal?: boolean
  hurts?: boolean
}

export interface AbilityDef { id: string; name: string; abbr: string; color?: string; /** What the score measures (PHB). */ measures?: string; /** Glossary rules this ability is used for. */ see?: string[]; /** Classes that cast spells with it. */ spellcasting?: string; /** the same as ids, for classes that don't say it themselves */ casters?: string[] }
export interface SkillDef { id: string; name: string; ability: string; /** More abilities the skill can use (the highest is used unless the sheet picks one). */ abilities?: string[]; /** Example uses (PHB). */ uses?: string; /** Glossary rules this skill is used for. */ see?: string[] }

/** A language in rules.yaml. category is usually standard or rare. */
export interface LanguageDef { id?: string; name: string; category?: string; description?: string; origin?: string }

/** A character-level setting declared in rules.yaml. Read it in formulas as option.<id>. */
/** Days, months and years are the calendar's own; a month is the year's days shared out over its months. */
export type Lasting = { n: number; per: 'day' | 'month' | 'year' } | { per: 'dispelled' | 'permanent' }

export interface EffectDef {
  id: string
  name: string
  /** the card it comes from has this icon */
  icon?: string
  description?: string
  /** formula; when true the effect is on without being added (e.g. Bloodied: "hp.current * 2 <= hp") */
  auto?: string
  /** formula; when false the effect is hidden from the list (e.g. encumbrance tiers of other rules) */
  showWhen?: string
  /** says why an auto effect came on, for the history ("at half HP or below") */
  autoWhy?: string
  effects?: Effect[]
  /** glossary/rule text to show */
  see?: string
  /** effects this switches off when it comes on (Raging ends Concentrating) */
  ends?: string[]
  /** can't be on while a formula is true; ends if it becomes true (Raging: { when: "armor.heavy", why: "Heavy armor" }) */
  blockedWhen?: { when: Formula; why: string }[]
  /** ends when you start a new turn on the sheet (Dash, Disengage, Dodge, Action Surge…) */
  untilTurn?: boolean
  /** switching it on asks what's readied, to be done as a Reaction while it's on (Ready) */
  readies?: boolean
  /** it can be on several times at once, each adding the same again (Dash). The second is "dashing#2" */
  stacks?: boolean
  /** the effect that comes on when this one ends, for as long as that one says (Haste) */
  after?: string
  /** ends with a Long Rest, or goes on through one though it has a duration */
  rest?: 'ends' | 'outlasts'
  /** how long it lasts, in rounds (10 = 1 minute); counts down on New turn and can be changed on the sheet */
  duration?: number
  /** how long it lasts in days, months or years of the calendar in use (it outlasts rests), or that it has no end of its own */
  lasts?: Lasting
  /** conditions you have while this is on (Hidden gives Invisible) */
  conditions?: string[]
  /** it's about one skill or tool, chosen when it goes on. {pick} in its texts and keys is that skill's key, and {pickName} its name */
  pick?: 'skill'
  /** where the Conditions editor's menu lists it, when what gives it isn't in the content (Bardic Inspiration, without a Bard class) */
  group?: 'General' | 'Features' | 'Spells' | 'Automatic'
  /** ends once you make a D20 Test with one of these keys (see Effect.advantage), e.g. ["{pick}"] */
  endsOnRoll?: string[]
  /** given by someone else, it also ends when their next turn starts (Help) */
  untilCasterTurn?: boolean
  /** things you do that end it: 'attack' = making an attack roll (Hidden). An Effect with `keeps` can stop this. */
  endsOn?: string[]
  /** can be given to others in the campaign, and is called this when it is. `die` asks for the die it gives, and a
   * `harmful` one from another player waits until it's accepted. */
  cast?: { name: string; concentration?: boolean; targets?: number; die?: boolean; harmful?: boolean }
  /** where it's described: a D&D Beyond path (relative to the PHB) and PDF page */
  link?: string
  page?: number
}

export interface RuleOption {
  id: string
  name: string
  description?: string
  /** boolean (default), select, or number (blank allowed: placeholder says what blank means) */
  type?: 'boolean' | 'select' | 'number' | 'formula'
  placeholder?: string
  /** The number is a weight, saved in pounds: shown and typed in the measurement setting's unit. */
  unit?: 'lb'
  /** Only show this option when other options have these values, e.g. { critRule: floor } */
  showIf?: Record<string, string | boolean | (string | boolean)[]>
  /** Which card it's listed in on the rules page (RULE_GROUPS in campaignRules.ts). Without one: Other rules. */
  group?: string
  /** In a campaign, always the campaign's, so every player uses the same. Otherwise the DM can leave it to the players. */
  shared?: boolean
  /** For selects: the allowed values. option.<id>.<value> is 1 when chosen. */
  values?: { id: string; name: string; description?: string }[]
  default?: boolean | string | number | null
}

export interface BookDef {
  name: string
  abbr?: string
  /** Can't be switched off in Settings. */
  required?: boolean
  /** Web address of the book's reader; entry `link`s are added to it, e.g. https://www.dndbeyond.com/sources/dnd/phb-2024 */
  url?: string
  /** a homebrew book's: which version of it this is, and what it's about */
  version?: string
  description?: string
}

export interface GlossaryEntry {
  id: string
  name: string
  /** action | condition | rule | ... ; tag it in text as [action]Dash[/action] */
  category: string
  aliases?: string[]
  switchedOff?: boolean
  /** homebrew: this hides the entry with this id, which it stands in for everywhere */
  replaces?: string
  /** homebrew: offered wherever the entry with this id is, as a choice with it */
  alongside?: string
  /** filled in when loading: what replaces this, and what is offered with it */
  replacedBy?: string[]
  alongsideBy?: string[]
  /** homebrew it can't be used without, as `kind:id` (`spell:frost_ray`) */
  needsHomebrew?: string[]
  /** books it can't be used without, by name: switched off while one is */
  needsBooks?: string[]
  /** filled in when loading: what it needs that's missing or switched off, which switches it off too */
  unmet?: string[]
  description: string
  /** the same in short, for tooltips (see Feature.short) */
  short?: string
  /** an effect (rules.yaml effects id) that taking this action switches on, e.g. Dash → dashing */
  applies?: string
  /** what taking it does to other creatures: taking it asks who (Help) */
  target?: TargetUse | TargetUse[]
  /** taking it rolls this check: { skill: stealth, ability: dex, dc: 15 } (Hide) */
  check?: { skill: string; ability: string; dc?: number }
  book?: string
  page?: number | string
  link?: string
}

export interface StartingWealthRow {
  /** Starting levels this row covers. */
  minLevel: number
  maxLevel: number
  /** Flat gold on top of normal starting equipment. */
  gold?: number
  /** Extra rolled gold: dice × multiplier, e.g. 1d10 × 25. */
  dice?: string
  multiplier?: number
  /** Magic item allowance by rarity, e.g. { common: 1, uncommon: 1 }. */
  magicItems?: Record<string, number>
}

/** Beneficial and detrimental properties that artifacts have besides their own (DMG "Artifact Properties"). */
export type PropertyKind = 'rune' | 'minorGood' | 'majorGood' | 'minorBad' | 'majorBad'
export interface ItemProperty {
  id: string
  kind: PropertyKind
  /** what it's rolled on, on 1d100 */
  from: number; to: number
  text: string
  /** what has to be chosen for it; {pick} in the effects is that */
  pick?: 'skill' | 'damage' | 'ability' | 'creature' | 'spell'
  effects?: Effect[]
  /** the spell chosen can be cast: whenever, or until dawn unless a d6 comes up 6 */
  cast?: 'free' | 'daily'
  /** no attunement to anything else */
  alone?: boolean
  /** nothing about the item works until its quest is done */
  quest?: boolean
  /** what happens each time someone attunes to it; chance: in percent */
  /** what it changes about the item itself: bonuses add up to +3, dice of the same damage add up */
  item?: Partial<Pick<ItemDef, 'bonus' | 'extraDamage' | 'properties' | 'range' | 'crit'>>
  powers?: ItemPower[]
  /** how many times one item can have it (1) */
  most?: number
  onAttune?: { save?: AttuneSave; damage?: string; chance?: number; name?: string; drain?: boolean }
}
/** A property an item has: one of those, or `own` with a text. */
export interface ItemTrait { id: string; kind?: PropertyKind; pick?: string; text?: string; /** its quest is done */ done?: boolean }

/** A row of the Potion Miscibility table. */
export interface PotionMix { id: string; from: number; to: number; text: string; does: 'explode' | 'poison' | 'none' | 'one' | 'half' | 'both' | 'double' | 'forever' }
export interface MixPart { itemId?: string; variant?: string; custom?: ItemDef; name: string }
/** What adding one more potion did. which: whether that's about what was there or the new one. */
export interface MixStep { row: string; which?: 'old' | 'new' }
/** What a thing pulled from an item turns into. */
export interface ContentGift { items?: { item?: string; custom?: { name: string } & Partial<ItemDef>; qty?: number }[]; coins?: Record<string, number> }
export interface ItemContents {
  /** what it always has */
  fixed?: { name: string; n: number; gives?: ContentGift }[]
  /** a deck: this many of each row, `counts` for those with more */
  each?: number; counts?: Record<string, number>
  /** what the rows of its table turn into, by the row's first number */
  gives?: Record<string, ContentGift>
  /** its owner can't tell what's in it (when the DM has decided) */
  hidden?: boolean
}
export interface Brewed { by: string; itemId: string; variant?: string; name: string; hours: number }

export interface RulesDef {
  potionMix?: PotionMix[]
  itemProperties?: ItemProperty[]
  /** Extra starting equipment for characters who start above level 1 (PHB "Starting Equipment at Higher Levels"). */
  startingWealth?: StartingWealthRow[]
  /** Known source books, with the short name shown next to features. */
  books?: BookDef[]
  /** XP needed to reach each level, starting with level 1 (0). */
  xpTable?: number[]
  options?: RuleOption[]
  /** Condition mechanics by glossary id: conditions they bring with them, and effects while active. */
  conditionRules?: Record<string, { implies?: string[]; /** implied conditions that stay when this one ends (Prone after Unconscious) */ remains?: string[]; /** effects this switches off (Incapacitated ends Concentrating) */ ends?: string[]; levels?: number; effects?: Effect[] }>
  /** Effects that aren't conditions (Bloodied, Hasted, Raging…). `auto` turns one on by itself when its formula is true. */
  effects?: EffectDef[]
  abilities: AbilityDef[]
  /** kinds of Spellcasting Focus, and the classes whose spells each works for */
  focuses?: { id: string; name: string; classes?: string[]; /** item types that count as it by themselves */ types?: string[] }[]
  skills: SkillDef[]
  languages?: LanguageDef[]
  alignments?: { id?: string; name: string; abbr?: string; description?: string }[]
  lifestyles?: { name: string; cost?: string; description?: string }[]
  /** Personality trait ideas keyed by alignment part: lawful, chaotic, good, evil, neutral. */
  personalityByAlignment?: Record<string, string[]>
  maxLevel: number
  /** Named formulas. Anything here can be overridden by an effect's `override`. */
  formulas: Record<string, Formula>
  /** Base features every character gets (e.g. unarmed strike). */
  features?: Feature[]
}

export interface ItemVariant extends Partial<Omit<ItemDef, 'variants' | 'id' | 'name'>> {
  /** Stable id (kept from when versions were separate items, so old saves still resolve). */
  id: string
  /** Short name in the version picker, e.g. "+1" or "Anchor". */
  label: string
  /** Full name of this version, e.g. "Weapon, +1" or "Quaal's Feather Token (Anchor)". */
  name: string
}

/** How someone spends downtime: whether each night counts as a Long Rest, and where each day's food comes from. */
export interface DowntimePlan {
  rest: boolean
  food: 'none' | 'supplies' | 'provided' | 'buy' | 'party'
  /** for the party's food: what a day's comes to, and how many days of a stretch there was enough of it */
  value?: number; fed?: number
  /** the day the food or money runs out */
  lasts?: number
  /** hours of work put into projects each day */
  work?: Work[]
}
/** Hours of a character's time spent on one of its projects (engine/projects.ts). */
export interface Work { id: string; hours: number }

/** Something made or done over days of downtime. */
export interface Project {
  id: string
  name: string
  kind: 'craft' | 'enchant' | 'train' | 'study' | 'other'
  /** study: the inventory entry that's being read, what reading it does, and when how much of it was done */
  book?: string; study?: ItemStudy; log?: { at: number; hours: number }[]
  /** how long it takes one person at the usual speed, and how much of that is done */
  hours: number; done: number
  conditions?: 'poor' | 'optimal'
  /** where it's worked on: a workshop, a library */
  place?: string
  /** proficiencies it takes (`tool.smiths_tools`, `skill.arcana`): one out of each group */
  requires?: string[][]
  /** the tools are there to use, though the character doesn't carry them */
  tools?: true
  /** training: the proficiency it gives once it's done, and who teaches it */
  learns?: { key: string; name: string }; trainer?: string; trainerSkill?: 'novice' | 'expert' | 'master'
  /** the character's own speed here, when it isn't what the sheet says */
  speed?: number
  helpers?: { id: string; name: string; speed: number; /** not helping at the moment */ away?: boolean; /** has the proficiencies it takes */ skilled?: true }[]
  /** in copper: all of it together when that's set (otherwise what the materials come to), and what's been paid besides the materials */
  cost?: number; paid?: number
  materials?: ProjectMaterial[]
  /** the inventory entry it was last worked on as: a new one means someone else has it now, without the last one's place, tools, helpers and speed */
  by?: string
  /** what it makes, for the inventory once it's done */
  makes?: InventoryEntry
  notes?: string
  finished?: true
  /** shown down the left side with the pinned quests */
  pinned?: true
  /** left out of rules that are on: diminishing returns for helpers, and needing materials to go on */
  fullHelp?: true; noMaterials?: true
  /** the character's own hours of work on it, however fast it went, and what has gone wrong */
  spent?: number
  complications?: { id: string; text: string; settled?: true }[]
}
export interface ProjectMaterial {
  id: string; name: string; qty: number; have?: number
  /** the thing itself, when it's an item (its own or a custom one) */
  item?: InventoryEntry
  /** it's counted and taken from what the character has of `item`. `have` is then only what's gone into the work; otherwise it's all there has been */
  link?: true
  /** before materials could be linked: what was taken out of the inventory for it */
  from?: InventoryEntry[]
  /** for one of them, in copper */
  cost?: number
  /** it has to be found rather than bought */
  special?: true; where?: string
  /** special: how much of the work can be done before there's any of it, in percent */
  without?: number
}
export interface DowntimeLog {
  id: string
  /** when it began, in seconds since the adventure's first day */
  from: number
  /** days it's meant to take, and how many have gone by */
  total: number; done: number
  /** missing until the player has picked, or when they take no part */
  plan?: DowntimePlan
  /** spent with the others in a campaign, who move it on together */
  party?: boolean
  over?: boolean
  /** what the player wrote for each day, from 1 */
  notes?: Record<string, string>
}

export interface Registry {
  rules: RulesDef
  classes: Record<string, ClassDef>
  subclasses: Record<string, SubclassDef>
  species: Record<string, SpeciesDef>
  backgrounds: Record<string, BackgroundDef>
  feats: Record<string, FeatDef>
  /** content/options: what lists of options (fighting styles, maneuvers…) hold */
  options: Record<string, OptionDef>
  items: Record<string, ItemDef>
  spells: Record<string, SpellDef>
  /** content/creatures: stat blocks for summons, familiars and mounts */
  creatures: Record<string, CreatureDef>
  /** Old item ids -> entry + version (from before versions were merged into one entry). */
  itemAlias: Record<string, { itemId: string; variant?: string; baseId?: string }>
  glossary: Record<string, GlossaryEntry>
  /** The campaign the character is in: its required rules go over the character's own (engine/campaignRules.ts). */
  campaign?: import('./campaignRules').CampaignRules & { name: string; /** party time is on: which clock, and the adventure's first day */ time?: { id: string; start: { year: number; month: number; day: number } } }
  /** What the character carries for its party. It isn't theirs, but it weighs on them. */
  party?: { /** the campaign and the character's online id */ campaign: string; character: string; items: InventoryEntry[]; coins: Record<string, number> }
  /** Someone else's sheet: the standard settings and rules it falls back on, instead of this browser's. */
  standard?: Partial<CharacterSettings>
  /** The homebrew files it was built with, so it can be built again with some of it switched off. */
  local?: { name: string; text: string }[]
  errors: { file: string; message: string }[]
  files: { file: string; kind: string; ids: string[]; origin: 'bundled' | 'local' }[]
}

// ---- Character save data ----

/** An item being attuned to: seconds of it done, and needed. */
export interface Attuning { uid: string; name: string; done: number; need: number; /** studying it to find out what it is, not attuning */ identify?: true
  /** not about an item: something else the character needs time for (engine/busy.ts). `uid` is then its own */ task?: TimeTask }
/** ammo: recovering what was fired, `take` of each as picked when `of` pieces lay there. work: on a project. other: whatever the player says. */
export type TimeTask = { kind: 'ammo'; take?: number[]; of?: number } | { kind: 'work'; project: string } | { kind: 'other' } | { kind: 'cast' }
/** A spell being cast that takes longer than an Action: `spell` is its key among your spells, and `rounds` how long it takes. */
export interface LongCast { id: string; spell: string; name: string; rounds: number; done: number; ritual?: boolean }
/** What's known of a magic item that isn't identified (engine/unidentified.ts). */
export interface Unidentified {
  /** its own: what the DM says it is goes by this */ id: string
  /** the ordinary item it looks like and works as, or else the kind of magic item */ base?: string; kind?: string
  /** in place of the name of either */ look?: string
  /** studied or attuned to, so it's time to say what it is */ done?: true
}
export interface InventoryEntry {
  uid: string
  itemId?: string
  /** A one-off custom item stored on the character. */
  custom?: ItemDef
  /** For items with versions / a choice of base item. */
  variant?: string
  baseId?: string
  qty: number
  equipped?: boolean
  /** equipped: the slot it's worn in, which hand holds it ("hand0" is the main one), or "side" for a side arm. Worked out when missing (engine/equipment.ts). */
  slot?: string
  /** a Versatile weapon the player holds in one hand though the other is empty (with equipment slots on) */
  oneHand?: boolean
  /** its hand is still its place (`slot`), but it's sheathed or stowed and the hand is free */
  sheathed?: boolean
  /** attuned to it (items that require attunement only work while attuned) */
  attuned?: boolean
  /** the character its curse is on, and the one who has read it, by id */
  cursed?: string
  /** the Long Rest its curse's save has been made for: when that ended */
  curseRest?: number
  studied?: string
  /** what attuning to it brought that's been faced, and by whom (character id) */
  braved?: { by: string; did: string[] }
  /** its beneficial and detrimental properties (engine/traits.ts) */
  traits?: ItemTrait[]
  /** a deck: the cards in it. Missing until someone has looked or drawn */
  deck?: DeckCard[]
  /** its magic doesn't work until this time (seconds since the start of day 1) */
  dormant?: number
  /** a deck that has to rest: from when it can be drawn from again, on the character's clock */
  restsUntil?: number
  /** Hit Points the item itself has lost, and its parts by name */
  hpLost?: number
  partsLost?: Record<string, number>
  /** What's in it, by kind (engine/contents.ts), the order of a shuffled deck, and whether the DM keeps that to themselves. */
  holds?: Record<string, number>
  order?: string[]
  holdsHidden?: boolean
  /** How many its pools have, where that's rolled. */
  poolMax?: Record<string, number>
  /** a spell made it: whose, and the effect it lasts as long as */
  made?: { by: string; on: string }
  /** Seconds until it loses its magic. */
  fades?: number
  /** What it's been told to say, and when. */
  phrases?: { say: string; when: string }[]
  notes?: string
  /** Charges spent, and the maximum when the item's own is rolled (e.g. "1d3 charges"). */
  chargesUsed?: number
  chargesMax?: number
  /** Powers used (engine/powers.ts): times used, or rounds spent of a pool, until `per`; or `left`, the seconds before it works again. */
  spent?: Record<string, { n: number; per?: 'dawn' | 'short' | 'long'; left?: number; /** what it rolled (`records`) */ rolled?: number }>
  /** The spells on it with the rounds they have left, as of when it was this entry (engine/itemSpells.ts). */
  spells?: { uid: string; on: { id: string; left: number }[] }
  /** Its powers that were on, so what follows from their end isn't missed. */
  running?: string[]
  /** The container (inventory uid) this item is stored in. */
  in?: string
  /** Containers: the colour of their section in the inventory. */
  tint?: string
  /** Left out when food is picked automatically for a rest. */
  noAutoFood?: boolean
  /** Something still being made: its project is kept here rather than in the character's list (engine/unfinished.ts). */
  project?: Project
  /** A magic item nobody has identified yet. */
  unid?: Unidentified
  /** Marks on pieces of it that the DM handed out, which may not be what they look like (engine/odd.ts). */
  odd?: string[]
  /** Changes made to this one item on the sheet (name, colour, cost, weight, rarity, damage…). */
  edits?: Partial<ItemDef>
}

/** What changed a sheet, until its history has noted it (engine/why.ts). */
export interface Why {
  /** counts up */
  id: number
  /** "Mass Cure Wounds" */
  what: string
  /** who did it, when it wasn't the character */
  by?: string
  /** heal, damage, temp, death, or what went on or off: +e:hasted, -c:poisoned */
  did: string[]
  /** Hit Points gained, or lost below 0 */
  hp?: number
  /** further lines, such as the damage by type */
  more?: string[]
}

export interface Character {
  /** what changed it lately, for the history in this browser */
  why?: Why[]
  /** Portrait: the shown picture, the uncropped original and the crop box (pictures are in IndexedDB) */
  portrait?: { img: string; orig?: string; crop?: string }
  id: string
  name: string
  level: number
  classId?: string
  subclassId?: string
  speciesId?: string
  backgroundId?: string
  baseScores: Record<string, number>
  /** Choice key -> selected option ids. */
  choices: Record<string, string[]>
  inventory: InventoryEntry[]
  hp: { current: number | null; temp: number; /** temp HP per source (homebrew temp HP modes) */ tempSources?: { name: string; amount: number; max?: number | null; color?: string }[] }
  resourcesUsed: Record<string, number>
  /** action economy spent this turn: slot id → used (action, bonus, reaction, extra:<source>) */
  turnUsed?: Record<string, number>
  /** which speed the movement tracker is using (walk, fly, swim…) */
  moveKind?: string
  /** the action tracker is folded down to one slim line */
  econCollapsed?: boolean
  /** features the sheet shouldn't offer when their trigger happens (by name) */
  promptsOff?: string[]
  /** set by hand on the sheet: how many of each you get per turn */
  economyBase?: { action?: number; bonus?: number; reaction?: number }
  /** rounds left on effects with a duration */
  effectRounds?: Record<string, number>
  currency: Record<string, number>
  /** the vendor's attitude when buying and selling, −100 to 100 */
  vendorAttitude?: number
  notes: string
  /** Sheet: ability a skill uses (one of its abilities, or any ability as an override). */
  skillAbility?: Record<string, string>
  /** Sheet: proficiency level override for skill.x / save.x. */
  profOverride?: Record<string, ProfLevel>
  /** Sheet: defenses added by hand, and feature-given ones switched off. Keys like resist.fire. */
  defenses?: { add?: string[]; remove?: string[] }
  /** Sheet: ability a tool uses (override). */
  toolAbility?: Record<string, string>
  /** Sheet: skills that go with a tool's checks (proficient in both = Advantage). */
  toolSkills?: Record<string, string[]>
  /** Sheet: custom skills (computed like rules skills). */
  customSkills?: { id: string; name: string; ability: string }[]
  /** Sheet: custom proficiencies/training: key like tool.x, armor.x, weapon.x, language.x; name for display; ability for tools. */
  customProfs?: { key: string; name: string; ability?: string }[]
  /** Sheet state: conditions currently on the character, and Heroic Inspiration. */
  conditions?: string[]
  /** Exhaustion level (0–6). */
  exhaustion?: number
  /** Active effects (ids from rules.yaml effects), and auto effects switched off by hand. */
  activeEffects?: string[]
  effectsOff?: string[]
  /** Which effects (e:id) and conditions (c:id) came from a cast, by the cast's id, and who cast it. "self:…" = was on by hand already. */
  effectFrom?: { uid: string; on: string; by: string }[]
  /** The cast that Concentrating is for: the id everyone it was cast on shares, and its name. */
  concentratingOn?: { id: string; name: string; /** what it put on yourself, which goes when it ends */ holds?: string[]; /** the effect the spell is tracked by: Concentration ends with it */ by?: string; /** a readied spell: it's over once nothing it holds is on */ readied?: boolean }
  /** the campaign's clock this character follows, the last step of it that it's been through, and seconds already counted down in turns since (below 0: that went by in a fight, and count at its own turn) */
  partyTime?: { in: string; step: number; ahead?: number; /** the party rest it's waiting at, which `ahead` then comes after */ rest?: number
    /** the rest its player chose to spend that step's time on, once the time before the rest has gone by */ spend?: { n: number; kind: 'short' | 'long' | 'full' | 'downtime'; hours: number } }
  /** Death saving throws while at 0 HP. */
  deathSaves?: { success: number; fail: number }
  inspiration?: boolean
  /** Sheet "other modifiers" and set values for any stat (save.dex, skill.stealth, passive.perception, tool.x, initiative, ac, speed, prof, hp). */
  statAdjust?: { others?: Record<string, { amount: number; note: string; dur?: Dur }[]>; override?: Record<string, number | null>; overrideDur?: Record<string, Dur>; /** speeds: replaces the base, before every modifier */ baseSet?: Record<string, number | null>; /** speed.<kind> whose base follows walking speed */ matchWalk?: Record<string, boolean> }
  /** Cards being drawn from a deck (engine/deck.ts), or the last that were. */
  draw?: Drawing
  /** How often what a used-up item left behind can be used, where that was rolled: by the power's id on the sheet. */
  usesGiven?: Record<string, number>
  /** Free effects typed in by the player on the sheet. */
  customFeatures: Feature[]
  settings?: Partial<CharacterSettings>
  /** Per-ability "other modifier" and "override score" from the score calculations panel. */
  abilityAdjust?: {
    /** legacy single other modifier */
    other?: Record<string, number>
    others?: Record<string, { amount: number; note: string; dur?: Dur }[]>
    override?: Record<string, number | null>
    overrideDur?: Record<string, Dur>
    maxOthers?: Record<string, { amount: number; note: string; dur?: Dur }[]>
    maxOverride?: Record<string, number | null>
    maxOverrideDur?: Record<string, Dur>
  }
  /** Which starting-equipment option was added to the inventory, per source (class / background). */
  startingApplied?: Record<string, { option: string; uids: string[]; gold: number; added?: { uid: string; qty: number }[] }>
  /** Higher-level magic item allowance: what was picked for each slot (kept even if the item is later used up). */
  magicPicks?: { rarity: string; itemId: string; variant?: string; uid?: string }[]
  /** Shopping cart: items waiting to be bought. priceCp overrides the list price for one unit. */
  cart?: { uid: string; itemId: string; variant?: string; baseId?: string; qty: number; priceCp?: number }[]
  /** Discount (negative) or markup (positive) on the whole cart, in percent. */
  cartAdjust?: number
  /** Higher-level starting gold, once rolled and added. */
  levelWealth?: { level: number; rolls: number[]; gold: number }
  /** Things carried that aren't items with rules: keepsakes, letters, deeds… */
  possessions?: { uid: string; name: string; qty: number; note?: string }[]
  /** keeps its own display settings / rules instead of the standard ones */
  ownDisplay?: boolean
  ownRules?: boolean
  /** sheet overrides for attacks from features, by attack name */
  /** In turn-based mode (combat): actions, Bonus Actions, Reactions and movement are counted. Off: they're free. */
  turnBased?: boolean
  /** The fight it's in with the others: the last round its turn started in, the round it has counted down to, and what's needed to put that start back (engine/turns.ts). */
  fight?: { id: string; round: number; counted: number; before?: { round: number; counted: number; rounds: number; used: Record<string, number>; ended: { id: string; left?: number }[]
    statAdjust?: Character['statAdjust']; abilityAdjust?: Character['abilityAdjust'] } }
  /** Hit Point Dice spent (recovered on a Long Rest). */
  hitDiceUsed?: number
  /** Rests taken, for the rest limits: Short Rests since the last Long Rest, Long Rests since the last Full Rest. */
  shortRestsTaken?: number
  longRestsTaken?: number
  /** the adventuring-day clock: days since the start date, seconds into the day, and how many seconds its days have (24 hours unless set) */
  clock?: { day: number; sec: number; len?: number }
  /** when the last Long Rest ended (seconds since the start of day 1 on the timeline) */
  lastRestEnd?: number
  /** days in a row without a Long Rest / without enough food */
  daysNoRest?: number
  daysNoFood?: number
  /** days in a row eating nothing at all (the 2024 malnutrition rule) */
  daysStarving?: number
  /** food eaten and not yet counted against a day */
  foodBank?: number
  /** food eaten by hand since the last Long or Full Rest: it counts towards the next rest's food */
  foodSinceRest?: number
  /** the attack the Attack menu opens with (its name) */
  defaultAttack?: string
  /** journal pages (Notes tab): title and formatted text */
  journal?: { id: string; title: string; html: string }[]
  /** what the player picked for their last downtime, to start the next one with */
  downtime?: Partial<DowntimePlan>
  /** downtime under way, and any that's over whose notes haven't been put anywhere yet */
  downtimes?: DowntimeLog[]
  /** crafting, enchanting and other work (Notes → Projects) */
  projects?: Project[]
  /** work in a rest taken with the others that goes hour by hour: the rest it's in, and the hour of it the work starts at */
  restWork?: { rest: string; at: number; work: Work[] }
  /** Quests (Notes → Quests) */
  quests?: Quest[]
  /** your own quest tags, with their colours */
  questTags?: { name: string; color: string }[]
  /** Constitution saves the sheet should roll (from going without rest or food) */
  pendingSaves?: { why: string; dc: number; /** every DC the roll is checked against: 1 Exhaustion for each one missed */ tiers?: number[] }[]
  /** a Long or Full Rest under way, hour by hour (Rules option) */
  restProgress?: import('./restProgress').RestProgress
  /** the order an hour-by-hour rest hands out its recovery: item keys (hp, hd, res:<name>) */
  restOrder?: string[]
  /** Size of the Bardic Inspiration die you were given (6, 8, 10, 12). */
  inspirationDie?: number
  attackOverrides?: Record<string, { toHit?: number | null; damage?: string; damageType?: string; range?: string; notes?: string; critRange?: number; proficient?: boolean; ability?: string }>
  /** sheet overrides for limited-use maximums, by resource name */
  resourceMax?: Record<string, number>
  /** versatile weapons (inventory uids) held in two hands, with equipment slots off: on, it goes by the hands */
  twoHanded?: string[]
  /** Roleplay details: alignment, faith, hair, ideals, backstory... keyed by field id. */
  details?: Record<string, string>
}

export interface RolledDie { rolls: number[]; kept: boolean }
export interface RolledValue { total: number; dice: RolledDie[] }
export interface RolledArray {
  values: RolledValue[]; total: number; valid: boolean; attempt: number
  /** ability id -> index of the value assigned to it in this array */
  assign?: Record<string, number>
  /** Earlier invalid attempts for this array, oldest first. */
  history?: Omit<RolledArray, 'history'>[]
}

export type HpMode = 'fixed' | 'manual' | 'rolled'

export interface CharacterSettings {
  /** Long Rests finished, counted for picks that can be swapped after one */
  longRests?: number
  /** when each such pick was last swapped: the Long Rests counted then, and the character's level */
  swapped?: Record<string, { rest: number; level: number }>
  advancement: 'milestone' | 'xp'
  /** the highest character level, and the XP each level takes from level 1; null = rules.yaml's */
  maxLevel: number | null
  xpTable: number[] | null
  /** Per-ability colour overrides, e.g. { str: '#ff0000' } */
  abilityColors: Record<string, string>
  /** Per-speed colour overrides: walk, climb, swim, fly, burrow. */
  speedColors: Record<string, string>
  /** Armor Class colour by where it comes from: natural (no armour), armour, other (set by hand) */
  armorColors: Record<string, string>
  /** Theme colours: bg, panel, panel2, line, text, muted, accent, accent2 (empty = the default theme) */
  themeColors: Record<string, string>
  /** Other colour overrides by id: hit points, rolls, rarity and so on (UI_COLOURS in src/ui/uiColours.ts) */
  uiColors: Record<string, string>
  /** The inventory's colour for everything that isn't in a container (each container keeps its own) */
  inventoryTint?: string
  /** A picture behind the whole app */
  sheetBackground: SheetBackground
  /** Where the sheet's sections go, once they've been moved; missing = the usual layout */
  sheetLayout?: SheetLayout
  /** What to take from other players without asking (Settings) */
  gifts: import('./giftPrefs').GiftPrefs
  /** How each coin is named, shortened and coloured (Settings) */
  currencyLook: Record<string, CurrencyLook>
  /** The coins and what each is worth (Rules); empty = the usual five */
  currencyDefs: CurrencyDef[]
  /** history entry colours by kind (add, remove, damage, heal, temp, death, roll) */
  historyColors: Record<string, string>
  /** damage type colour overrides, e.g. { fire: '#ff7043' } */
  damageColors: Record<string, string>
  /** clicking a roll on the sheet: roll it, or set it up in the roll panel */
  rollClick: 'roll' | 'prepare'
  /** switch on crit for an attack's damage when its attack roll is a critical hit */
  autoCrit: boolean
  /** Quick-roll dice down the right edge, in order (sides; '%' = d100). Dice left out are hidden. */
  quickDice: string[]
  /** the 3D dice: whether they roll, and how they look */
  dice: DiceLook
  /** How dice are rolled: fair (crypto), basic (Math.random) or karmic (bad-luck protection on d20s). */
  rng: import('./random').RngConfig
  /** Per-skill ability lists (rules step); missing = rules.yaml's. */
  skillAbilities: Record<string, string[]>
  /** The character's own, not a rule: what it gives its time to, attuning above all, the one it's busy with first (engine/attunement.ts, engine/busy.ts). */
  attuning?: Attuning[]
  /** The character's own, not a rule: ammunition it has fired and not picked up (engine/ammo.ts). */
  spentAmmo?: (InventoryEntry & { keep?: boolean })[]
  /** Crafting times changed from the items' own, in hours, by item (engine/craftTimes.ts). */
  craftTimes: Record<string, number>
  /** The Custom equipment slots (engine/equipment.ts); missing = the Homebrew ones. */
  equipLayout?: import('./equipment').EquipLayout
  /** Show a skill with several abilities as one row per ability. */
  splitSkills: boolean
  /** Fill this character's numbers into rule text (Rage Damage, uses…); the book wording shows on hover. */
  liveValues: boolean
  /** Ask before using features whose trigger has just happened (Relentless Endurance at 0 HP). */
  featurePrompts: boolean
  /** How many units a duration shows at most, largest first (2: "1 min 4 rd"). */
  durationUnits: number
  /** Conditions and effects show their name, or an icon. */
  conditionLook: 'word' | 'icon'
  /** The Actions tab's action tracker: stays on screen when you scroll (pinned), sits in the page (inline), or isn't shown. */
  actionBar: 'pinned' | 'inline' | 'hidden'
  /** Show the hotbar on the sheet. */
  hotbar: boolean
  /** When a click on the hotbar asks first: every time, only for what has limited uses, or never. Attacks and items always open their card. */
  hotbarAsk: 'always' | 'uses' | 'never'
  /** The hotbar takes the place of the sheet's Actions tab. */
  hotbarOnly: boolean
  /** The icons of actions, spells and items take the colour of the text around them. */
  plainIcons: boolean
  /** Spells show their spell writing (engine/runes.ts) instead of an icon, unless one says otherwise; and how it's drawn. */
  spellRunes: boolean
  runeStyle: import('./runes').RuneStyle
  /** The character's own, not a rule: what's on its hotbar (engine/hotbar.ts). Missing until it's first opened. */
  hotbarSlots?: import('./hotbar').HotbarSlots
  /** Show the sheet's Spells tab. Without it, spells are cast from the hotbar. */
  spellsTab: boolean
  /** The character's own, not a rule: its spells (engine/spells.ts). */
  spells?: SpellBook
  /** The character's own, not a rule: what it readied last (engine/readied.ts). */
  readied?: import('./readied').Readied
  /** The character's own, not a rule: the spells it has going, by the effect each is tracked by (engine/ongoing.ts). */
  /** how many times they've come back from the dead */
  revived?: number
  /** the benefits of a Short Rest something gave them, still to be taken: what gave it. It isn't one of the rests there's a limit on */
  restGiven?: string
  /** death saves are kept from the other players (rule privateDeathSaves), as the database reads it (private.redact) */
  deathSavesHidden?: boolean
  /** when it died, by its clock (nowOf), for spells that only bring back the recently dead */
  diedAt?: number
  /** feats the DM has allowed for this character (ids), for prerequisites that need it */
  dmAllows?: string[]
  /** what it carried when it took on a form that melds gear (inventory uids) */
  melded?: string[]
  /** A spell that takes longer than an Action, being cast (engine/longCast.ts). */
  longCast?: LongCast
  /** What a new form changed that has to be put back (engine/shape.ts). */
  shape?: import('./shape').ShapeKept
  /** what being raised from the dead still takes off D20 Tests */
  raised?: number
  casting?: Record<string, import('./ongoing').Casting>
  /** The character's own, not a rule: familiars, mounts and summoned creatures (engine/extras.ts). */
  extras?: import('./extras').Extra[]
  /** Off: no music icon, and none of the music is heard. */
  jukebox: boolean
  /** How measurements are shown: imperial (the books), squares (standardized generic units), or rough metric. */
  units: 'imperial' | 'squares' | 'metric'
  xp: number
  /** Level a new character starts at. */
  startingLevel: number
  /** the class each level after the first was taken in (index 0 = level 2), and the subclasses of classes besides the starting one (engine/classes.ts) */
  levelClasses: string[]
  classSubclass: Record<string, string>
  /** with Hit Point Dice of several sizes: how many of each are spent */
  hitDiceSpent: Record<string, number>
  /** Custom Exhaustion: what each level does (a rule) */
  exhaustionTable?: import('./exhaustion').ExhRow[]
  /** Custom Exhaustion: each level and what it adds */
  exhaustionLevels?: import('./exhaustion').ExhLevel[]
  /** your edits to each Exhaustion rule's levels */
  exhaustionEdits?: Partial<Record<import('./exhaustion').ExhRule, import('./exhaustion').ExhLevel[]>>
  /** the calendar (a rule: it's the setting's) */
  calendar: import('./calendar').Calendar
  /** the date the character's adventure starts (the character's own) */
  startDate: { year: number; month: number; day: number }
  /** fixed: same amount every level · manual: type values · rolled: roll the hit die */
  hpMode: HpMode
  hpFixed: { type: 'average' | 'max' | 'number'; value: number }
  /** avgFloor: never below average · rerollBelow: re-roll results <= this (0 = off) · rerollMax: 0 = unlimited */
  hpRoll: { avgFloor: boolean; rerollBelow: number; rerollMax: number }
  /** Hit points gained at level 2, 3, ... (index 0 = level 2), for manual and rolled modes. */
  hpRolls: (number | null)[]
  /** Every die rolled for each level, in order, so re-rolls can be shown. */
  hpRollLog: (number[] | null)[]
  /** Legacy single bonus; new characters use hpAdjust. */
  hpBonus: number
  /** Extra max-HP bonuses/penalties, each with an optional note on where it comes from. */
  hpAdjust: { amount: number; note: string }[]
  /** Overrides the max HP entirely when set. */
  hpOverride: number | null
  abilityMethod: 'manual' | 'rolled' | 'standard' | 'pointbuy'
  /** start: score every ability begins at; steps[s] = points to raise a score from s-1 to s. */
  pointBuy: { budget: number; start: number; max: number; steps: Record<number, number> }
  standardArray: number[]
  /** Roll `count` d`die`, re-roll dice <= rerollBelow up to rerollMax times (0 = until higher), then drop dice. */
  abilityRoll: {
    count: number; die: number; dropLowest: number; dropHighest: number; rerollBelow: number; rerollMax: number
    /** How many valid arrays the player may roll. */
    arrays: number
    /** Scores rolled per array (at least one per ability). */
    rollsPerArray: number
    /** Reject arrays whose total of all values falls outside validMin–validMax. */
    limitTotals: boolean
    /** best: only the highest scores (one per ability) count toward the total; all: every score in the array. */
    totalOf: 'best' | 'all'
    validMin: number
    validMax: number
  }
  /** Rolled arrays (rolled ability score method). Invalid ones can be rolled again. */
  rolledArrays: RolledArray[]
  /** Index into rolledArrays of the array being assigned. */
  chosenArray: number | null
  /** ability id -> index of the value in the chosen array */
  rolledAssign: Record<string, number>
  /** Values for rules.yaml options. */
  options: Record<string, boolean | string | number | null>
  /** Homebrew switched off: all of it, a category or one thing (engine/sources.ts). */
  homebrewOff: string[]
  /** The same for what's in the books. */
  sourcesOff: string[]
  /** Whole books switched off, in saves from before `sourcesOff`. */
  disabledBooks?: string[]
}

export interface SheetBackground {
  img?: string; orig?: string; crop?: string
  fit: 'cover' | 'tile' | 'center'
  /** stays put while the page scrolls */
  fixed: boolean
  /** 0–90: how much the picture is darkened (or lightened on a light theme) */
  dim: number
  /** 30–100: how solid the panels are */
  panelOpacity: number
}

export interface RewardItem {
  id: string
  /** the thing itself. For a kind of item, what was picked when it was handed out */
  item?: InventoryEntry
  /** a kind of item, picked later: any of these can be left out. `rarity` and `type` are as the item list has them */
  pick?: { rarity?: string; type?: string; text?: string }
  /** worth in copper, for something without a listed price */
  value?: number
  /** whose share it's in: a character's online id. The party's when it's missing */
  to?: string
}
export interface QuestRewards {
  coins?: Record<string, number>
  items?: RewardItem[]
  /** how many shares each has when the coins are evened out, by character or 'party', where it isn't one each and none for the party */
  shares?: Record<string, number>
  /** the coins each character gets. The party gets the rest */
  split?: Record<string, Record<string, number>>
  given?: true
}

export interface Quest {
  id: string
  name: string
  giver?: string
  giverLocation?: string
  destination?: string
  reward?: string
  /** in-game time (seconds since day 1 began) */
  deadline?: number
  /** rich text */
  description?: string
  objectives: { id: string; text: string; done?: boolean }[]
  status: 'active' | 'done' | 'failed' | 'abandoned'
  /** why it was failed or abandoned */
  endReason?: string
  /** in-game time it was completed, failed or abandoned */
  endedAt?: number
  pinned?: boolean
  /** the quest this one is part of (it must be done first) */
  parent?: string
  /** the earlier quests this one came out of (history only) — older saves; now in `links` */
  ledFrom?: string[]
  /** linked quests: `required` = this must be completed before that one can be (it's part of it); otherwise it led on from it */
  links?: { id: string; required?: boolean }[]
  /** tag names (Main, Side, Personal, or your own) */
  tags?: string[]
  /** party quests: only the DM has it so far */
  hidden?: boolean
  /** party quests: a personal one, for this character (its online id) and the DM */
  for?: string
  /** party quests: what's shared out when it's completed (engine/rewards.ts) */
  rewards?: QuestRewards
  /** the overdue notice has been shown */
  overdueNoted?: boolean
}

/** What a Reaction can be offered on: damage you take, Temporary Hit Points lost or gained, healing, damage you deal, hitting, being hit. */
export type ReactionOn = 'damaged' | 'temp-lost' | 'temp-gained' | 'healed' | 'dealt' | 'hit' | 'was-hit'
