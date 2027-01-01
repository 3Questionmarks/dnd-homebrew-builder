# Items, equipment, loot and trading

## Magic items
- They should do what they say, not only have text. Item fields (`powers`, `spells`, `onHit`, `forces`, `consumes`, `study`, `curse`, `body` and more) are in `content/README.md`. Code: `src/engine/powers.ts`, `src/engine/hits.ts`, `src/ui/ItemPowers.tsx`. `tests/powers.test.ts` tries every item.
- Each item action is listed like a class feature: its own name, Use and source at the right, only the text about that action, limited uses as boxes with when they reset. Mark that part of the text with `[use=Name]…[/use]` (`src/engine/marks.ts`). A test checks new items.
- A power that's on is the effect `item:<uid>:<power>:<version>:<item>`. One from a used-up item outlives it as `used:<power>:<item or version>`, at most 60 characters (a database limit).
- Curses: `src/engine/curses.ts`. The effect stays without the item, and Remove Curse (`liftCurse`) ends it and the attunement.
- Books count reading as a Long Rest's 2 hours of light activity (`study`, rule `studyInRest`).
- Magic staffs whose text doesn't mention it still attack as Quarterstaffs.
- An item's panel lists the spells on it (Magic Weapon, Shillelagh…) under its details, with what each changes and its time left. Weapon properties and masteries hover with their rules, from `content/glossary.yaml`.
- Don't write content files with PyYAML: it reads the keys `on:` and `off:` as true and false.
- Not confirmed: charges are rolled at dawn; an unattuned weapon loses its bonus; situational Advantage is only a reminder.
- Left out: Manual of Golems, Necklace of Prayer Beads, summons.

## Ammunition
- Rule `ammunition`, on by default. It comes from what's at hand (a Quiver, not a Bag of Holding), and none left blocks the shot unless forced. Half can be recovered; magic ammunition often comes back ordinary. `src/engine/ammo.ts`.

## Equipment slots, hands and drawing
- Slots can be customised, with presets: as written, as intended (a robe replaces armor), homebrew. Order as in Baldur's Gate 3. Gloves and bracers are separate in all of them. There's a cosmetic casual wear slot. Code: `src/engine/equipment.ts`, `src/ui/Equipment.tsx`.
- An item's slot, and whether same-named ones stack, can be changed on that item. Same-named items otherwise don't stack (`sameNameItems`, from the 2014 errata; the 2024 DMG wasn't checked).
- A weapon is drawn as part of an attack, and stowing the old one takes the free object interaction: `payFor()` and `attacked()`. The rule `freeDrawing` waives it. "Side arms" are for quick reach.
- With slots on, a Versatile weapon is two-handed when the off hand is empty, unless one-handed is chosen. A Two-Handed weapon leaves a hand for Somatic components.
- Whether a held thing is sheathed shows in Equipment and on the hotbar.
- Not confirmed: attacking with a side arm draws it; a side arm's or sheathed weapon's effects don't work; Shields can't be sheathed and still take the Utilize action.

## Attunement
- Handled in the equipment menu. A rule turns it off: use `comp.attunement`, never `requiresAttunement` alone.
- It takes time (`attuneHours`, per item too), as a bar that fills over rests or passed time, or can be forced at once. `src/engine/attunement.ts`; progress is in `char.settings.attuning`.

## Unidentified and disguised items
- The DM can hand out an unidentified item, or a cursed one that looks like something else. It becomes the real one when identified; using a disguised one does the real effect and reveals it.
- **What it really is lives only in the table `private.unidentified_items` and is sent only to the DM. Never put it in the entry, a log or a notice before then**, as players' browsers get those.
- Every magic item the DM hands out is marked (`markMagic`), so a mark gives nothing away. Do this for any new way to hand out items. Splitting and joining stacks must use `splitStack` and `joinStack`. Code: `src/engine/unidentified.ts`, `src/engine/odd.ts`, `src/online/identify.ts`.
- Not confirmed: on by default; works as the ordinary weapon or armor meanwhile; players can identify at once too, after a question.

## Artifacts and items with Hit Points
- Artifacts have random beneficial and detrimental properties. The DM can set them in loot; a player can set or change them. `itemProperties` in `content/rules.yaml`, `src/engine/traits.ts`.
- Any item can have Hit Points (`body`). Ioun Stones have none in 2024; that's not a house rule, only supported for homebrew. At 0 it's destroyed.

## Things with contents
- Beans, patches and such: the DM or player can set exactly what's inside; anything unset is rolled when it comes out (`inside`, `holds`, `src/engine/contents.ts`). `holdsHidden` only hides on screen; it's still in the item's data.
- Potion mixing is an optional rule, off by default. It asks when you drink while another potion still works.
- A Bag of Devouring passes for a Bag of Holding until identified (`looksLike`). Moonblade runes can be rolled, chosen or written.
- Known gaps: no bag-in-bag warning through the party inventory; the Moonblade's Ring of Spell Storing rune is only text.

## Decks of cards
- Cards are set in a menu hidden until clicked. Shuffle, declare, draw one at a time; the rest are forced after an hour. Others get a notice and can watch. Effects apply by themselves, and every card is also its own item. `src/engine/deck.ts`, `content/items/cards.yaml`, `more-cards.yaml`.
- Drawing is an overlay with the page visible around it. Card text appears bit by bit, broken up and coloured.
- Repeated card effects stack and show ×2. The second is its own effect, `<id>#2`.
- Permanent card effects are features, not condition tags, and can be edited and removed (`src/engine/cardFeatures.ts`).
- Icon cards are the default so every deck matches. A player's own pictures are seen only by them.
- Not confirmed: in the milder decks, at most 3 cards declared, then 7 days' wait.

## Loot
- The generator is in a campaign's Loot section: `src/engine/loot.ts`, `content/loot.yaml`. Its tables follow the 2024 DMG.
- Not confirmed: half of a hoard's worth is gems, art and trade bars; homebrew items are as likely as the average item on their table.

## Buying and selling
- Bartering (rule `sellAdjust`) uses the vendor's attitude and passive Persuasion, for buying and selling, and can be off for one shop visit, which is remembered in that browser. `src/engine/barter.ts`.
- Not confirmed: a neutral vendor charges list price; the lowest buying price is 75%.
- The item list's price filter goes by the listed `cost` in GP. With either end set, items without a listed price (most magic items) are hidden.

## Weight
- Every weight shows in the player's unit, also inside formulas. They're saved in pounds: use `comp.units` (`weight`, `weightNum`, `toLb`), and give weight options `unit: lb`.
- Graded encumbrance: Light load, Normal load, Heavy load, Encumbered, Overburdened. Older ids were kept so saves work: `encMid*` and `loadEncumbered` are Heavy load, `encHeavy*` and `loadHeavy` are Encumbered.
- Look levels up with `loadAt(comp, extraLb)` in `src/engine/load.ts`, not from the active effects.
