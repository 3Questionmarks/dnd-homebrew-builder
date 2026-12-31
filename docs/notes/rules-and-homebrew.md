# Rules, homebrew, classes and feature texts

## Rules and settings
- Defaults match the 2024 books (`tests/standard.test.ts`). 3Questionmarks' own house rules are choices in their saved rules, not the app's defaults.
- There are general settings and rules, which a character can override with its own. Anything that affects mechanics belongs in Rules, not Settings.
- Every rule says `shared: true` or `false`: on the option in `content/rules.yaml`, or in `PARTS` in `src/engine/campaignRules.ts`. A test fails otherwise. Shared rules are the same for a whole campaign. Left to the DM: ability score method, Hit Point type, multiclassing, Origin feats, feats at ability score improvements, dice randomness. Everything else is shared.
- Cards on the rules page follow `RULE_GROUPS`. Within a card, the order is the one in `content/rules.yaml`.
- Concentration: 3Questionmarks plays with only the damage past Temporary Hit Points counting for the DC, and no save if they absorb it all. That's an option.
- Automate as much as possible. "Reminders" only list what the sheet can't do.
- Breaking a rule usually warns and lets the player go on.
- Values set by hand show in italics with a `*`.

## Homebrew and books, on and off
- Homebrew can be switched off as a whole, by category, and one thing at a time, in its own part of the rules page, not inside Sources.
- `homebrewOff` and `sourcesOff` hold only what's off, so new homebrew is on. Switched-off things stay on characters that have them, marked `switchedOff`. A new list to choose from must use `offered(...)`. Code: `src/engine/sources.ts`, `src/ui/Sources.tsx`.
- The Homebrew page is a menu of three: **My homebrew** (`#/homebrew/mine`), **Comes with the app** (counts and a few names, each linking to Rules → Homebrew, where they're explained in full; it isn't shown twice) and **Create new** (`#/homebrew/new`). Saving something new goes to My homebrew.
- **Import** shows what each file holds before anything is added: each thing as new, in place of one of yours, or in place of the app's, and what can't be read. A file with the name of one of yours replaces it, and a file of yours whose every thing is brought in again goes. Files over 2 MB are left out. **Export** puts any of your homebrew, with what it needs, in one YAML file, which imports the same. Code: `src/engine/homebrewTransfer.ts`.
- The Homebrew page is becoming a visual editor like D&D Beyond's, one category at a time. Feats are done (`src/ui/brew/`, `src/engine/brew/feat.ts`); the other kinds still open a YAML template. Each form writes the same YAML the content files use, so anything it doesn't know is kept, and YAML stays there for the rest.
- A feat made with the form is a file of its own in this browser's homebrew. A feat inside a file with other things is edited in place; the rest of the file stays as it was.
- **Everything the app's own content uses has to be possible in the editor.** When content needs something new, add it to the editor too.
- What a feat gives is a **table of modifiers**: a type (Bonus, Set to, Advantage, Proficiency, Resistance, a choice of skills…), what it applies to, the value, and "only while". Rows that came from one effect are written back as one. **Options** are a choice between named options, each with its own table, and can hold one more choice inside. Anything the table can't make is a row of YAML, kept as written. Every effect and choice in the app's content can be made in the table and comes back the same, except the keys only items have (carried, needs, studied, withoutAttunement, strengthens), which are for the item editor (a test checks).
- **Actions:** the feat itself can be used as an Action, Bonus Action, Reaction or as part of something else, and it can have more actions, each a feature of its own. Each has: uses (its own, counted on the sheet, or a use of another feature's), and what using it does: a roll (that can heal you), Temporary Hit Points, an effect it switches on, actions it lets you take, an attack or damage with a save (the save's DC is written as 8 + Proficiency + an ability), and things it does to others (an effect, a condition, healing or Temporary Hit Points). An action can have its own modifiers and options. Every feature of the app's classes, species and feats opens as an action and comes back the same (a test checks).
- Spells a feat gives are rows of the modifiers table, under Spells and The player chooses: a set spell, spells to choose (by level, class list, school, or only some), and the ability they're cast with, fixed or chosen. Each can have free casts, be cast only free, or count as a spell of a class.
- Every description box has **Tooltip…**: it finds one of the tooltips there are (the glossary, with homebrew ones) and wraps the words picked in its mark, naming it when the words differ (`[c=frostbitten]frozen[/c]`). A marked word with no tooltip is named under the box.
- **Tooltips** have a form of their own on the Homebrew page (`kind: glossary`): name, kind (rule, condition, action or your own), other words it's found by, description and short text. One with the same kind and name as the app's takes its place. A homebrew condition can be given on the sheet like any other, with no rules of its own unless written in YAML (`conditionRules`).
- Next: the other kinds of homebrew get forms of their own, one at a time.
- Homebrew can need other homebrew (`needsHomebrew: [spell:frost_ray]`; in the feat form, under Source). While something it needs is missing or switched off, it's switched off too, and so is what needs it; the rules page says "Off until it has …". Switching it on there switches on what it needs. A template, or sending it to a campaign, takes what it needs along. Something replaced still counts as there.
- Homebrew is new, a replacement (`replaces: <id>`), or a choice with the original (`alongside: <id>`), for classes, subclasses, species, backgrounds, feats, items, spells and creatures. The feat form has it under "It is"; the other kinds write it in YAML until their forms are made.
- A replacement hides the original, as if switched off (marked "Replaced"), and stands in for it wherever it's named, such as a background's feat or a list of spells to choose from. If several replace the same thing they're a choice among them, without the original. One alongside it is offered wherever the original is, as well. A spell a feature gives is the replacement only if there's one. A class's replacement, or one alongside it, has the original's subclasses too.
- Characters that already have the original keep it, as with anything switched off. A replacement that's switched off replaces nothing. Code: `src/engine/loader.ts` (marks them), `withSwaps` in `src/engine/sources.ts`.
- An entry with the same id as the app's still takes its place outright, as before.
- Feat categories: Origin, General, Fighting Style, Epic Boon and Racial (feats for one species), or any other. Tags come from `FEAT_TAGS` (`src/engine/featTags.ts`) plus any of your own. They filter the feat list, and prerequisites can count them.
- **Download for the site** gives the file for `content/<kind>/`, to add it for everyone through a pull request. Site content goes in the code, not the database, so it's tested and works without an account. While the repository is public, only SRD text or 3Questionmarks' own goes in; text from the books stays personal or campaign homebrew.

