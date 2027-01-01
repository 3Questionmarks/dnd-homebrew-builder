# Content format

Everything here is YAML (JSON also works). The app bundles every file under `content/` at build time.

## The building blocks

**Feature**: anything a character gains.

```yaml
- name: Fast Movement       # required
  level: 5                  # class/subclass features unlock at this level
  description: +10 ft speed while not wearing heavy armor.   # may contain {formula}, e.g. "{prof} times"
  short: Your Speed is 10 feet higher.   # what matters when using it, shown on the sheet and in tooltips;
                            # the whole description is in its side panel. Without it, the description shows everywhere
  improves: Second Wind     # it changes another feature's text (below)
  hidden: false             # true = apply mechanics but don't list it
  startingOnly: true        # classes: not given to someone who multiclasses into it (see Entry types)
  effects: [ ... ]          # mechanics (below)
  choices: [ ... ]          # player decisions (below)
```

**Improving another feature**: `improves` names the feature, by name or `id`. While a character has both, the sheet shows the
improvement in the other feature's text.

```yaml
- name: Tactical Shift
  level: 5
  description: Whenever you activate your Second Wind...
  improves: Second Wind       # adds this feature's own short text to Second Wind's

  improves:                   # or say what changes (all but `feature` optional; a list improves several features)
    feature: Second Wind
    short: As a Bonus Action, regain 1d10 + {level} Hit Points, and you can move...   # its short text from now on
    adds: You can also...     # added after its short text, whichever that is
    description: ...          # its whole description from now on; without it, this one's is added under its name
```

Leave it out for one with an action of its own, as that's listed beside the other already.
If several improvements set `short`, the one from the highest level is used. Every `adds` is kept.

**Effect**: the mechanics. All keys are optional and can be combined in one effect.

```yaml
effects:
  - when: "!armor.heavy"          # only applies while this formula is true
    add: { speed: 10 }            # add to any stat
  - set: { score.str: 19 }        # force a stat (highest set wins)
  - atLeast: { score.str: 21 }    # raise to at least this
  - proficiency: [skill.athletics, save.wis, armor.heavy, weapon.martial, weapon.rapier, tool.thieves_tools]
  - expertise: [skill.stealth]
  - proficiencyOrExpertise: [skill.insight]   # proficiency, or Expertise if they're proficient from something else
  - somaticHandsFull: true         # Somatic components with weapons or a Shield in every hand (War Caster)
  - unarmoredAC: "10 + dex + con" # alternative unarmored AC, best one wins
  - override: { proficiencyBonus: "1 + ceil(level / 3)" }  # replace a core rule for this character
  - resource: { name: Rage, max: "level >= 6 ? 4 : 3", reset: long rest }  # checkbox tracker; "short" in reset = resets on short rest, dawn = at dawn
  - attack: { name: Bite, ability: str, damage: 1d6, damageType: piercing }  # extra row in the attack table
    #   kind: spell (the spell attack bonus and spell save DC, no modifier on damage) or general; leave it out for a weapon's numbers
    #   save: { ability: dex, dc: "8 + prof + con", half: true } instead of an attack roll; without dc: spell save DC, or 8 + prof + `ability` (else Con)
    #   conditions: [prone] (a hit or a failed save gives them), onHit / onMiss / onFail / onSave: words, longRange: 120 ft.,
    #   area: { shape: cone, size: 15 }, martialArts: true (Martial Arts die, better of Str and Dex), magical: true (its damage is; spells' always is)
    #   more: [{ damage: 1d8, damageType: cold }, { damage: 2d6, damageType: acid, or: true }] (adds to the damage, or with or: another choice of it),
    #   after: { save: { ability: con, dc: 13 }, conditions: [poisoned], applies: <effect id>, onFail: words } (a save the creature it hits makes)
  - rider: { name: Searing Hit, when: hit, add: 1d6, type: fire, to: damage, resource: Searing Hit, oncePerTurn: true, weapons: [melee], takes: bonus }  # offered in the attack menu: before, hit or miss; takes: what picking it there spends
  - lessDamage: { from: attack, halve: true, reaction: true }   # offered in the damage menu; see below. magic: magical | nonmagical for only that damage
  - defense: [resist.fire, resist.all.nonmagical, immune.poison.magical]  # all = every damage type; .magical / .nonmagical: only that damage
  - saveWhen: { advantage: "to avoid or end the [c]Poisoned[/c] condition" }   # or `disadvantage`: on saves against some things, listed under Saving throws
  - note: "You can breathe underwater"   # reminder on the sheet, may contain {formula}
  - add: { ac: 1 }                # on an item that requires attunement: effects only work while attuned,
    withoutAttunement: true       # unless marked like this
  - add: { save.con: 1 }          # on an item: works while it's only carried, not just worn or held
    carried: true                 # (a Luckstone, "while it's on your person")
  - unarmed: { damage: 1d8, damageType: slashing }   # what Unarmed Strikes deal
  - hitDice: { dice: 1d6, type: force, only: unarmed } # on top of every hit; `only: weapon` for weapons, `melee` for melee weapons, none for all
  - keepsSpeed: [encumbered]      # effects (rules.yaml ids) that can't change your Speed
```

**Stats you can target** with `add`/`set`/`atLeast`: `score.<ability>`, `mod.<ability>`, `save.<ability>`,
`skill.<skill>`, `ac`, `hp`, `initiative`, `speed`, `prof`, `passive.<skill>`, `critRange`,
`workSpeed` (how fast projects go: 1 is usual; `set: { workSpeed: 2 }` = twice as fast), `foodNeed` (food a day; `set: { foodNeed: 0 }` = needs none), `restHours.short`, `restHours.long` and `restHours.full` (hours a rest takes this character),
`attack` (all attacks), `attack.melee`, `attack.ranged`, `attack.<item id>`, `damage`, `damage.melee`,
`damage.ranged`, `damage.<item id>` (a magic Longsword counts as `longsword` too), `attack.unarmed`, `damage.unarmed`, `slot.<slot>` (how many can be worn there, e.g. `add: { slot.ring: 1 }`; `slot.hand` takes a plain number only), plus any formula name from `rules.yaml`.

**Lowering damage** with `lessDamage`: what can be used when taking damage by type.

