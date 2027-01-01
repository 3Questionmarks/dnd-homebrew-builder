# Spells, summons, forms and revives

3Questionmarks wants everything that exists working before new spells are added, and the 2024 rules working before homebrew versions.

## What's there
- 339 spells from the SRD 5.2.1 (CC BY 4.0, credited on the homepage) in `content/spells`. How to write one: `content/README.md`. Others are added by hand or as homebrew.
- `src/engine/spells.ts` decides which spells a character has, what they roll, and casting. `spellEffects.ts` is what lasts, `spellTargets.ts` targets, `components.ts` components, `itemSpells.ts` spells on weapons, `ongoing.ts` lasting spells. Screens: `src/ui/spells/`.
- A character's own spells are in `char.settings.spells`. Slot counts are the stats `slots.1` to `slots.9`.

## For a casting class, when it's time
- `spellcasting: <ability>`, `add: { slots.1: … }`, and `spellFocus: [arcane]` or similar. Not built: the multiclass slot table, prepared and known spells, spell lists by class level.
- The casting ability is locked to the class or feature that gives the spell. Changing it belongs only in override menus. With several casting classes, each spell uses its own class's, with a tab per class for DC and to hit (`src/engine/casters.ts`).
- Things that aren't classes, such as Fey Touched, get no tab: their numbers show in the table beside the spell.
- Spells a feature gives (`spells` in its effects, or a choice `from: spells`) are on the Spells tab by themselves, under the feature's name, and can't be removed or have their casting options changed there: that's done by changing the feature. Their ability is the spell's own, else the one picked for that feature (a choice with `spellAbility: true`), else the character's best. **Not confirmed.**
- Magic Initiate is three feats, one per spell list, so taking it twice can't give the same list twice. Its Spell Change (swap a spell on a new level) is done by changing the choice on the Build page.

## The Spells tab and Cast menu
- Casting times are enforced for everyone, as in the 2024 rules (`src/engine/longCast.ts`). A spell that takes longer than an Action, or a Ritual (10 minutes more), takes its time. On your own out of a fight, the time passes when it's cast. In a fight it's begun with Concentration and takes your Action each turn, from Active spells. With party time, the time goes into the time requests. It's cast, and paid for, once the time is done. If Concentration breaks first it fails, with nothing spent.
- A 10-minute spell is 100 turns of Keep casting in a fight, on purpose: spells of 1 minute or more aren't meant to be cast in combat.
- The list follows D&D Beyond: range and area apart, filters on your own list too, and each spell links to its own page.
- The save's ability shows with its number, short and in the ability's colour. Damage is in its type's colour.
- Slots show only beside each level's heading. A row of all slots at the top was tried and found messy.
- The Cast menu puts a heading over each choice and uses tiles for slots and targets, with casting time, range, area, duration and components split up (`CastFacts.tsx`). Keep new choices to that.
- Add spell and Edit slots are in a small settings menu. The tab can be turned off for hotbar only (`spellsTab`). It's hidden for a character with no spells and none going, as long as the hotbar is there to add one from; on a phone or without the hotbar it stays, as nothing else can.
- No "Countered" button and no ways to undo a cast for it: the DM decides a counterspell while the spell is being cast.
- Every ray or dart is rolled and shown separately, always. Clicking to hit gives attack and damage together, with bonuses picked first, like weapons.
- Using a lasting spell's roll again opens no results window when the Rolls bar already shows it all.
- An item's spells are in the spell menu with the item as source.
- A spell's icon and colour can be changed in its Customize, and show on the sheet and the hotbar (`icon`, `color` in its edits). Content can give one its own (`icon`, `tint`): Bless is gold, as a boon, rather than Enchantment's pink.
- **Spell writing** (`src/engine/runes.ts`, `SpellMark.tsx`): a spell can show a symbol drawn from its level, school, damage type, area and range instead of its icon. It's The Gorilla of Destiny's system, used with credit as they ask (Settings and Credits link the video). It's the one exception to "no pictures drawn in code", because 3Questionmarks asked for it. It's off by default. Display settings turn it on for every spell and pick how it's drawn: templates, layout, curves, thickness, colours, points, guide lines. Each part's colour and the points' colour can be picked. A Custom layout lets you drag the 11 points anywhere, starting from any of the set layouts, with an optional grid. A spell's Customize can choose Icon or Spell writing for itself. A spell given its own icon keeps it, unless its spell writing is picked too.
- How it's written: 11 points (2 × 5 parts + 1). Part k joins each point to the one k steps on, as its binary number says. Only numbers that no turning repeats are used. Each part's list is in alphabetical order, as the guide has it, with "none" first. **Not confirmed:** the area and range lists are this app's own (shape × size, and the ranges its spells use), so symbols won't match the guide's printed dictionary line for line. A range or area it doesn't know gets a number from its wording, so two unusual ones can share a symbol.
- The result box waits for the 3D dice, in the Cast and Attack menus alike: the first roll shows nothing till they stop, and a reroll keeps the old numbers on show until then (`useSettled` in `src/dice3d`).