## Feat prerequisites

- A feat's text reads as a book's: **Prerequisite:** first, then what kind of feat it is in italics ("Origin Feat", "Epic Boon" without "Feat", "Dwarf Racial Feat", taking the species from the prerequisite or the tags), then the description. A General feat, or an unnamed Other, has no kind line. An option's line is its list. In the editor the categories go General, Origin, Racial, Epic Boon, Other.
- A repeatable feat (or option) can ask for different choices each time (`differentChoices: true`): another copy's picks for the same choice aren't offered.
- Written as `requires`: ways to meet it, any one of which is enough, each needing all of its conditions (`src/engine/prereq.ts`). The words and the check are made from it when it loads; `prerequisite` replaces the words.
- The editor's conditions, as 3Questionmarks laid them out, each with its own settings: **Level** (min, max), **Class** (class, subclass, level; more rows are all needed), **Species** (species, then any of its subspecies), **Ability Score** (score, min, max; more scores joined with and or or), **Spellcasting** (can cast spells, or has spell slots of a level or higher), **Proficiencies** (proficiency or Expertise: all of a list, some of it, or a number of a kind), **Feat** (a feat, or a number of feats with a tag), **DM Approval**, **Other (not enforced)** and **Formula (advanced)**, with how to write one under it. Older `class`, `scores` and `anyScore` are read as the new rows (`modernNeed`).
- Languages in Proficiencies read as speaking them: "Can speak Draconic", "Can speak at least 3 languages", never "Proficiency with".
- A subspecies is an option of one of the species' choices that are written out (a lineage), checked as `species.elf.drow`. The app's own species have none.
- An unmet prerequisite warns and lets the player take the feat anyway, by 3Questionmarks' choice.
- **Not confirmed:** the DM's permission is the exception: the feat stays locked until it's given. Outside a campaign the player gives it ("My DM allows it", `settings.dmAllows`). In a campaign only the DM will, which needs a database change that isn't made yet, so until then such a feat can't be taken in a campaign.
- A feature whose feat choice has `skipsDm: true` doesn't need the DM's permission (an Epic Boon at level 19).