```yaml
- lessDamage: { save: [dex], evasion: true }        # a save for half: none on a success, half on a failure (always on)
- lessDamage: { from: attack, halve: true, reaction: true }                      # half an attack's damage
- lessDamage: { types: [cold], reduce: "2d8" }      # dice or a number off, only from these damage types
- lessDamage: { name: Parry, from: attack, reduce: "1d8 + {max(str, dex)}", reaction: true, resource: "Superiority Dice (d8)" }
```

`from` is `attack` or `save` (leave it out for any damage), `name` defaults to the feature's or item's, and `note` shows beside it.

**Changing a roll** with `rollHelp`: what the player can use on a check or save the DM asks for, or on a Concentration save. `on` takes the same keys as `advantage`.

```yaml
- rollHelp: { on: [check], failed: true, add: 1d10, resource: Second Wind, keepIfFailed: true }   # add to a failed check; not spent if it still fails
- rollHelp: { on: [save], failed: true, reroll: true, add: "{level}", resource: Indomitable }     # reroll a failed save with a bonus
- rollHelp: { on: [skill.stealth], ability: str }                                                 # can make the check with Strength instead
```

`name` defaults to the feature's or item's.

**Choice**: a decision the player makes on the Build tab.

```yaml
choices:
  - id: style                 # required, unique within the feature
    name: Fighting style
    choose: 1                 # how many to pick (default 1)
    # levels: [1, 1, 1, 8, 8, 8]   # or picks unlocked by level: 3 at level 1, 3 more at 8 (replaces choose)
    # levelsBy: class         # what those levels count: class (default under a class) or character
    # description: …          # the choice's own words; short: for the sheet
    options:                  # explicit options...
      - name: Defense
        description: +1 AC while wearing armor.
        # features: [{ name: …, action: bonus }]   # actions (features) it gives when picked
        effects: [{ when: armored, add: { ac: 1 } }]
        choices: [ ... ]      # options can have nested choices
        feat: tough           # or grant a feat by id
  - id: skills
    choose: 2
    from: skills              # ...or generated: skills | abilities | feats
    filter: [athletics, perception]   # limit generated options
    grant: expertise          # skills only: proficiency (default) or expertise
    ifHave: another           # skills, tools or languages with a filter: gives those, but one they have from elsewhere is swapped for one they choose
  - id: asi
    from: abilities
    amount: 1                 # abilities only: bonus per pick
    shownAmount: 2            # abilities only: the change shown, when the feature's effects already add the rest to every score
    choose: 2
    allowDuplicates: true     # pick the same one twice
  - id: feat
    from: feats
    category: [origin, general] # feats only: one category or a list
    # from: spells — level: 0 or [0, 1], school, lists: [wizard], maxLevel: "max(1, int)" (a formula),
    #   facets: { tag: [damage], type: [fire], attack: [ranged], save: [dex], time: [bonus], keep: [ritual, concentration], condition: [prone] },
    #   choose: 0 for as many as they like (otherwise one spell that fits is given), and how the picked ones are cast:
    #   spell: { ability: int, free: { by: number, n: "prof + 1", per: long }, castAt: 3, noSlot: true, cls: wizard,
    #            time: 1 bonus action, range: { set: 300 } or { times: 2 } or { add: 30 }, prepared: true,
    #            components: none or VS, concentration: false, atLevel: 5 (given spells: from that class or character level) }
    #   ability: choose — they pick Int, Wis or Cha; left out — their class's spellcasting ability, picked between several or without a class
    #   cls: choose — one of the classes they have, which they pick
    #   swap: long or level — a pick can only be swapped for another after each Long Rest, or once a level
    #   the same goes for a spell given in effects: spells: [{ spell: fire_bolt, range: { times: 2 } }]
    # from: abilities with spellAbility: true — the pick is the ability the feature's spells are cast with
    skipsDm: true               # feats only: no DM's permission needed for those whose prerequisite asks for it (an Epic Boon at level 19)
```

## Text markup

Descriptions (features, options, entries, glossary) support:

- `{formula}`: shows the calculated value, e.g. `regain 1d10 + {level} hit points`.
- `{formula|label}`: same, but the feature's **Raw text** toggle shows the label, e.g. `{level|your fighter level}`.
- `{formula|label|how it reads}`: `#` is the number, e.g. `{prof|a number of times equal to your Proficiency Bonus|# times}`
  is "3 times" (and "once" for 1).
- Dice like `1d10 + {level}` or `{ceil(level / 2)}d6` are highlighted automatically. Hover shows the breakdown; click rolls.
- `[action]Dash[/action]`, or the short form `[a]Dash[/a]`: a hoverable keyword looked up in `content/glossary.yaml`.
  Short tags: `a` action, `c` condition, `r` rule. `[c=prone]knocked down[/c]` shows other text for an entry.
- `**text**`: highlights the important part of a description, e.g. `a **+2 bonus** to **attack rolls**`.
  Values that start with `[` or `*` must be quoted in YAML: `description: "[a]Dash[/a] as a bonus action"`.

## Books and pages

Put `book:` (and optionally `page:`) on any entry, or `- defaults: { book: ..., page: ... }` as the first item of a file to
apply it to everything in that file. Features can have their own `page:`. Short names come from `books:` in `rules.yaml`,
and features show a grey "Fighter · PHB p. 91" suffix. If the book has a `url` (its D&D Beyond reader) and the entry has a
`link:` such as `character-classes#Fighter`, the suffix opens that spot on D&D Beyond (you need to own the book there).
Class and subclass features link to `#Level<N><Name>` on the parent's page automatically (e.g. `#Level1SecondWind`); set
`link:` on a feature to override it. Books can be switched off per character on the Settings tab.

A homebrew book is a file with nothing but `kind: rules` and one book: `books: [{ name: Ash Tales, abbr: AT, version: "1.0",
description: ... }]`. Its key is `rules:book-<name>`. Homebrew is in it when it has `book: Ash Tales`. Any entry can have
`version:` (an effect of your own: inside its effect), shown with it on the Homebrew page.

## Formulas