## How spells work here
- **Targets:** a spell on certain party members opens a menu of who's in range, with "Other targets" for anyone else. Area healing has no targets to pick: roll, then choose who's healed.
- **Weapons:** spells such as Magic Weapon go on a weapon, yours or an ally's, with a countdown and an owner. Effect ids are `on:<item uid>:<spell>@<level>`.
- **Lasting spells** give the caster an effect of their own, besides Concentration, with what they can do on later turns. Those are behind one icon, not an always-open box.
- **Smites** are an option in the attack menu after a hit, not a normal cast.
- **Components:** material ones must be within reach, in a component pouch and not a Bag of Holding, or replaced by an equipped focus that works for that class. Costly ones are still needed.
- **Focuses** are a tag any item can have. Holy Symbol: Cleric, Paladin. Druidic: Druid, Ranger. Arcane: Wizard, Sorcerer, Warlock, Eldritch Knight, Arcane Trickster. Bards use instruments; Artificers artisan's tools and infused items. Magic rods and wands count as Arcane. A plain Quarterstaff doesn't count.
- Full hands stop Somatic components (`handsStopSpell()`), unless something has `somaticHandsFull: true`.
- Not confirmed: missing components and other things that stop a cast only warn; healing is rolled once for all targets; an item without numbers of its own uses your best casting ability.
- Left out so far: picking the spell on a Spell Scroll, the Identify spell identifying items (it should call `identifyNow`, and `revealItem` for disguised ones), the War Caster feat, spell attack and DC bonuses from some items.

## Extras and summons
- Summons live in an Extras tab like D&D Beyond's. Add creatures or your own stat blocks there; casting a summon adds one or picks one already there; track HP there.
- Creatures are in `content/creatures/`. `src/engine/statblock.ts` reads pasted blocks, with rolls taken from the words of the text. `src/engine/extras.ts`, `src/ui/extras/`.
- Not built: others in the party seeing or healing summons, their place in the turn order, magic items that summon.
- Not confirmed: a Long Rest heals living extras fully; one at 0 HP stays, crossed out, until removed; Find Familiar's animal can't attack.

## Forms
- `shape` on a spell, `src/engine/shape.ts`, `src/ui/shape/Form.tsx`. A form is the effect `spell:polymorph~<creature>`.
- In a form that doesn't keep its gear, what was carried when it began melds into it (`settings.melded`, kept while the form lasts): it does nothing, can't be equipped, taken off, drawn or eaten, and shows "melded" in Inventory. Anything got while in the form works.
- Where the spell lets whoever is in the form end it (`endAs` on `shape`; Animal Shapes, a Bonus Action), **End Form** is with the usual actions for that kind, on the sheet and the hotbar, and is the End button on the spell's row in Active spells (it ends only your own form, not the others'). The form panel's End button ends any form, free, for doing it by hand.
- A form's Initiative is the stat block's, which for some 2024 creatures is more than their Dexterity (they add their Proficiency Bonus: Mammoth −1 + 3 = +2). Its tooltip shows the two parts.
- The form's stat block is a panel on the hotbar, or a card at the top of Actions without it (its button is under the turn bar). Its attacks open the attack menu on that attack, with the sheet's numbers. A stat block goes side by side (numbers and traits, then actions) when there's room.
- 3Questionmarks won't play with the 2024 rules for Polymorph and Wild Shape: `shape: { pool: true }` swaps your Hit Points for the form's and gives yours back after. That homebrew comes later.

## Death and revives
- A dead character has a status that says so, which revive spells target by themselves, and a count of times revived for homebrew where that matters (`char.settings.revived`, `revived` in formulas). A failure chance hasn't been asked for.
- The dead character's player is asked before every revive, as a spirit can refuse in 2024.
- Code: `src/engine/restore.ts`; spell fields `restores` and `dispels`.
- Dispel Magic ends nothing by itself: what it ends is often house-ruled, with too many edge cases. Casting it spends the slot, and effects are ended by hand. Once cast, it offers its spellcasting ability check (DC 10 + the spell's level), which can be rolled again for each spell. Counterspell rolls nothing for its caster: in 2024 the other creature makes a Constitution save against the caster's DC, which the cast line shows. `dispels: true` is still there for homebrew that wants it done for you.
- A Short Rest given as an effect (Prayer of Healing) never uses up a limited Short Rest: `restores: { rest: true }`.
- Coming round from 0 Hit Points or from the dead leaves you Prone, however it happens (`because()` sees to the rest): you have to stand up, with the Stand Up action. Only something whose text says you get up ends it, with `restores: { rises: true }`. Power Word Heal doesn't: it lets you stand with your Reaction, which is your choice.
- Revive spells only work for as long as their text says (`restores.within`): Revivify a minute, Raise Dead and Reincarnate 10 days, Resurrection a century, True Resurrection 200 years. A year is the calendar's, without leap days. The sheet keeps when it died by its own clock (`settings.diedAt`), and the party card says how long. With party time on, the caster compares that with their own clock, which goes on while the dead player's sheet is shut. A death from before this was added has no time, so it isn't stopped.
- Not confirmed: undoing a mistaken death doesn't count as a revive.