## Homebrew editor

- The description box has the journal's kinds of formatting, written as tags so they're saved with the text: bold (`**`), `[i]`, `[u]`, `[strike]`, `[color=#hex]`, `[big]`, `[small]`, headings (`### `), bulleted (`• `) and numbered (`1. `) lists, a line across (`---`, drawn like the line under a feat's prerequisite), `[spoiler]` (hidden until clicked) and `[link=https://…]`. Only web links are made links. Fonts and pictures are left out. **Not confirmed.**
- Buttons that add one of many things (a modifier, a prerequisite's condition, and the description box's Tooltip and Formula) open a menu: groups down the side, what's in the one picked beside them, a line saying what each does, and a search. Arrow keys move, Enter adds. Tooltip's groups are Rules, Conditions, Actions, and Other tooltips for any other kind (homebrew senses and so on). Picked with words selected, the tooltip goes around those words.
- The shorter text is what the sheet's Features list and action cards show, with "More" for the whole description. Tooltips about the feature use it too.

- A choice in the editor (Choices) has its own name, description and short text. Its picks come all at once, or unlocked by level (`levels: [1, 1, 1, 8, 8, 8]` is 3 at level 1 and 3 more at 8). The levels count levels in the class (`levelsBy: class`, the default under a class or subclass) or character level (`levelsBy: character`, the default elsewhere), as 3Questionmarks asked: either can be picked. The editor always writes which. Picks not reached yet are shown as "3 more at level 8". Lists of options and the other "choose from" modifiers take the same levels.
- A Bonus can go to all skills, to all ability checks, or to one ability's checks, which also adds to that ability's skills and tools. The ability check on the sheet shows and rolls the check, not the bare modifier, so it includes these.
- Medium armor adds Dexterity up to `maxDex`, 2 unless a modifier changes it. Heavy and light armor don't use it.
- Half proficiency is a modifier: for named skills, tools or saves, or "every ability check without proficiency", which is Jack of All Trades and counts skills, tools, plain checks and Initiative.
- **Set base on Armor Class** works like "base AC" in the rules (Mage Armor, natural armor): a shield still adds to it, and it's used only when it's better than the AC the sheet already works out. So "Set base, Armor Class, 10 + dex + con, only while wearing no armor" is Unarmored Defense, and "Armor Class without armor" isn't offered any more (what already has it still works). "Wearing armor" means body armor only; "Holding a shield" is its own condition.
- **Temporary Hit Points** uses the table's own columns: Applies to says when they're given (each dawn, as a Short or Long Rest ends, at the start of each turn, as it starts) and Value how many.
- **Minimum roll** (the d20 counts as at least the value, like Reliable Talent) and **Re-roll** (a d20 at or below the value is rolled again once, like Halfling Luck) go on any roll the other roll modifiers do, and on rolls made with proficiency: every one, ability checks, saving throws or attack rolls. They replace "Death Saving Throws are at least". They also go on damage dice: each die of a type (fire), of weapon or spell damage, of cantrips or one spell level, or of a kind of weapon or one weapon. In a roll of several types only the dice of that type change. Dice a crit adds under the floor rule aren't changed. Not confirmed: summons' and items' own attacks aren't covered.
- Roll modifiers (Advantage, Minimum roll, Re-roll…) can go on all skills at once, as well as on one.
- Lists of effects in the editor (Only while, Doesn't end an effect) have every effect the sheet's Effects menu has, spells' effects too, in the same sections.
- The carrying limits of the variant and graded encumbrance rules (Light load, Heavy load, Encumbered) take bonuses like carrying capacity.
- **Spell bonus** adds to the damage (a number, a formula or dice of a type), spell attack rolls, save DC or range of some spells, or sets their casting time. It can be only for spells of some levels, cast with one ability, of one class, or one spell (Eldritch Blast's invocations). A number adds to the spell's own damage once per roll, so a spell that hits several times (rays, darts) gets it on each.
- A Spell bonus can add, multiply (rounded down), set the base or set what it changes. A base set comes first, then what's added, then what multiplies, and a value set wins over all of them. For damage, a base set replaces the spell's own dice (a cantrip's still grow), multiplying multiplies the spell's own damage before anything is added, and setting it replaces all of it. A range that isn't in feet (Self, Touch) only changes by setting it.
- What goes for spell levels (spell slots, spell damage) is one entry in Applies to, with the levels picked below it and an "up to level" shortcut (3 and below, with cantrips for damage). The file still has one key for each level.
- The modifier table's columns are Type, Subtype, Value and Only while. A modifier with fields of its own puts its main one in Subtype and its amount in Value where it has them (Extra damage dice: which damage, and the dice; Spell bonus: what it changes, and the value; An extra action: which kind); only the rest go below.
- The editor's long lists (more than 12 choices) open as a menu with a search and sections, not a dropdown. Spells are in sections by level and can be found by school or class.
- **Extra damage dice** add dice, of the attack's type or another, to the damage of every attack, melee or ranged ones, Unarmed Strikes, natural weapons, a kind of weapon or one weapon. Dice on d20 rolls are still "Add dice or a number" under Rolls.
- "Extra damage on every hit" isn't offered any more: Extra damage dice does the same, with every weapon, a kind or one weapon to pick from. What already has it still works.
- An attack can be marked a natural weapon (claws, bite). Natural weapons have their own attack and damage bonuses, dice and roll modifiers, like Unarmed Strikes.
- A weapon's attack and damage take bonuses for the weapon itself, its kind (Simple, Martial) and its properties (Finesse, Thrown…), and Advantage and the other roll modifiers can be on any of those. "Only while" can be "holding a weapon in each hand" (two held weapons that aren't side arms or put away), e.g. for Dual Wielder.
- The number modifiers are Bonus (adds, or takes away), Set, Set base (replaces the base and lets bonuses and penalties still apply, e.g. Speed 60 and Longstrider still adds 10 ft), Minimum, Maximum and Multiplier. A Multiplier rounds the way the homebrew says: down, to the nearest or up; Speeds go to a multiple of 5 ft. Under Other numbers: Armor Class without armor, Temp HP each… (dawn, as a Short or Long Rest ends, as each turn starts, or once as the effect starts), Death Saving Throws are at least (the d20 counts as at least this), and Change a rule's formula. The older "Change by a percentage" isn't offered for new rows but still shows on ones that have it.
- Raising an ability score's cap stays a Bonus to "Ability score maximum"; Maximum only caps a number.
- A value can be built from the ƒ menu: an ability's modifier or score, Proficiency Bonus (half, twice), levels, the number of items attuned to or worn (with equipment slots, not counting hands, side arms or "anything else"), and the thing's scaling values. E.g. a Bonus to AC of `attuned`.
- **Scaling values** are numbers of a feature's own that change as it levels (Guard Bonus 1, then 2 at 5th). Each has a name, written `scale.<name>` in formulas, and only that thing's formulas can read it: two feats can both have a "Guard Bonus". A class's features count levels in the class unless set to character level. A feat's scaling values are written on each of its features.
- "Once, as the effect starts" Temp HP is given when the effect is switched on from the player's own sheet (the main page or the party sheet).
- A Bonus (and Set, At least…) can change anything the sheet adds up, not only the usual stats: any passive, a class's or an ability's spell attack and DC, spell slots of each level, actions, Bonus Actions and Reactions each turn, attacks with the Attack action, attunement and equipment slots, carrying, rest hours, food, project speed, Concentration DC and a tool's roll. Proficiency can be in one weapon. "Doesn't end an effect" is the `keeps` list.
- A modifier's "Only while" is a picker, not a typed formula. It's made of parts that all have to be true: wearing armor, no armor or a kind of armor; holding a shield or not; an effect (Raging, Concentrating, Bloodied…) or a condition, or not; at least or below a character level or a level in the class; or a formula of your own. A `when` it can't split into those parts shows as one formula of your own (`src/engine/brew/when.ts`).
- The choice card reads top to bottom: its name, what it says, how many the player picks, then the options. Each option is a folding card that shows what it holds ("Needs Fighter 5+", "1 modifier") and opens to: who can pick it, the modifiers and actions it gives, and what the player then also picks.
- An option of a choice can give actions (`features` on the option), as well as modifiers and choices inside it.
- An option of a choice can have a prerequisite, made with the same conditions as a feat's (`prerequisite` and `prerequisiteCheck` on the option). As with feats, an unmet one shows "(not met)" and asks before it's taken.

## Lists of options

Fighting styles, Battle Master maneuvers, and later Warlock invocations and the like, are **options in lists** (`kind: option`, `content/options/`), not feats and not written inside one feature. 3Questionmarks asked for this so homebrew can add to them, and so one list can be offered by more than one thing.

- An option has a `list` (its name, e.g. "Fighting Style"), and features like a feat's: modifiers, actions, spells, prerequisites, "a replacement for". Homebrew joins a list by naming it; a new name is a new list.
- Limits go both ways, because not every option is for everything that offers the list (a Paladin shouldn't get every style):
  - The option says **who can take it** (`for`: classes, subclasses, species, backgrounds, feats). A subclass counts as its class. None means anything that offers the list. Its prerequisite is shown and asked about, as a feat's is.
  - The feature offering the list can take **only some** (`filter`), **leave some out** (`exclude`), take **only those with a tag** (`tags`), and say what it **picks as** (`as`), so a feat can offer fighting styles as if it were a Fighter.
- An option taken in one place isn't offered in another, unless it's repeatable.
- On the Rules page the lists are under Classes, after the classes. The homebrew form for an option is the feat form with "In the list" and "Who can take it" in place of the category.
- The 2024 rules call fighting styles "Fighting Style feats". In the app they're a list, which keeps them out of feat choices, and Fighting Style isn't one of the feat form's categories; the Fighter's feature still says "Fighting Style feat", as the book does. The app's own fighting styles have no `for`: in the 2024 rules a Paladin or Ranger can take any Fighting Style feat. Ones only they get (Blessed Warrior, Druidic Warrior) would say `for: [paladin]` or `[ranger]`.

## Rule templates
- Rules can be saved, used on other characters and campaigns, and shared as a file, with homebrew if chosen. Code: `src/engine/templates.ts`, `src/ui/Templates.tsx`.
- A new rule that's a whole setting needs an entry in `PARTS`, its short text in `src/ui/ruleText.ts`, and one in `CHECKS` in `src/engine/templateFile.ts`, or it's lost on import. Imported files are untrusted, so everything is checked.
- A template's homebrew goes straight into a DM's own campaign. For a player's character in a campaign it only goes to their own homebrew and still needs approval.
- Not confirmed: using a template fills the unsaved draft; all templates together are at most 1 MB.

## Classes and levels
- Fighter, Barbarian and Rogue exist. **Spellcasting classes wait until 3Questionmarks asks for them.** What they need is in [spells.md](spells.md).
- Code: `src/engine/classes.ts`. `classId` and `subclassId` are the starting class; `levelClasses`, `classSubclass` and `hitDiceSpent` in the character's settings hold the rest.
- In a class's formulas `level` is the level in that class and `level.total` the character's. For a feature's text or formulas use `comp.at(key)` or `<AtFeature k={key}>`.
- A new class needs `multiclass:` and `startingOnly: true` on its Proficiencies feature.
- With XP, prompt when there's enough to level up, never do it automatically, and pick the class there. Changing XP or rules never moves a level.
- Which level is in which class shows as a compact grid: a row per class, a box per level.
- Not confirmed: adding a class gains a level, or converts the last one at the maximum; the highest level can be set up to 100.

## Feature texts
- The sheet and tooltips show a short version: only what matters when using it, no flavour, no "you gain more uses later". The side panel has the book's full text, in paragraphs.
- A long description needs `short:` (a test checks). A feature that changes another uses `improves:`, so the other's text changes by itself. How to write both: `content/README.md`.
- The source says the level: "1st-level Fighter feature".
- A feature that's listed as its own action isn't repeated in the one it improves. No "Use it: …" line in tooltips; one that toggles says a grey "Toggleable" at the bottom.
- Code: `src/engine/featureText.ts`, `src/ui/RichTip.tsx`, `src/ui/hotbar/EntryTip.tsx`.
- Not confirmed: improvements also stay listed as features of their own; items keep their full text in tooltips.

## New characters
- The Create a character menu asks for name, species and class first, with a random name button. Any species can have `names: { first, last }`.
- The built-in names are original. fantasynamegenerators.com is only linked: its terms don't allow copying its content.