Any number can be a formula string. Variables: `level` (in a class's or subclass's features, the level in that class;
`level.total` is always the character's), `prof`, `hitDie` (the starting class's), `laterHitDice` (the average of each Hit Die
after level 1, added up), `str` `dex` `con` `int` `wis` `cha`
(modifiers), `score.str`, `save.str`, `skill.perception`, `ac`, `hp`, `speed`, `initiative`, `armored`, `shield`,
`armor.light` / `armor.medium` / `armor.heavy` (1 when wearing), `armor.base`, `shield.base`, `unarmored`,
`speed.walk` (Speed before Haste and the like: `atLeast: { speed.climb: speed.walk }` is a Climb Speed equal to your Speed), `species.<id>` (1 if it's yours), `class.<id>` (class level), `subclass.<id>` (1 if chosen), `has.<proficiency>` (e.g. `has.skill.stealth`),
`bonus.<stat>` (sum of adds), `rule.<formula>`, and any formula name in `rules.yaml`.

Functions: `floor ceil round min max abs`. Operators: `+ - * / % == != < <= > >= && || !` and `a ? b : c`.

Formula errors show up on the Sheet tab; file errors on the Homebrew tab.

## Entry types

```yaml
# content/classes/<id>/class.yaml
name: Fighter
id: fighter                 # optional, defaults to the name in snake_case
hitDie: 10
savingThrows: [str, con]
spellcasting: int           # the ability it casts spells with, if it does. A subclass can have it instead (Eldritch Knight)
spellFocus: [arcane]        # kinds of Spellcasting Focus its spells can use, besides those rules.yaml gives the class. A subclass can have it too
subclassLevel: 3
subclassLabel: Martial Archetype
multiclass:                 # optional; without it, multiclassing takes no scores and gives every feature (never the saving throws)
  abilities: [[str, dex]]   # Strength or Dexterity; [[dex], [wis]] is both. The score needed is a rule (13)
  features: [ ... ]         # what an added class gives in place of its `startingOnly` features, such as fewer proficiencies
features: [ ... ]

# content/classes/<class>/<subclass>.yaml (parent class comes from the folder)
name: Champion
features: [ ... ]

# content/species/*.yaml
name: Dwarf
creatureType: Humanoid      # default Humanoid
speed: 30
size: Medium
sizeNote: about 4–5 feet tall
languages: [Dwarvish]       # optional: languages the species always knows (2024 species have none)
names:                      # optional: for the Random name button when creating a character
  first: [Bolgrin, Brynja]  # without any, it uses the names of a species it's named after
  last: [Stonebridge]       # (Hill Dwarf uses Dwarf's), else general fantasy names
details:                    # any facts you like, shown in the Details table
  Lifespan: About 350 years
  Height: About 4–5 feet
lore: |                     # longer text; blank lines split paragraphs
  First paragraph...

  Second paragraph...
features: [ ... ]

# Languages live in rules.yaml under `languages:` ({ name, category: standard|rare, origin }).
# Pick them with a choice: { id: lang, from: languages, category: standard, choose: 2 }

# content/backgrounds/*.yaml and content/feats/*.yaml
name: Tough
category: origin            # feats only: origin | general | epic_boon | racial | your own (fighting styles are options: content/options)
tags: [racial, dwarf]       # feats only: extra labels shown in the feat list
prerequisite: Level 4+, Strength 13+        # feats only: text shown to the player
prerequisiteCheck: level >= 4 && score.str >= 13   # feats only: unmet = greyed out in the list
features: [ ... ]

# content/options/*.yaml: options in a list (fighting styles, maneuvers…), like feats but offered only by a choice of that list
name: Archery
list: Fighting Style        # the list's name; a new name makes a new list
for: [paladin, subclass:oath_of_devotion]   # optional: only these can take it (a bare id is a class; also species:, bg:, feat:)
tags: [ranged]              # optional: a choice can take only options with a tag
requires: [{ level: 5 }]    # optional: a prerequisite, as feats have
repeatable: true            # optional: can be taken in more than one place
features: [ ... ]
# Offer a list with a choice: { id: style, from: options, list: fighting_style, choose: 1 }
#   filter: [archery]  only these;  exclude: [dueling]  not these;  tags: [ranged]  only these tags
#   as: class:fighter  picks as a Fighter would, for options with `for` (default: what gives the choice)

# content/items/*.yaml
- name: Longsword
  type: weapon              # weapon | armor | shield | gear | tool | consumable | wondrous | anything
  category: martial         # proficiency check uses weapon.<category> or weapon.<id>
  damage: 1d8
  versatile: 1d10
  damageType: slashing
  properties: [versatile]   # finesse = best of Str/Dex
  ranged: false             # true = uses Dex
  bonus: 0                  # magic +X to hit and damage
  weight: 3
  slot: hand                # optional: where it goes when equipped (head, eyes, neck, cloak, armor, robe, bracers,
                            # gloves, belt, ring, feet, clothes, hand, other); worked out from the type and name when missing
  extraDamage: [{ dice: 1d6, type: cold }]   # optional: more damage on every hit
  wieldAs: Mace             # optional: a rod, staff or wand you can also fight with (magic staffs are Quarterstaffs; false: not)
  stacks: true              # optional: works alongside others of the same name (false: never), whatever the rule says
  attuneHours: 8            # optional: how long attuning to it takes, instead of the rule's time
  craftHours: 12            # optional: how long making it takes, where the rule for items' own times is on
  effects: [ ... ]          # active while equipped
- name: Half Plate
  type: armor
  armorType: medium
  ac: "15 + min(dex, maxDex)"
```

Gems, art objects and trade bars are items tagged `[treasure, gem]`, `[treasure, art]` or `[treasure, bar]` with a `cost`
(`content/items/treasure.yaml`). They sell for their full value.

### What an item does when it's used

`powers` are buttons on the Actions tab while the item is worn or held (and attuned, if it has to be). One that does something
while it's on stays on, as an effect; any other is used up at once.

```yaml
- name: Flame Tongue
  powers:
    - { name: Flames, action: bonus, off: bonus, weapon: { extraDamage: [{ dice: 2d6, type: fire }] } }
- name: Winged Boots                # charges are read from the description, or set with `charges: 4`; they come back at dawn as it says
  powers:
    - { name: Fly, action: action, charges: 1, lasts: 600, effects: [{ atLeast: { speed.fly: 30 } }] }
- name: Wand of Fireballs
  spells: { Fireball: "1-3" }       # charges each takes, "1-3" = the player picks, 0 = at will, dawn = once a day
```

- What it takes: `action` (action, bonus, reaction; none = free), `off` (to end it), `charges`, `uses` with `per` (dawn, short, long),
  `wait: "1d12 hours"` or `"10 days"` once it's over.
- How long: `lasts` in rounds, `pool` (rounds in all until a Long Rest; with `burnsUp: true` for good, and then the item is gone),
  `untilTurn`, `endsOn: [attack]`, `endsWith: [incapacitated]`. None of them: until it's switched off or the item is put away.
- While it's on: `effects`, `note`, `conditions`, `weapon` (bonus, damage, damageType, extraDamage, range), `becomes: longsword`
  (or `nothing`), `hands: free` (hovers, and works as if held) or `away` (not in your hand, and doesn't).
- `needed: true`: no weapon to attack with unless it's on. `group`: only one of the group at a time. `during: <power id>` with `uses`:
  only while that one is on, which ends when they're spent. `carried: true`: works from the backpack too.
- `roll: 2d4 + 2`, with `heal: true` to regain that many Hit Points.
- `forces: { ability: dex, dc: 15, saved: half, fail: Prone }` for a saving throw others make. `saved` is what a success does to the
  `roll`: `half`, `none`, or `only` for damage that only those who succeed take. `attack: 7` rolls to hit first (`attacks: 3` times).
- `risk: { name: it explodes, chance: 20, roll: 10d6 force, destroys: true }`: what using it can do to you. No `chance`: it always does.
- `onHit: true`: used when the weapon hits, with `roll` as extra damage (`onHit: 20` only on a 20). `gives: temp` for as many Temporary
  Hit Points as it dealt, `halfHeal` for half as many Hit Points. `left` in a `roll` is how many charges the item has.
- Used up: `consumes: true` takes one of them away, and what it does stays on without it. `lasts: 2d4 minutes` rolls the time. Potions
  can also be given to someone else in the campaign; `others: false` stops that, `others: true` allows it for anything else, and
  `others: 20` is for you and up to 20 more. `harmful: true` asks the other player first.
- `temp: 10` Temporary Hit Points, `cures: [poisoned, exhaustion]`, `hurts: true` for a `roll` that is damage to you,
  `save: { ability: con, dc: 13 }` for a saving throw of yours that keeps the rest off, `coats: { weapon: weapon_3, ammunition: ammunition_3 }` for an oil.
- Doses, beads and cards are charges with a name of their own: `charges: 1d4 + 1` and `unit: dose` on the item. A `roll` can count
  the ones spent: `"{7 + charges}d6 fire"`.
- `during` the power that used the item up works too: fire to breathe after the potion is drunk.
- `under: Transfer Bonus to Armor Class`: several powers share one entry on the Actions tab, with a button each.

- `strikes: advantage` (or `true`): using it attacks with the weapon itself, with Advantage.
- `d20: 10` turns the d20 of the last D20 Test into a 10 (`only: 1`: just one that came up as a 1). To offer it where checks and saves are made
  as well, add the effect `rollHelp: { on: [d20], d20: 10, power: <power id> }`.
- `hitDie: true` spends a Hit Point Die, which is `{hitDie}` in the `roll`: `"1{hitDie} + 2"`.
- `records: true` keeps what it rolled for as long as it's on, and `endsOnRoll: [save]` ends it once you make such a roll.
- A spell can have the same as a power besides its cost: `{ Command: { cost: 1, action: bonus, forces: { ability: wis, dc: 16 } } }`.
- `absorbs: { all: 50 }`: takes in a spell, adding its level to the item's charges. `all`: the most it can take in over its existence. `newCharges: 0` on
  the item: how many charges it has when it's new.

Books that do something once they've been read have a `study`. Reading is a project, and counts as light activity in a Long Rest.

```yaml
  study: { hours: 48, within: 6, raises: { con: 2 }, max: 30, spent: true }   # within so many days; spent: no magic left afterwards
  study: { hours: 80, choose: { raises: 2, max: 24, lowers: 2, min: 3 }, attuned: true, first: true }
```

`first: true`: its powers and spells only work once it has been read, as does an effect with `studied: true`. `lasts: true`: they stay without attunement.

A cursed item has a `curse`. Attuning to it puts the curse on the character until the effect is ended (Remove Curse), whatever happens to the item.
Its text is the description's `**Curse.**` part.

```yaml
  curse:
    worn: true                # putting it on is enough, and it can't be taken off
    effects: [{ defense: [vulnerable.piercing] }]
    others: true              # a weapon: Disadvantage on attacks with any other
    hurt: { name: Berserk, ability: wis, dc: 15, text: What failing means. }   # a save whenever another creature damages you
    rest: { name: Soul Trapped, ability: cha, dc: 11, text: What failing means. }   # one at the end of each Long Rest
```

An item can have an Armor Class and Hit Points of its own. While it's equipped, the damage menu offers to hit it too. At 0 it's destroyed: unequipped, and no longer attuned to.

```yaml
- name: Brittle Ioun Stone
  body: { ac: 24, hp: 10, resist: [all] }          # also `immune` and `vulnerable`; `mends: 300`: 1 Hit Point back every so many seconds
  most: 3                                         # at most this many in use at once, whatever the version
```

`randomProperties: { minorGood: 2, majorGood: 1, minorBad: 2, majorBad: 1 }`: how many beneficial and detrimental properties an artifact has. They're rolled or
chosen in the item's panel, or by the DM in the loot. The tables are `itemProperties` in `rules.yaml`; a homebrew rules file can add to them:

```yaml
kind: rules
itemProperties:                                   # from, to: the 1d100 roll. {pick}: what's chosen (skill, damage, ability, creature or spell)
  - { id: my_ward, kind: minorGood, from: 1, to: 5, pick: damage, effects: [{ defense: ["resist.{pick}"] }], text: You have Resistance to one damage type. }
  - { id: my_shock, kind: majorBad, from: 1, to: 5, onAttune: { damage: 4d10 lightning }, text: Attuning to it hurts. }   # also `save`, `chance` + `name`, `drain`
```

`attuneSave: { name: Transformed, ability: cha, dc: 17, text: What failing does., spares: [Fiend, Undead] }`: a save when someone attunes to it.
The effect `strengthens: { items: [belt_of_giant_strength], stat: score.str, add: 4, max: 30 }` raises the score those items give while they're in use too.
`pools: [{ id: eye, name: Eye, max: 8, regain: 1d4 + 4 }]` keeps several sets of charges apart: a spell takes them with `2 eye`, a power with `from: eye`.

An item whose charges are different things (beans, cards, patches) has an `inside`. The kinds are the rows of the table in its description. The player or the DM can
set exactly what's in it; the rest is rolled as it comes out.

```yaml
- name: Bag of Tricks and Traps
  charges: 3d4
  unit: bean
  inside:                                         # {} is enough
    each: 1                                       # a deck: one of each row, which can be shuffled. `counts: { "97": 2 }` for rows with more
    fixed: [{ name: Dagger, n: 2, gives: { items: [{ item: dagger }] } }]          # what it always has
    gives: { "01": { coins: { gp: 100 } } }       # what a row turns into when it comes out
    hidden: true                                  # the owner isn't shown what the DM put in it
  powers:
    - { name: Pull, action: action, charges: 1, pulls: chance }                    # or `pulls: pick`; `tips: true` takes them out unseen
```

More for `powers`: `chance: { of: 50, name: Pulled inside }` rolls whether it happens (`destroys: true`: the item is gone then), `check: { skill: athletics, dc: 15 }`
a check of yours, `sides: 6` a die whose number you pick, `empties: true` destroys what was put in the item, `body` gives the item an Armor Class and Hit Points while
it's on, and `needs: ruby` (on an effect too) works only while that pool has any left.
`gamble: { ask: How many before?, per: 10, name: Younger, instead: Older }` asks for a number, and each is 10 in 100 for the other result.

More for items:

- `extradimensional: true`: putting it in another one asks first, and can destroy both. `devours: true`: food put in it is gone.
- `looksLike: bag_of_holding`: what the DM is offered to disguise it as.
- `brews: { item: potion_of_healing_greater, hours: 24 }`: made at the end of a Long Rest, and good for that long.
- `phrases: { most: 6, words: 6 }`: things it can be told to say. `crit: 19`: a weapon's Critical Hit range.
- A `pools` entry can roll its size with `dice: 2d10` instead of `max`.
- `body` can also have `parts: [Roof, Door]` with Hit Points each, a `threshold` and a `note`.
- `randomProperties: { rune: 1d6 }`: runes, from the `itemProperties` of kind `rune`. Those can change the item with `item: { bonus: 1 }`, add `powers`, and be had more than once with `most`.

`potionMix` in `rules.yaml` is the Potion Miscibility table, used by the rule `potionMixing` and by the Mixed Potion.

Item effects can also have `regains: { dice: 1d6, every: 600 }` (Hit Points as time passes, every so many seconds), `deathSaveMin: 10` and
`doubleHitDice: true`. In a `when`, `hurt` is 1 from taking damage until your next turn starts, in turn-based mode.

What a weapon or ammunition does on some hits, without using anything, is its `onHit`: one or a list. It's offered after the attack.

```yaml
- name: Dragon Slayer
  onHit: { name: Against Dragons, dice: 3d6 }     # no damage type: the weapon's. Also `save` (as `forces`), `note`, `gives`
- name: Hammer of Thunderbolts                     # `with`: only while one of these items is in use too
  onHit: { name: Against a Giant, on20: true, with: [belt_of_giant_strength], save: { ability: con, dc: 17, fail: die } }
- name: Mace of Smiting
  onHit: { name: Against Constructs, bonus: 2 }   # to hit and damage, picked before the attack. So are `toHit: 1` (a formula), `advantage: true` and `crit: 19`
- name: Dwarven Thrower
  onHit:                                          # `group`: only one of them applies. `on20: true`: only when the d20 is a 20 (`on20: 19`: 19 or 20)
    - { name: Thrown, dice: 1d8 force, group: thrown }
    - { name: Thrown at a Giant, dice: 2d8 force, group: thrown }
- name: Dagger of Venom                           # `during`: only while that power is on. `ends: true`: which it ends
  onHit: { name: Poison, dice: 2d10 poison, during: coat_blade_in_poison, ends: true }
```

A deck to draw from (Deck of Many Things) has `deck`, and each of its cards is an item with a `card`:

```yaml
- name: Small Deck
  deck: { sets: [{ name: 3 cards, chance: 100, cards: [my_luck, my_curse, card_sun] }] }   # several sets: how many decks in 100 are like each
  powers:
    - { name: Draw Cards, action: other, carried: true }
- name: Curse Card
  id: my_curse
  card:
    title: Curse
    text: You have Disadvantage on ability checks for 1 hour.
    icon: cardSkull                               # a name from src/ui/Icon.tsx
    color: "#9b59b6"
    fx: [smoke, runes]                            # what goes off around it, as around dice
    odds: [8, 5]                                  # how likely it is next to others, in a deck of 13 cards and a larger one
    leaves: true                                  # it doesn't go back in the deck. `stops`: no more draws after it
    draws: 1                                      # draws that have to be made on top of those declared. `may: 2`: that can be
  powers:
    - { name: Use Card, consumes: true, lasts: 1 hours, effects: [{ disadvantage: [check] }] }
```

What it leaves on whoever draws it is its power with `consumes`. Without a `description` the card alone is used up for the same effect. One
without an end (`lasts`, `untilRest`, `conditions`) is a feature the player can change or remove, unless it says `passes: true`: soon over, like an attacker. With
`drawn: true` on that power only a deck does it, and the card's other `powers` are what it does by itself. `does` is for what isn't an effect:
`raise: { by: 2, max: 24, lower: 2 }`, `lower: { abilities: [int, wis], dice: 1d4 + 1 }` (`until: true` for as long as the power lasts, in its effects as
`{pick}` and `{pick2}`), `valuables: [{ n: 50, gp: 1000, tag: gem }]`, `orDraw: 2`, `ruin: all`, `talons: all`, `expertise: [history]` (`until: true` as above), `temp: 10`,
`uses: { power: cast_wish, dice: 1d3 }` (without a `power`: that many of the card's other powers, each once), `item: { name: Deed, description: A deed., days: 7 }`,
`ruin: { share: 0.5, perLevel: 25 }`. A `deck` can have `most: 3` cards declared at once and `wait: 7` days before it can be drawn from again.
More for `does`: `scores: { abilities: [dex], by: 2, max: 22 }` (for good, without choosing), `pick: [acid, cold]` (one of them, `{pick}`), `skills: 3` and
`saves: [wis, int]` (proficiency), `count: { dice: 2d10, name: inches taller }` (rolled once, `{pick}`), `ages: 1d10`, `hp: 20` or `hp: count` (current Hit Points go
up with the maximum), `damage: 1d6 bludgeoning` (`(3d6)d6 bludgeoning` for a fall; `drains: 10` lowers the maximum as much, as `-{pick}`), `down: true` (to 0 Hit
Points), `exhaustion: 1d3`, `rest: long`, `fewer: 2` (that many fewer draws instead) and `halts: true` (you can stop drawing). `allValuables: true` gives all of the
`valuables`. A card with `offers: 2` has that many others drawn with it, of which one is kept. A set of cards with `chance: 0` is only there to be picked.
A power with `gold: 100` gives that many GP.

Each power is an entry on the Actions tab with its own name. Mark the part of the description that tells of it with its name, so the
rest (other benefits, lore) stays out. The marks don't show anywhere:

```yaml
- name: Periapt of Health
  description: |-
    [use=Regain Hit Points]While wearing this pendant, you can take a [a]Magic[/a] action to regain 2d4 + 2 Hit Points. Once used, this property can't be used again until the next dawn.[/use]

    In addition, you have [r]Advantage[/r] on saving throws to avoid or end the [c]Poisoned[/c] condition while you wear this pendant.
  powers:
    - { name: Regain Hit Points, action: action, uses: 1, roll: 2d4 + 2, heal: true }
```

- A part marked with a name no power has makes a simple one: what it takes, its charges and how often are read from the words.
- The same name can be marked more than once. `[use=Spells]` is for all the `spells`, `[use=Fireball]` for that one.
- A paragraph headed with the name (`**Metal Shell.** …`) needs no mark, nor do spells under `**Spells.**`.
- Start a description that begins with a mark on its own line, after `|-`: YAML reads a leading `[` as a list. The button on the Homebrew page does that by itself.

`focus` makes an item count as a Spellcasting Focus: kinds from `focuses` in rules.yaml (`arcane`, `druidic`, `holy`, `musical`, `artisan`, `infused`), classes whose spells it works for (`[warlock]`), or `true` for any spell. Rods, staffs and wands count without it (`types` in `focuses`); `focus: []` stops that. A spell's `material` is read for prices: "a diamond worth 300+ GP, which the spell consumes" needs one at hand and uses it up.

With the `ammunition` rule on, a weapon's `ammo: Arrows` is used up by its attacks (`ammo: ""` on a magic version: it needs none; `makesAmmo: true`: it makes its own when none is picked). It can be taken from a container that `holds` it or has `atHand: true`, like a Pouch.
Magic ammunition (`type: magic weapon`, `base: Any Ammunition`) is picked in the attack menu. `onHit: { name: Slay Dragons, dice: 6d10 force, save: half on a DC 17 Constitution save }`. `fades: hit` makes it ordinary once it hits, `fades: effect` once its `onHit` is rolled. `unbreakable: true`: all of it can be recovered after a fight, not half
is what more it does to what it hits.

### Loot

`content/loot.yaml` is what the DM's loot generator rolls on: treasure by Challenge Rating, how rare magic items are by level, and
the D&D 2024 tables for each theme and rarity. Homebrew items with a `rarity` turn up beside the book's, and treasure items join the
others of their kind, without being listed there. Tables a DM makes on the site are kept with their account, not in this file.

### Items with versions or a choice of base item

One entry can stand for a whole family. Each copy a character owns picks its version and/or base item in
the item's panel, and the name, rarity, stats and text follow that choice.

```yaml
- name: Quaal's Feather Token
  type: wondrous
  tags: [magic, consumable]
  description: Shared text, shown for every version.
  variants:                       # each version overrides any field (rarity, cost, weight, effects, bonus…)
    - { id: quaals_feather_token_anchor, label: Anchor, name: "Quaal's Feather Token (Anchor)", rarity: uncommon,
        description: Text for this version only, added after the shared text. }
    - { id: quaals_feather_token_bird, label: Bird, name: "Quaal's Feather Token (Bird)", rarity: rare }
- name: Weapon, +1, +2, or +3
  type: magic weapon
  tags: [magic]
  base: Any Simple or Martial     # also "Any Melee Weapon", "Any Ammunition", "Any Medium or Heavy, Except Hide Armor",
                                  # or a list: "Glaive, Greatsword, Longsword, or Scimitar"
  variants:
    - { id: weapon_1, label: "+1", name: "Weapon, +1", rarity: uncommon }   # ", +N" in the name = +N to hit/damage or AC
```

With `base:` the copy takes the chosen item's damage, AC, properties and weight, and is renamed after it
("+1 Longsword", "Adamantine Chain Mail"). A `base:` with only one possible item (Sun Blade) needs no choice. Its own `damageType` and `range` replace the base's, and its `properties` are added. `without: [loading]` takes some away. `Any Bow`, `Any Crossbow`, `Any Sword`, `Any Martial Weapon` and
`Any Weapon that Deals Bludgeoning Damage` work too.

Outside the folder layout (for example in the Homebrew tab), add `kind: class | subclass | species | background | feat | item | rules`,
and `class: <id>` for subclasses. An entry with the same id as an existing one replaces it. Homebrew with a new id can instead say `replaces: <id>` (the original is hidden, and this is offered wherever it was named; several are a choice among them) or `alongside: <id>` (offered with it). Characters that have the original keep it. `needsHomebrew: [spell:frost_ray, feat:frost_adept]` names other homebrew an entry can't be used without: while one is missing or switched off, so is this. An effect of your own is `rules:effect-<id>`. `needsBooks: [The Book of Many Things]` names books it can't be used without: while one is switched off, so is this.

### Spells

One list per level in `content/spells`. The texts are from the System Reference Document 5.2.1, CC BY 4.0, so keep the line that says so at the top of each file.

```yaml
- name: Scorching Ray
  aliases: [Fire Rays]      # other names it's found by, such as an item's
  level: 2                  # 0 = a cantrip
  school: evocation
  icon: spFire              # an icon and colour of its own, instead of those of its damage type or school
  tint: '#e6b84a'
  classes: [sorcerer, wizard]
  time: action              # action | bonus | reaction, or words ("10 minutes"); trigger: when a Reaction can be taken
  range: 120 feet
  area: 20-foot Sphere
  components: VSM
  material: a drop of blood
  duration: 1 minute
  rounds: 10                # the duration in rounds, when it can be counted
  concentration: true
  ritual: true
  attack: ranged            # or melee
  save: dex                 # with saved: half | none
  damage: 2d6 fire          # types: [acid, cold] = the player picks one; heal: 2d8; temp: 1d4
  addMod: true              # the spellcasting modifier is added to the damage or healing
  upcast: 1d6 fire          # added for each slot level above its own
  cantrip: true             # its dice grow at levels 5, 11 and 17; timesCantrip: it has more rolls instead
  times: 3                  # how many rolls, with timesUp (more for each level above) and timesName ("ray")
  also: [{ name: Explosion, save: dex, damage: 2d6 cold, upcast: 1d6 cold }]   # more things it rolls
  tags: [control, damage]   # what it's for, to search by: the list is SPELL_TAGS in src/engine/spellFilter.ts; the first shows in the Spells tab when it rolls nothing
  inflicts: [prone]         # conditions it can give, to search by
  page: 455                 # with link: its own page on D&D Beyond
  targets: 3                # how many it reaches, and targetsUp: more for each level above. Without it, a spell that heals and has an `area` picks nobody and is only rolled
  onHit: melee              # cast right after a hit, from the attack menu (Divine Smite): with a melee attack, or `any`. Its damage joins the attack's, unless there's a save
  onWeapon: { nonmagical: true, bonus: 1, bonusAt: { 3: 2 } }   # goes on a weapon you or an ally carries (Magic Weapon). bonusAt goes by the slot's level.
                            # also only: [club], held: true, ability: true (can use your spellcasting ability), die and dieAt, type, extraAt (these by character level), strike: true (it is the attack: True Strike)
  split: true               # what it heals is shared out between them (Mass Heal)
  roundsAt: { 3: 4800 }     # how long it lasts from these levels on (-1: no limit); freeAt: 5 = no Concentration from this level
  quiet: true               # casting it rolls nothing yet (Dragon's Breath); what it rolls comes with `later`
  later:                    # what it lets you do while it lasts, shown above the hotbar and in Spells
    - { name: Attack, takes: bonus, rolls: true, note: Move it up to 20 feet first }   # takes: action | bonus | reaction; rolls: what the spell itself rolls
    - { name: Crush, takes: bonus, damage: 4d6 bludgeoning, save: str }                # or a roll of its own
                            # also dice: 1d6 (just a die), gives: dashing (an effect from rules.yaml), grows: 1d6 fire (for each round waited), ends: true, by: target (whoever it's on does it)
```

What a spell does while it lasts is `effects` (or `conditions`), the same as anywhere else, and goes on the caster (`on: self`) or anyone
(`on: any`). In them `slot` is the level it's cast at. `picks: [fire, cold]` asks when it's cast, and `{pick}` is the answer; `pickNames` are their names, and `forms: { fire: { save: dex } }` is what's different with each. `amount: mod` (or dice) is a number that's fixed when it's cast, called `amount` in `effects`.

A spell that rolls on a table has `tables: [{ dice: 1d10, rows: [{ to: 1, text: "…" }, { to: 6, text: "…" }] }]`, each row going up to its `to`. A row can have damage, a save, more `dice`, or `rolls: 1` to roll again. A `later` can have `tables` too. `aside` is what may have to be rolled once it's cast (Dimension Door), and `makes: { item: { … }, qty: 10 }` gives an item that's gone when the spell ends (Goodberry).
`gives: hasted` uses an effect from rules.yaml. `endsOn: [attack, spell]` ends it when you attack or cast a spell. `restores` is what it takes off or gives back at once: `{ conditions: [blinded, "{pick}"], rest: true, curses: true, full: true, stable: true, revives: 1, within: { n: 1, unit: minute }, rises: true }` (`within` is how long dead they can be, in minutes, hours, days or years; `rises` gets them to their feet, ending Prone, which otherwise stays when they come round; all of it in `src/engine/types.ts`), and `dispels: true` ends other spells. `aside` is more to roll once it's cast: `{ name, damage, save }`, or `check: true` for an ability check with the spellcasting ability (Dispel Magic). `revived` in a formula is how many times the character has come back from the dead.

Bonuses to all your spells are effects on `spell.attack` and `spell.dc`; `spell.dc.cha` is only for those cast with Charisma, `spell.dc.warlock` for
those that count as a Warlock's. Each class has a DC and attack bonus of its own, with the ability from its `spellcasting`. `d20Min: { check.proficient: 10 }` makes the d20 count as at least 10 and `reroll: { d20: 1 }` rolls a 1 again once, on any roll key, or on damage dice (`damage`, `damage.fire`, `damage.weapon`, `damage.spell`, `damage.spell.0` for cantrips, `damage.longsword`…) (`proficient`, `check.proficient`, `save.proficient` and `attack.proficient` are rolls with proficiency). A spell's effect in a formula is `effect.spell.<its id>`. `spellBonus: { to: damage, add: cha, spell: eldritch_blast }` (to `damage`, `attack`, `dc`, `range` or `time` with `set`; `how: multiply`, `setBase` or `set` instead of adding; only for `levels`, `ability`, `class` or `spell`; dice can have a `type`) and `dice: { to: damage.longsword, dice: 1d8, type: fire }` (to `damage`, `damage.weapon`, `damage.melee`, `damage.ranged`, `damage.unarmed`, `damage.natural`, or a weapon's id, kind or property). An `attack` with `natural: true` is a natural weapon. `setBase: { speed: 60 }` replaces a stat's base before bonuses; `multiply: { speed: 1.5 }` or `{ speed: { by: 1.25, round: up } }` multiplies it (down unless `round: nearest` or `up`). `tempHp: { amount: prof, on: long }` gives Temporary Hit Points `on` dawn, short, long, turn or start. A feature's `scales: [{ name: Rage Damage, values: { 1: 2, 9: 3, 16: 4 } }]` are `scale.rage_damage` in its own formulas only (levels in the class for a class's features, unless `by: character`). Formulas can count `attuned` items and `worn` ones (`worn.ring`). `slots.1` to `slots.9` are spell slots: `add: { slots.1: 2 }`. `noSpells: true` stops you casting (Rage). `spells: [{ spell: misty_step, free: { by: number, n: 1, per: long } }]` gives spells, on the Spells tab without being added, with the same `ability`, `free`, `noSlot` and `cls` as one added by hand; `spellAbility: int` is the ability the feature's spells are cast with when they say none.

## Creatures

`content/creatures/*.yaml`, or `kind: creature` in a homebrew file. They can be added in the sheet's Extras tab, and spells can bring them.

```yaml
- name: Dire Badger
  size: Large
  type: Beast
  alignment: Unaligned
  ac: 14
  hp: 30
  hpDice: 4d10 + 8
  speed: 30 ft., Burrow 10 ft.
  scores: { str: 17, dex: 10, con: 15, int: 2, wis: 12, cha: 5 }
  saves: { con: 4 }          # only those that aren't just the modifier
  skills: Perception +3
  senses: Darkvision 60 ft.; Passive Perception 13
  cr: 1
  traits:
    - { name: Keen Smell, text: "..." }
  actions:
    - { name: Bite, text: "Melee Attack Roll: +5, reach 5 ft. Hit: 8 (1d10 + 3) Piercing damage." }
```

Also `init`, `gear`, `vulnerable`, `resist`, `immune`, `languages`, `bonusActions`, `reactions` and `legendary`. The buttons that roll come from the words of the text, written as in the books: "Melee Attack Roll: +5 … Hit: 8 (1d10 + 3) Piercing damage", "Dexterity Saving Throw: DC 13 … Failure: 7 (2d6) Fire damage. Success: Half damage". A name with "(Recharge 5–6)", "(1/Day)" or "(Recharges after a Long Rest)" can be marked as used.

One that a spell brings (`spellOnly: true`) can go by its caster: `ac` and `hp` can be formulas of `slot`, `attack`, `dc`, `mod` and `pb`, and texts can have them in braces, such as `{attack}` or `{3 + slot}`. `forms` are kinds of it to pick from. Each has a `name` and whatever is different, and `only: [Fey]` keeps a line to some of them.

The monsters of the free rules are in `content/creatures/monsters.json`, one to a line, because JSON opens much faster than YAML. Their text is from the System Reference Document 5.2.1 by Wizards of the Coast LLC, CC BY 4.0 (https://www.dndbeyond.com/srd).

A spell that turns someone into a creature has `shape`: `types: [Beast]` or `not: [Undead]` for what it can be, `cr` for the highest Challenge Rating (their level without it) and `size` for the largest. `scores: [int, wis, cha]`, `profs`, `spells` and `gear` are what they keep of their own.
`fragile: true` ends it once its Temporary Hit Points are gone, `again: true` lets them change form later, `endAs: bonus` lets whoever is in it end it with that, and `pool: true` uses the form's Hit Points in place of theirs. With `later: true` the form comes from one of the spell's `later` uses that has `forms: true`; `leaves: true` goes back out of it.
`onCaster` is a list of effects on whoever cast it for as long as it goes on. `ways` are ways to cast it: the first gives the form, and `summons` with `way` is for another.

A spell brings creatures with `summons: { from: [skeleton, zombie], count: 1 + 2 * (slot - 3) }`. When it's so many of one or so many of another, `either: [{ from: [ghoul], count: slot - 3 }, { from: [ghast, wight], count: slot - 6, slot: 8 }]` has each with its own number and the lowest slot for it. The rest of what it can have is in `src/engine/types.ts`.

## Overriding core mechanics

`rules.yaml` defines abilities, skills and every derived formula (`armorClass`, `hitPoints`, `skill`,
`attackBonus`, ...). Edit it to change the game for everyone, add a `kind: rules` entry in the Homebrew tab,
or use an `override` effect on a feature to change a rule for one character.

## Actions, live values and effects you switch on

```yaml
features:
  - name: Rage
    action: bonus                  # listed under Bonus Actions on the sheet (action | bonus | reaction | other)
    applies: raging                # the Use button switches on this effect (rules.yaml `effects:`)
    # trigger: { on: use, of: Second Wind }  # instead: adds to another action; its effect and Temp HP come with that one (Tactical Shift)
    # a Reaction offered when something happens: trigger: { on: damaged, types: [slashing], magic: nonmagical } (on: damaged | drop-to-0 | temp-lost | temp-gained | healed | dealt | hit | was-hit)
    # or its own: effect: { duration: 10, effects: [{ add: { ac: 5 } }] } — added to the effects, and switched on by using it
    tempHp: "level"                # optional: temp HP gained on use (follows the temp HP rule)
    description: "You can enter your Rage {rages|the number of times shown in the Rages column|# times}."
```

Something that works on other creatures has a `target`. In a campaign, its Use button then asks who, and it goes
on their sheets; without one (or with nobody chosen) it's just used. A glossary action can have one too (Help).

```yaml
  - name: Healing Hands
    action: action
    target: { heal: "{prof}d4", self: true }        # or temp: "{level}"
  - name: Inspiring Words
    action: bonus
    target:                                          # several: the player picks one
      - { label: Embolden, effect: blessed, targets: 3, concentration: true }
      - { label: Unnerve, condition: frightened }    # conditions wait until the other player accepts
```

A way with `applies: distracting` instead asks for nobody and puts that effect on the one using it (Help on an
enemy, who has no sheet). `proficient: true` lists only the user's own skill and tool
proficiencies when the effect is about one (Help). Also `rounds` (how long, if not the effect's own duration) and `die` (for Bardic Inspiration). `takes: [Dash, Hide]`
on a feature lists actions it lets you take with its own kind of action, as Cunning Action does.

`{formula|book words|template}` in any description: with "Fill in your numbers in rule text"
on, the sheet shows the template with `#` replaced by the value; hovering shows the book words
and the calculation. With it off, the book words are shown. `{formula}` alone shows just the value.

An effect of your own (the Homebrew page's Effect form) is a file with `kind: rules` and just `effects: [ … ]` holding it; it's listed under its own name.

Effects (rules.yaml `effects:`) can also have:
- `group: Features` — the section of the Conditions editor's menu it's listed in (`General`, `Features`, `Spells` or `Automatic`), when what gives it isn't in the content to tell.
- `lasts: { n: 3, per: day }` — how long, in days, months or years of the calendar in use (it outlasts rests); `lasts: { per: dispelled }` or `{ per: permanent }` for one with no end of its own. `duration: 10` is in rounds.
- `conditions: [invisible]` — conditions you have while it's on (Hidden → Invisible)
- `pick: skill` — it's about one skill or tool, chosen when it goes on. Write `{pick}` for it in keys
  (`advantage: ["{pick}"]`) and `{pickName}` in texts.
- `endsOnRoll: ["{pick}"]` — ends once you roll a D20 Test with one of these keys (same keys as `advantage`).
- `untilCasterTurn: true` — when someone else gave it, it also ends when their next turn starts (Help).
- `cast: { name: Bless, concentration: true, harmful: true }` — meant for others, under this name. A
  `harmful` one from another player waits until they accept it.
- `readies: true` — switching it on asks for an action to ready, which can be used as a Reaction while it's on (Ready).
- `ends: [concentrating]` — effects it switches off
- `endsOn: [attack]` — ends when you make an attack roll (Hidden). A feature or item effect with
  `keeps: [hidden]` stops that, for things that let you attack and stay hidden.
